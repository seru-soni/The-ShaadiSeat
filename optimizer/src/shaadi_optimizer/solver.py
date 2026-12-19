from __future__ import annotations

import time
from collections import defaultdict

from ortools.sat.python import cp_model

from .diagnostics import Component, component_can_sit, run_pre_solve_diagnostics
from .models import (
    ObjectiveWeights,
    OptimizerGuest,
    OptimizerTable,
    SeatingAssignment,
    SeatingConflict,
    SolveRequest,
    SolveResponse,
    SolveSummary,
)


def _unary_score(
    comp: Component,
    table: OptimizerTable,
    guest_map: dict[str, OptimizerGuest],
    weights: ObjectiveWeights,
) -> int:
    score = 0
    zones = set(table.zones)
    is_warm = "warm_sheltered" in zones
    is_draught = "draught_prone" in zones
    is_vip_table = table.is_vip_reserved or ("vip" in zones)
    is_stage = "near_stage" in zones
    is_quiet = "quiet_zone" in zones

    for gid in comp.member_ids:
        g = guest_map[gid]
        elder = g.is_elder_priority or g.limited_mobility or g.wheelchair_accessible or g.relationship == "Grandparent"

        if is_warm:
            if elder:
                score += weights.elder_warm_bonus
            elif g.prefer_warm_sheltered:
                score += weights.standard_warm_bonus

        if is_draught:
            if elder:
                score -= weights.elder_draught_penalty
            elif g.prefer_warm_sheltered:
                score -= weights.standard_draught_penalty

        if is_vip_table and (g.is_vip or g.category == "VIP"):
            score += weights.vip_table_bonus

        if is_stage and g.prefer_near_stage:
            score += weights.near_stage_bonus

        if is_quiet and g.prefer_quieter_area:
            score += weights.quiet_zone_bonus

    return score


def _explain_assignment(
    guest: OptimizerGuest,
    table: OptimizerTable,
    household_at_same_table: int,
    household_total: int,
    caregiver_same_table: bool,
    friend_same_table: bool,
) -> list[str]:
    reasons: list[str] = []
    zones = set(table.zones)
    elder = guest.is_elder_priority or guest.limited_mobility or guest.wheelchair_accessible or guest.relationship == "Grandparent"

    if guest.wheelchair_accessible:
        reasons.append("wheelchair_accessible")
    if caregiver_same_table:
        reasons.append("caregiver_paired")
    if household_total > 1 and household_at_same_table > 1:
        reasons.append("family_grouped")
    if "warm_sheltered" in zones and elder:
        reasons.append("warm_sheltered_priority")
    elif "warm_sheltered" in zones and guest.prefer_warm_sheltered:
        reasons.append("warm_sheltered")
    if (table.is_vip_reserved or "vip" in zones) and (guest.is_vip or guest.category == "VIP"):
        reasons.append("vip_table")
    if "near_stage" in zones and guest.prefer_near_stage:
        reasons.append("near_stage")
    if "quiet_zone" in zones and guest.prefer_quieter_area:
        reasons.append("quiet_zone")
    if friend_same_table:
        reasons.append("friend_paired")
    if "draught_prone" not in zones and elder:
        reasons.append("sheltered_from_draught")
    return reasons or ["balanced_capacity"]


def _build_summary(
    guests: list[OptimizerGuest],
    tables: list[OptimizerTable],
    assignments: list[SeatingAssignment],
) -> SolveSummary:
    if not guests:
        return SolveSummary(
            confirmed_count=0,
            assigned_count=0,
            unassigned_count=0,
            tables_used=0,
            family_cohesion_pct=100.0,
            preferences_satisfied=0,
            preferences_total=0,
            accessibility_satisfied=0,
            accessibility_required=0,
        )

    table_map = {t.id: t for t in tables}
    assign_map = {a.guest_id: a.table_id for a in assignments}
    tables_used = len(set(assign_map.values()))

    # Family cohesion: % of multi-member households seated together on a single table
    by_hh: dict[str, list[str]] = defaultdict(list)
    for g in guests:
        if g.sit_with_family:
            by_hh[g.household_id].append(g.id)
    multi_hhs = [members for members in by_hh.values() if len(members) >= 2]
    if multi_hhs:
        intact = sum(
            1
            for members in multi_hhs
            if len({assign_map.get(mid) for mid in members if mid in assign_map}) == 1
            and all(mid in assign_map for mid in members)
        )
        family_cohesion_pct = round((intact / len(multi_hhs)) * 100.0, 1)
    else:
        family_cohesion_pct = 100.0

    # Accessibility & preference counters
    acc_req = 0
    acc_sat = 0
    pref_total = 0
    pref_sat = 0

    for g in guests:
        tid = assign_map.get(g.id)
        table = table_map.get(tid) if tid else None
        zones = set(table.zones) if table else set()

        if g.wheelchair_accessible:
            acc_req += 1
            if table and table.effective_accessible_seats() > 0:
                acc_sat += 1
        if g.requires_caregiver and g.caregiver_guest_id:
            acc_req += 1
            if tid and tid == assign_map.get(g.caregiver_guest_id):
                acc_sat += 1

        if g.prefer_warm_sheltered or g.relationship == "Grandparent":
            pref_total += 1
            if "warm_sheltered" in zones:
                pref_sat += 1
        if g.prefer_near_stage:
            pref_total += 1
            if "near_stage" in zones:
                pref_sat += 1
        if g.prefer_quieter_area:
            pref_total += 1
            if "quiet_zone" in zones:
                pref_sat += 1
        if g.is_vip or g.category == "VIP":
            pref_total += 1
            if table and (table.is_vip_reserved or "vip" in zones):
                pref_sat += 1

    return SolveSummary(
        confirmed_count=len(guests),
        assigned_count=len(assignments),
        unassigned_count=len(guests) - len(assignments),
        tables_used=tables_used,
        family_cohesion_pct=family_cohesion_pct,
        preferences_satisfied=pref_sat,
        preferences_total=pref_total,
        accessibility_satisfied=acc_sat,
        accessibility_required=acc_req,
    )


def solve_seating(request: SolveRequest) -> SolveResponse:
    t0 = time.perf_counter()
    active_tables = [t for t in request.tables if t.is_active]
    guests = request.guests
    guest_map = {g.id: g for g in guests}

    if not guests:
        return SolveResponse(
            event_id=request.event_id,
            solver_status="OPTIMAL",
            objective_score=0,
            solve_time_ms=0,
            assignments=[],
            unassigned_guest_ids=[],
            conflicts=[
                SeatingConflict(
                    code="SOLVER_INFEASIBLE",
                    severity="warning",
                    message="No confirmed guests are eligible for seating optimization yet.",
                )
            ],
            summary=_build_summary([], active_tables, []),
        )

    components, guest_to_comp, sep_edges, soft_edges, conflicts = run_pre_solve_diagnostics(
        guests, active_tables, request.rules
    )
    blocking = [c for c in conflicts if c.severity == "error"]
    if blocking:
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        return SolveResponse(
            event_id=request.event_id,
            solver_status="INFEASIBLE",
            solve_time_ms=elapsed_ms,
            assignments=[],
            unassigned_guest_ids=[g.id for g in guests],
            conflicts=conflicts,
            summary=_build_summary(guests, active_tables, []),
        )

    model = cp_model.CpModel()
    weights = request.weights
    t_count = len(active_tables)

    # Decision variables y[(comp_idx, table_idx)] for FEASIBLE pairs only
    y: dict[tuple[int, int], cp_model.IntVar] = {}
    comp_tables: list[list[int]] = [[] for _ in components]
    table_comps: list[list[int]] = [[] for _ in active_tables]

    for comp in components:
        for ti, table in enumerate(active_tables):
            if component_can_sit(comp, table):
                var = model.NewBoolVar(f"y_c{comp.index}_t{ti}")
                y[(comp.index, ti)] = var
                comp_tables[comp.index].append(ti)
                table_comps[ti].append(comp.index)

    # Hard Constraint 1: Every component assigned to exactly one table
    for comp in components:
        model.Add(sum(y[(comp.index, ti)] for ti in comp_tables[comp.index]) == 1)

    # Hard Constraint 2: Table capacity
    for ti, table in enumerate(active_tables):
        if table_comps[ti]:
            model.Add(
                sum(components[ci].size * y[(ci, ti)] for ci in table_comps[ti]) <= table.capacity
            )

    # Hard Constraint 3: Accessible / wheelchair seats per table
    for ti, table in enumerate(active_tables):
        acc_cap = table.effective_accessible_seats()
        wc_terms = [
            components[ci].wheelchair_count * y[(ci, ti)]
            for ci in table_comps[ti]
            if components[ci].wheelchair_count > 0
        ]
        if wc_terms:
            model.Add(sum(wc_terms) <= acc_cap)

    # Hard Constraint 4: Separation pairs (between distinct components)
    seen_sep: set[tuple[int, int]] = set()
    for a, b, _ in sep_edges:
        ca, cb = guest_to_comp[a], guest_to_comp[b]
        if ca == cb:
            continue
        key = (ca, cb) if ca < cb else (cb, ca)
        if key in seen_sep:
            continue
        seen_sep.add(key)
        common_tables = set(comp_tables[ca]).intersection(comp_tables[cb])
        for ti in common_tables:
            model.Add(y[(ca, ti)] + y[(cb, ti)] <= 1)

    # Objective terms
    obj_terms: list[cp_model.LinearExpr] = []

    # 1. Unary zone/priority scores
    for (ci, ti), var in y.items():
        u = _unary_score(components[ci], active_tables[ti], guest_map, weights)
        if u != 0:
            obj_terms.append(u * var)

    # 2. Compact table usage (gentle tie-breaker so guests aren't needlessly scattered)
    table_used: list[cp_model.IntVar] = []
    for ti in range(t_count):
        if not table_comps[ti]:
            continue
        used_var = model.NewBoolVar(f"used_t{ti}")
        table_used.append(used_var)
        model.Add(sum(y[(ci, ti)] for ci in table_comps[ti]) >= used_var)
        model.Add(sum(y[(ci, ti)] for ci in table_comps[ti]) <= len(table_comps[ti]) * used_var)
        obj_terms.append(-weights.table_open_penalty * used_var)

    # 3. Family/household cohesion via minimal distinct-tables formulation:
    #    For each household spanning >1 component, minimize count of distinct tables occupied.
    hh_comps: dict[str, set[int]] = defaultdict(set)
    for g in guests:
        if g.sit_with_family:
            hh_comps[g.household_id].add(guest_to_comp[g.id])

    for hh_id, cset in hh_comps.items():
        if len(cset) < 2:
            continue
        c_list = list(cset)
        relevant_tables = sorted(set().union(*(comp_tables[ci] for ci in c_list)))
        for ti in relevant_tables:
            present = model.NewBoolVar(f"hh_{hh_id}_t{ti}")
            terms = [y[(ci, ti)] for ci in c_list if (ci, ti) in y]
            if not terms:
                continue
            model.AddMaxEquality(present, terms)
            obj_terms.append(-weights.family_split_penalty * present)

    # 4. Soft friend / prefer_together pairs
    for idx, (ga, gb) in enumerate(soft_edges):
        ca, cb = guest_to_comp[ga], guest_to_comp[gb]
        if ca == cb:
            continue
        common = sorted(set(comp_tables[ca]).intersection(comp_tables[cb]))
        for ti in common:
            both = model.NewBoolVar(f"soft_{idx}_t{ti}")
            model.Add(both <= y[(ca, ti)])
            model.Add(both <= y[(cb, ti)])
            obj_terms.append(weights.friend_together_bonus * both)

    model.Maximize(sum(obj_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = request.max_time_seconds
    solver.parameters.num_search_workers = request.num_workers
    solver.parameters.random_seed = 42  # Deterministic repeatable output

    status = solver.Solve(model)
    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    status_name = solver.StatusName(status)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        conflicts.append(
            SeatingConflict(
                code="SOLVER_INFEASIBLE",
                severity="error",
                message=(
                    "No feasible seating plan satisfies all hard constraints simultaneously "
                    f"(solver status: {status_name})."
                ),
                suggestion="Review separation rules, caregiver pairings, table capacities, or add an accessible/warm table.",
            )
        )
        return SolveResponse(
            event_id=request.event_id,
            solver_status="INFEASIBLE" if status == cp_model.INFEASIBLE else status_name,  # type: ignore[arg-type]
            solve_time_ms=elapsed_ms,
            assignments=[],
            unassigned_guest_ids=[g.id for g in guests],
            conflicts=conflicts,
            summary=_build_summary(guests, active_tables, []),
        )

    # Extract exact deterministic assignments
    guest_table_id: dict[str, str] = {}
    for comp in components:
        chosen_ti = next(ti for ti in comp_tables[comp.index] if solver.Value(y[(comp.index, ti)]) == 1)
        tid = active_tables[chosen_ti].id
        for gid in comp.member_ids:
            guest_table_id[gid] = tid

    table_map = {t.id: t for t in active_tables}
    hh_members: dict[str, list[str]] = defaultdict(list)
    for g in guests:
        hh_members[g.household_id].append(g.id)

    assignments: list[SeatingAssignment] = []
    for g in guests:
        tid = guest_table_id[g.id]
        table = table_map[tid]
        members = hh_members[g.household_id]
        same_hh = sum(1 for mid in members if guest_table_id.get(mid) == tid)
        cg_same = bool(
            g.requires_caregiver
            and g.caregiver_guest_id
            and guest_table_id.get(g.caregiver_guest_id) == tid
        )
        friend_same = any(guest_table_id.get(fid) == tid for fid in g.preferred_friend_ids)
        assignments.append(
            SeatingAssignment(
                guest_id=g.id,
                table_id=tid,
                reasons=_explain_assignment(g, table, same_hh, len(members), cg_same, friend_same),
            )
        )

    return SolveResponse(
        event_id=request.event_id,
        solver_status="OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE",
        objective_score=int(solver.ObjectiveValue()),
        solve_time_ms=elapsed_ms,
        assignments=assignments,
        unassigned_guest_ids=[],
        conflicts=conflicts,
        summary=_build_summary(guests, active_tables, assignments),
    )
