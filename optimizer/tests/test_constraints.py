from shaadi_optimizer.models import (
    OptimizerGuest,
    OptimizerRule,
    OptimizerTable,
    SeatingAssignment,
    SolveRequest,
    ValidateRequest,
)
from shaadi_optimizer.solver import solve_seating
from shaadi_optimizer.validator import validate_assignments


def _guest(gid: str, name: str, hh: str, **kwargs) -> OptimizerGuest:
    return OptimizerGuest(id=gid, full_name=name, household_id=hh, **kwargs)


def _table(tid: str, label: str, cap: int = 4, **kwargs) -> OptimizerTable:
    return OptimizerTable(id=tid, label=label, capacity=cap, **kwargs)


def test_family_cohesion_keeps_households_together():
    guests = [
        _guest("g1", "Rohan", "hh1"),
        _guest("g2", "Priya", "hh1"),
        _guest("g3", "Anita", "hh2"),
        _guest("g4", "Rajesh", "hh2"),
        _guest("g5", "Deepa", "hh3"),
        _guest("g6", "Arvind", "hh3"),
    ]
    tables = [_table("t1", "Table 1", 4), _table("t2", "Table 2", 4)]
    res = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=tables))
    assert res.solver_status in ("OPTIMAL", "FEASIBLE")
    assert res.summary.assigned_count == 6
    assert res.summary.unassigned_count == 0
    assert res.summary.family_cohesion_pct == 100.0


def test_insufficient_capacity_detected():
    guests = [_guest(f"g{i}", f"G{i}", f"hh{i}") for i in range(5)]
    tables = [_table("t1", "Table 1", 4)]
    res = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=tables))
    assert res.solver_status == "INFEASIBLE"
    assert res.assignments == []
    assert any(c.code == "INSUFFICIENT_CAPACITY" for c in res.conflicts)


def test_wheelchair_accessibility_hard_constraint():
    guests = [
        _guest("w1", "W1", "h1", wheelchair_accessible=True),
        _guest("w2", "W2", "h2", wheelchair_accessible=True),
        _guest("w3", "W3", "h3", wheelchair_accessible=True),
    ]
    # Only 2 accessible seats -> infeasible
    bad_tables = [
        _table("t1", "T1", 4, zones=["wheelchair_accessible"], accessible_seats=2),
        _table("t2", "T2", 4),
    ]
    bad = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=bad_tables))
    assert bad.solver_status == "INFEASIBLE"
    assert any(c.code == "INSUFFICIENT_ACCESSIBLE_SEATS" for c in bad.conflicts)

    # 3 accessible seats across 2 tables -> feasible & 100% compliant
    ok_tables = [
        _table("t1", "T1", 4, zones=["wheelchair_accessible"], accessible_seats=2),
        _table("t2", "T2", 4, zones=["wheelchair_accessible"], accessible_seats=1),
    ]
    ok = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=ok_tables))
    assert ok.solver_status in ("OPTIMAL", "FEASIBLE")
    assert ok.summary.accessibility_satisfied == 3
    per_table = {}
    for a in ok.assignments:
        per_table[a.table_id] = per_table.get(a.table_id, 0) + 1
    assert per_table.get("t1", 0) <= 2
    assert per_table.get("t2", 0) <= 1


def test_separation_constraint_and_clique_infeasibility():
    guests = [_guest(f"g{i}", f"G{i}", f"hh{i}") for i in range(3)]
    rules = [
        OptimizerRule(id="r1", type="must_separate", guest_ids=["g0", "g1"], is_hard=True),
        OptimizerRule(id="r2", type="must_separate", guest_ids=["g1", "g2"], is_hard=True),
        OptimizerRule(id="r3", type="must_separate", guest_ids=["g0", "g2"], is_hard=True),
    ]
    # 3 mutually separated guests on 2 tables -> infeasible clique
    res_bad = solve_seating(
        SolveRequest(event_id="e1", guests=guests, tables=[_table("t1", "T1"), _table("t2", "T2")], rules=rules)
    )
    assert res_bad.solver_status == "INFEASIBLE"
    assert any(c.code == "SEPARATION_CYCLE_OR_CLIQUE" for c in res_bad.conflicts)

    # On 3 tables -> all separated
    res_ok = solve_seating(
        SolveRequest(
            event_id="e1",
            guests=guests,
            tables=[_table("t1", "T1"), _table("t2", "T2"), _table("t3", "T3")],
            rules=rules,
        )
    )
    assert res_ok.solver_status in ("OPTIMAL", "FEASIBLE")
    assigned_tables = {a.table_id for a in res_ok.assignments}
    assert len(assigned_tables) == 3


def test_caregiver_pairing_and_contradiction_detection():
    guests = [
        _guest("g1", "Rajesh", "h1", wheelchair_accessible=True, requires_caregiver=True, caregiver_guest_id="g2"),
        _guest("g2", "Anita", "h1"),
    ]
    tables = [
        _table("t1", "T1", 4, zones=["wheelchair_accessible"], accessible_seats=1),
        _table("t2", "T2", 4),
    ]
    ok = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=tables))
    assert ok.solver_status in ("OPTIMAL", "FEASIBLE")
    tmap = {a.guest_id: a.table_id for a in ok.assignments}
    assert tmap["g1"] == tmap["g2"] == "t1"
    assert "caregiver_paired" in next(a.reasons for a in ok.assignments if a.guest_id == "g1")

    # Contradiction with must_separate
    bad = solve_seating(
        SolveRequest(
            event_id="e1",
            guests=guests,
            tables=tables,
            rules=[OptimizerRule(id="r1", type="must_separate", guest_ids=["g1", "g2"], is_hard=True)],
        )
    )
    assert bad.solver_status == "INFEASIBLE"
    assert any(c.code == "SEPARATE_VS_TOGETHER_CONTRADICTION" for c in bad.conflicts)


def test_warm_seating_prioritizes_elders_over_standard():
    guests = [
        _guest("elder", "Dadi", "h1", relationship="Grandparent", is_elder_priority=True, prefer_warm_sheltered=True),
        _guest("std", "Sam", "h2", prefer_warm_sheltered=True),
    ]
    tables = [
        _table("warm", "Warm Table", 1, zones=["warm_sheltered"]),
        _table("reg", "Garden Table", 1),
    ]
    res = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=tables))
    assert res.solver_status == "OPTIMAL"
    tmap = {a.guest_id: a.table_id for a in res.assignments}
    assert tmap["elder"] == "warm"
    assert tmap["std"] == "reg"


def test_draught_avoidance_and_no_eligible_table():
    guests = [_guest("g1", "Elder", "h1", wheelchair_accessible=True)]
    tables = [_table("t1", "Draughty Accessible", 4, zones=["wheelchair_accessible", "draught_prone"], accessible_seats=2)]
    rules = [
        OptimizerRule(id="r1", type="avoid_draught", guest_ids=["g1"], is_hard=True),
    ]
    res = solve_seating(SolveRequest(event_id="e1", guests=guests, tables=tables, rules=rules))
    assert res.solver_status == "INFEASIBLE"
    assert any(c.code == "NO_ELIGIBLE_TABLE" for c in res.conflicts)


def test_manual_move_validator_catches_violations():
    guests = [
        _guest("g1", "Rajesh", "h1", wheelchair_accessible=True, requires_caregiver=True, caregiver_guest_id="g2"),
        _guest("g2", "Anita", "h1"),
        _guest("g3", "Rival", "h2"),
    ]
    tables = [
        _table("t1", "T1", 1, zones=["wheelchair_accessible"], accessible_seats=1),
        _table("t2", "T2", 2, zones=["draught_prone"]),
    ]
    rules = [
        OptimizerRule(id="r1", type="must_separate", guest_ids=["g2", "g3"], is_hard=True),
        OptimizerRule(id="r2", type="avoid_draught", guest_ids=["g2"], is_hard=True),
    ]
    # Deliberately invalid manual assignment:
    # - g1 at t2 (no wheelchair)
    # - g2 & g3 share t2 (separation violation + draught violation)
    # - g1 & g2 ok together here, test splitting too
    bad_assign = [
        SeatingAssignment(guest_id="g1", table_id="t1"),
        SeatingAssignment(guest_id="g2", table_id="t2"),
        SeatingAssignment(guest_id="g3", table_id="t2"),
    ]
    v = validate_assignments(
        ValidateRequest(event_id="e1", guests=guests, tables=tables, rules=rules, assignments=bad_assign)
    )
    assert v.valid is False
    codes = {viol.code for viol in v.violations}
    assert "CAREGIVER_SPLIT" in codes
    assert "SEPARATION_VIOLATION" in codes
    assert "DRAUGHT_VIOLATION" in codes


def test_seeded_ananya_arjun_ceremony_dataset():
    guests = [
        _guest("rohan", "Rohan Sharma", "sharma", category="Family", relationship="Representative", prefer_near_stage=True),
        _guest("priya", "Priya Sharma", "sharma", category="Family", relationship="Spouse", prefer_near_stage=True),
        _guest("kavita", "Kavita Sharma", "sharma", category="VIP", relationship="Grandparent", limited_mobility=True, is_elder_priority=True, requires_caregiver=True, caregiver_guest_id="rohan", prefer_warm_sheltered=True, prefer_quieter_area=True, is_vip=True),
        _guest("anita", "Anita Desai", "desai", category="Relatives", relationship="Representative"),
        _guest("rajesh", "Rajesh Desai", "desai", category="Relatives", relationship="Spouse", wheelchair_accessible=True, limited_mobility=True, is_elder_priority=True, requires_caregiver=True, caregiver_guest_id="anita", prefer_warm_sheltered=True),
        _guest("riya", "Riya Desai", "desai", category="Relatives", relationship="Child", preferred_friend_ids=["deepa"]),
        _guest("deepa", "Deepa Nair", "nair", category="Friends", relationship="Representative", prefer_near_stage=True, preferred_friend_ids=["riya"]),
        _guest("arvind", "Arvind Nair", "nair", category="Friends", relationship="Spouse", prefer_near_stage=True),
    ]
    tables = [
        _table("t1", "Lotus (Warm VIP)", 6, zones=["warm_sheltered", "wheelchair_accessible", "vip", "near_stage"], accessible_seats=2, is_vip_reserved=True),
        _table("t2", "Jasmine (Warm)", 6, zones=["warm_sheltered", "wheelchair_accessible", "quiet_zone"], accessible_seats=2),
        _table("t3", "Marigold", 6, zones=["near_stage"]),
        _table("t4", "Breeze", 6, zones=["draught_prone"]),
    ]
    res = solve_seating(SolveRequest(event_id="evt-ananya-arjun-ceremony", guests=guests, tables=tables))
    assert res.solver_status in ("OPTIMAL", "FEASIBLE")
    assert res.summary.assigned_count == 8
    assert res.summary.accessibility_satisfied == res.summary.accessibility_required
    assert res.summary.family_cohesion_pct == 100.0
    print(f"\n[Ceremony Seed] {res.solver_status} in {res.solve_time_ms}ms | cohesion={res.summary.family_cohesion_pct}% | prefs={res.summary.preferences_satisfied}/{res.summary.preferences_total}")
