from __future__ import annotations

from collections import defaultdict

from .models import SeatingConflict, ValidateRequest, ValidateResponse


def validate_assignments(request: ValidateRequest) -> ValidateResponse:
    """Validate a manually edited seating plan against every hard constraint."""
    guest_map = {g.id: g for g in request.guests}
    table_map = {t.id: t for t in request.tables if t.is_active}
    assign_map: dict[str, str] = {}
    violations: list[SeatingConflict] = []

    for a in request.assignments:
        if a.guest_id in guest_map and a.table_id in table_map:
            assign_map[a.guest_id] = a.table_id

    table_occupants: dict[str, list[str]] = defaultdict(list)
    for gid, tid in assign_map.items():
        table_occupants[tid].append(gid)

    # 1. Capacity & accessible seats
    for tid, gids in table_occupants.items():
        table = table_map[tid]
        if len(gids) > table.capacity:
            violations.append(
                SeatingConflict(
                    code="CAPACITY_EXCEEDED",
                    severity="error",
                    message=f"{table.label} has {len(gids)} guests assigned, exceeding its capacity of {table.capacity}.",
                    guest_ids=gids,
                    table_ids=[tid],
                    suggestion="Move one or more guests to a table with available seats.",
                )
            )
        wc_gids = [gid for gid in gids if guest_map[gid].wheelchair_accessible]
        acc_cap = table.effective_accessible_seats()
        if len(wc_gids) > acc_cap:
            names = ", ".join(guest_map[gid].full_name for gid in wc_gids)
            violations.append(
                SeatingConflict(
                    code="ACCESSIBILITY_VIOLATION",
                    severity="error",
                    message=f"{table.label} has {len(wc_gids)} wheelchair guest(s) ({names}) but only {acc_cap} accessible seat(s).",
                    guest_ids=wc_gids,
                    table_ids=[tid],
                    suggestion="Move wheelchair user to an accessible table with remaining accessible seats.",
                )
            )

    # 2. Caregiver pairing
    for g in request.guests:
        if g.requires_caregiver and g.caregiver_guest_id and g.caregiver_guest_id in guest_map:
            t1 = assign_map.get(g.id)
            t2 = assign_map.get(g.caregiver_guest_id)
            if t1 and t2 and t1 != t2:
                violations.append(
                    SeatingConflict(
                        code="CAREGIVER_SPLIT",
                        severity="error",
                        message=f"{g.full_name} must remain seated with caregiver {guest_map[g.caregiver_guest_id].full_name}.",
                        guest_ids=[g.id, g.caregiver_guest_id],
                        table_ids=[t1, t2],
                        suggestion="Move both guest and caregiver to the same table.",
                    )
                )

    # 3. Explicit hard rules
    for r in request.rules:
        if not r.is_hard:
            continue
        valid_ids = [gid for gid in r.guest_ids if gid in guest_map]
        if r.type == "must_separate" and len(valid_ids) >= 2:
            t1 = assign_map.get(valid_ids[0])
            t2 = assign_map.get(valid_ids[1])
            if t1 and t1 == t2:
                violations.append(
                    SeatingConflict(
                        code="SEPARATION_VIOLATION",
                        severity="error",
                        message=f"{guest_map[valid_ids[0]].full_name} and {guest_map[valid_ids[1]].full_name} must not share {table_map[t1].label}.",
                        guest_ids=[valid_ids[0], valid_ids[1]],
                        table_ids=[t1],
                        suggestion="Assign one of these guests to a different table.",
                    )
                )
        elif r.type == "must_sit_together" and len(valid_ids) >= 2:
            t1 = assign_map.get(valid_ids[0])
            t2 = assign_map.get(valid_ids[1])
            if t1 and t2 and t1 != t2:
                violations.append(
                    SeatingConflict(
                        code="CAREGIVER_SPLIT",
                        severity="error",
                        message=f"{guest_map[valid_ids[0]].full_name} and {guest_map[valid_ids[1]].full_name} must sit together.",
                        guest_ids=[valid_ids[0], valid_ids[1]],
                        table_ids=[t1, t2],
                    )
                )
        elif r.type == "avoid_draught":
            for gid in valid_ids:
                tid = assign_map.get(gid)
                if tid and "draught_prone" in table_map[tid].zones:
                    violations.append(
                        SeatingConflict(
                            code="DRAUGHT_VIOLATION",
                            severity="error",
                            message=f"{guest_map[gid].full_name} cannot be seated at draught-prone {table_map[tid].label}.",
                            guest_ids=[gid],
                            table_ids=[tid],
                        )
                    )
        elif r.type == "require_warm":
            for gid in valid_ids:
                tid = assign_map.get(gid)
                if tid and "warm_sheltered" not in table_map[tid].zones:
                    violations.append(
                        SeatingConflict(
                            code="WARM_REQUIREMENT_VIOLATION",
                            severity="error",
                            message=f"{guest_map[gid].full_name} requires a warm/sheltered table (currently {table_map[tid].label}).",
                            guest_ids=[gid],
                            table_ids=[tid],
                        )
                    )

    return ValidateResponse(
        event_id=request.event_id,
        valid=len(violations) == 0,
        violations=violations,
    )
