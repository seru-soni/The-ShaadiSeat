from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from .models import OptimizerGuest, OptimizerRule, OptimizerTable, SeatingConflict


@dataclass
class Component:
    index: int
    member_ids: list[str]
    size: int
    wheelchair_count: int
    hard_no_draught: bool
    hard_warm: bool


class UnionFind:
    def __init__(self, items: list[str]) -> None:
        self.parent = {item: item for item in items}

    def find(self, x: str) -> str:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def build_components_and_edges(
    guests: list[OptimizerGuest],
    rules: list[OptimizerRule],
) -> tuple[
    list[Component],
    dict[str, int],
    list[tuple[str, str, str | None]],
    list[tuple[str, str]],
    list[SeatingConflict],
]:
    """Group must_sit_together / caregiver pairs into super-nodes and collect separation & soft pairs."""
    guest_map = {g.id: g for g in guests}
    uf = UnionFind(list(guest_map.keys()))
    conflicts: list[SeatingConflict] = []

    hard_no_draught_ids: set[str] = set()
    hard_warm_ids: set[str] = set()
    separate_edges: list[tuple[str, str, str | None]] = []
    soft_together_edges: list[tuple[str, str]] = []

    # 1. Caregiver hard pairing from individual guest records
    for g in guests:
        if g.requires_caregiver:
            if g.caregiver_guest_id and g.caregiver_guest_id in guest_map:
                if g.caregiver_guest_id != g.id:
                    uf.union(g.id, g.caregiver_guest_id)
            else:
                conflicts.append(
                    SeatingConflict(
                        code="CAREGIVER_MISSING_OR_DECLINED",
                        severity="warning",
                        message=f"{g.full_name} requires a caregiver, but no confirmed matching caregiver record was resolved.",
                        guest_ids=[g.id],
                        suggestion="Confirm the caregiver has RSVP'd 'Confirmed' or add an explicit must_sit_together rule.",
                    )
                )

    # 2. Explicit organizer rules
    for r in rules:
        valid_ids = [gid for gid in r.guest_ids if gid in guest_map]
        if r.type == "must_sit_together" and len(valid_ids) >= 2:
            if r.is_hard:
                uf.union(valid_ids[0], valid_ids[1])
            else:
                soft_together_edges.append((valid_ids[0], valid_ids[1]))
        elif r.type == "must_separate" and len(valid_ids) >= 2 and r.is_hard:
            separate_edges.append((valid_ids[0], valid_ids[1], r.reason))
        elif r.type == "prefer_together" and len(valid_ids) >= 2:
            soft_together_edges.append((valid_ids[0], valid_ids[1]))
        elif r.type == "avoid_draught" and r.is_hard:
            hard_no_draught_ids.update(valid_ids)
        elif r.type == "require_warm" and r.is_hard:
            hard_warm_ids.update(valid_ids)

    # 3. Soft friend links from guest preferences
    for g in guests:
        for fid in g.preferred_friend_ids:
            if fid in guest_map and fid != g.id:
                pair = (g.id, fid) if g.id < fid else (fid, g.id)
                soft_together_edges.append(pair)

    grouped: dict[str, list[str]] = defaultdict(list)
    for g in guests:
        grouped[uf.find(g.id)].append(g.id)

    components: list[Component] = []
    guest_to_comp: dict[str, int] = {}
    for idx, members in enumerate(grouped.values()):
        comp = Component(
            index=idx,
            member_ids=members,
            size=len(members),
            wheelchair_count=sum(1 for gid in members if guest_map[gid].wheelchair_accessible),
            hard_no_draught=any(gid in hard_no_draught_ids for gid in members),
            hard_warm=any(gid in hard_warm_ids for gid in members),
        )
        components.append(comp)
        for gid in members:
            guest_to_comp[gid] = idx

    # Detect direct contradiction: same component + must_separate
    for a, b, reason in separate_edges:
        if guest_to_comp[a] == guest_to_comp[b]:
            conflicts.append(
                SeatingConflict(
                    code="SEPARATE_VS_TOGETHER_CONTRADICTION",
                    severity="error",
                    message=(
                        f"{guest_map[a].full_name} and {guest_map[b].full_name} are linked as "
                        "must-sit-together (or caregiver pair) but also have a must-separate constraint."
                        + (f" ({reason})" if reason else "")
                    ),
                    guest_ids=[a, b],
                    suggestion="Remove one of the conflicting rules before solving.",
                )
            )

    dedup_soft = sorted(set((a, b) if a < b else (b, a) for a, b in soft_together_edges if guest_to_comp[a] != guest_to_comp[b]))
    return components, guest_to_comp, separate_edges, dedup_soft, conflicts


def component_can_sit(comp: Component, table: OptimizerTable) -> bool:
    if comp.size > table.capacity:
        return False
    if comp.wheelchair_count > table.effective_accessible_seats():
        return False
    if comp.hard_no_draught and "draught_prone" in table.zones:
        return False
    if comp.hard_warm and "warm_sheltered" not in table.zones:
        return False
    return True


def _max_clique_lower_bound(num_nodes: int, adj: dict[int, set[int]]) -> list[int]:
    """Greedy maximum clique detector to flag obvious separation-vs-table-count impossibility."""
    best: list[int] = []
    nodes_sorted = sorted(adj.keys(), key=lambda n: len(adj[n]), reverse=True)
    for start in nodes_sorted[: min(40, num_nodes)]:
        clique = [start]
        for candidate in nodes_sorted:
            if candidate == start:
                continue
            if all(candidate in adj[member] for member in clique):
                clique.append(candidate)
        if len(clique) > len(best):
            best = clique
    return best


def run_pre_solve_diagnostics(
    guests: list[OptimizerGuest],
    tables: list[OptimizerTable],
    rules: list[OptimizerRule],
) -> tuple[
    list[Component],
    dict[str, int],
    list[tuple[str, str, str | None]],
    list[tuple[str, str]],
    list[SeatingConflict],
]:
    """Run deterministic feasibility checks before invoking OR-Tools CP-SAT."""
    active_tables = [t for t in tables if t.is_active]
    guest_map = {g.id: g for g in guests}
    components, guest_to_comp, sep_edges, soft_edges, conflicts = build_components_and_edges(guests, rules)

    total_capacity = sum(t.capacity for t in active_tables)
    if len(guests) > total_capacity:
        conflicts.append(
            SeatingConflict(
                code="INSUFFICIENT_CAPACITY",
                severity="error",
                message=f"{len(guests)} confirmed guests exceed total active table capacity ({total_capacity} seats).",
                guest_ids=[g.id for g in guests[:10]],
                suggestion=f"Add at least {len(guests) - total_capacity} more seats or activate/resize tables.",
            )
        )

    wheelchair_guests = [g for g in guests if g.wheelchair_accessible]
    total_accessible = sum(t.effective_accessible_seats() for t in active_tables)
    if len(wheelchair_guests) > total_accessible:
        conflicts.append(
            SeatingConflict(
                code="INSUFFICIENT_ACCESSIBLE_SEATS",
                severity="error",
                message=f"{len(wheelchair_guests)} wheelchair users require accessible seating, but only {total_accessible} accessible seats exist.",
                guest_ids=[g.id for g in wheelchair_guests],
                suggestion="Mark additional tables as wheelchair accessible or increase accessibleSeats counts.",
            )
        )

    # Hard warm capacity check
    hard_warm_guests = [g for g in guests if any(comp.hard_warm and g.id in comp.member_ids for comp in components)]
    total_warm = sum(t.capacity for t in active_tables if "warm_sheltered" in t.zones)
    if len(hard_warm_guests) > total_warm:
        conflicts.append(
            SeatingConflict(
                code="INSUFFICIENT_WARM_CAPACITY",
                severity="error",
                message=f"{len(hard_warm_guests)} guests require warm/sheltered tables, but only {total_warm} warm seats exist.",
                guest_ids=[g.id for g in hard_warm_guests],
                suggestion="Designate more tables as warm_sheltered or convert hard rules to soft preferences.",
            )
        )

    # Per-component eligibility & size check
    max_table_cap = max((t.capacity for t in active_tables), default=0)
    for comp in components:
        if max_table_cap > 0 and comp.size > max_table_cap:
            names = ", ".join(guest_map[gid].full_name for gid in comp.member_ids)
            conflicts.append(
                SeatingConflict(
                    code="PAIR_EXCEEDS_TABLE_CAPACITY",
                    severity="error",
                    message=f"Required seated-together group ({names}, {comp.size} guests) exceeds largest table capacity ({max_table_cap}).",
                    guest_ids=comp.member_ids,
                    suggestion="Increase a table capacity or relax one of the must_sit_together rules.",
                )
            )
            continue

        eligible_tables = [t for t in active_tables if component_can_sit(comp, t)]
        if len(eligible_tables) == 0 and len(active_tables) > 0:
            names = ", ".join(guest_map[gid].full_name for gid in comp.member_ids)
            conflicts.append(
                SeatingConflict(
                    code="NO_ELIGIBLE_TABLE",
                    severity="error",
                    message=f"No active table satisfies all hard requirements for {names}.",
                    guest_ids=comp.member_ids,
                    suggestion="Check combined constraints (e.g., wheelchair accessibility + warm zone + non-draught).",
                )
            )

    # Separation clique vs active table count
    sep_adj: dict[int, set[int]] = defaultdict(set)
    for a, b, _ in sep_edges:
        ca, cb = guest_to_comp[a], guest_to_comp[b]
        if ca != cb:
            sep_adj[ca].add(cb)
            sep_adj[cb].add(ca)
    if sep_adj and len(active_tables) > 0:
        clique = _max_clique_lower_bound(len(components), sep_adj)
        if len(clique) > len(active_tables):
            ids = [components[c].member_ids[0] for c in clique]
            names = ", ".join(guest_map[gid].full_name for gid in ids)
            conflicts.append(
                SeatingConflict(
                    code="SEPARATION_CYCLE_OR_CLIQUE",
                    severity="error",
                    message=f"{len(clique)} mutually separated guests ({names}) cannot fit across only {len(active_tables)} active tables.",
                    guest_ids=ids,
                    suggestion=f"Add at least {len(clique) - len(active_tables)} more tables or relax separation rules.",
                )
            )

    return components, guest_to_comp, sep_edges, soft_edges, conflicts
