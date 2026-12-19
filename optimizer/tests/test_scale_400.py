import random

from shaadi_optimizer.models import OptimizerGuest, OptimizerRule, OptimizerTable, SolveRequest
from shaadi_optimizer.solver import solve_seating
from shaadi_optimizer.validator import validate_assignments
from shaadi_optimizer.models import ValidateRequest


def test_400_guest_realistic_wedding_benchmark():
    """Realistic 400-guest stress test with accessibility, warm zones, draught zones, caregivers, separations & friend links."""
    rng = random.Random(2027)
    guests: list[OptimizerGuest] = []
    rules: list[OptimizerRule] = []
    households: list[list[str]] = []

    gid_counter = 1
    hh_counter = 1
    while len(guests) < 400:
        remaining = 400 - len(guests)
        size = min(remaining, rng.choice([2, 3, 4, 4, 5, 6]))
        hh_id = f"hh_{hh_counter}"
        hh_members: list[str] = []
        cat = rng.choice(["Family", "Friends", "Relatives", "Colleagues", "VIP"])
        for m in range(size):
            gid = f"g_{gid_counter}"
            gid_counter += 1
            hh_members.append(gid)
            is_gp = (m == size - 1 and size >= 4 and rng.random() < 0.35)
            is_wc = (len([g for g in guests if g.wheelchair_accessible]) < 20 and rng.random() < 0.08)
            guests.append(
                OptimizerGuest(
                    id=gid,
                    full_name=f"Guest {gid}",
                    household_id=hh_id,
                    category=cat,
                    relationship="Grandparent" if is_gp else ("Representative" if m == 0 else "Relative"),
                    wheelchair_accessible=is_wc,
                    limited_mobility=is_gp or is_wc,
                    is_elder_priority=is_gp or is_wc,
                    is_vip=(cat == "VIP"),
                    sit_with_family=True,
                    prefer_warm_sheltered=is_gp or (rng.random() < 0.18),
                    prefer_near_stage=(rng.random() < 0.25),
                    prefer_quieter_area=is_gp or (rng.random() < 0.20),
                )
            )
        # Pair caregiver inside same household for wheelchair guests (up to 18 pairs)
        for member_id in hh_members:
            g_obj = next(g for g in guests if g.id == member_id)
            if g_obj.wheelchair_accessible and len(hh_members) >= 2:
                companion = next((m for m in hh_members if m != member_id), None)
                if companion:
                    g_obj.requires_caregiver = True
                    g_obj.caregiver_guest_id = companion
        households.append(hh_members)
        hh_counter += 1

    # 15 separation constraints across distinct households
    sep_count = 0
    for i in range(len(households) - 1):
        if sep_count >= 15:
            break
        a = households[i][0]
        b = households[(i + 7) % len(households)][0]
        if a != b:
            rules.append(OptimizerRule(id=f"sep_{sep_count}", type="must_separate", guest_ids=[a, b], is_hard=True))
            sep_count += 1

    # 30 cross-household friend preferences
    friend_count = 0
    for i in range(0, len(households), 2):
        if friend_count >= 30:
            break
        j = (i + 5) % len(households)
        if i != j:
            g_a = next(g for g in guests if g.id == households[i][0])
            g_a.preferred_friend_ids.append(households[j][0])
            friend_count += 1

    # 42 tables totaling 420 seats (20+ headroom)
    tables: list[OptimizerTable] = []
    for ti in range(42):
        zones = []
        acc_seats = 0
        is_vip = False
        if ti < 8:
            zones.extend(["warm_sheltered", "wheelchair_accessible"])
            acc_seats = 4
        elif ti < 14:
            zones.append("wheelchair_accessible")
            acc_seats = 2
        if ti < 6:
            zones.append("vip")
            is_vip = True
        if ti < 12:
            zones.append("near_stage")
        if 12 <= ti < 24:
            zones.append("quiet_zone")
        if ti >= 36:
            zones.append("draught_prone")

        tables.append(
            OptimizerTable(
                id=f"t_{ti+1}",
                label=f"Table {ti+1}",
                shape="round" if ti % 3 != 0 else "rectangular",
                capacity=10,
                accessible_seats=acc_seats,
                zones=zones,
                is_vip_reserved=is_vip,
            )
        )

    res = solve_seating(
        SolveRequest(
            event_id="stress-400",
            guests=guests,
            tables=tables,
            rules=rules,
            max_time_seconds=25.0,
            num_workers=8,
        )
    )

    print(
        f"\n[400-Guest Benchmark] status={res.solver_status} time={res.solve_time_ms}ms "
        f"assigned={res.summary.assigned_count}/400 tables_used={res.summary.tables_used}/42 "
        f"family_cohesion={res.summary.family_cohesion_pct}% "
        f"prefs={res.summary.preferences_satisfied}/{res.summary.preferences_total} "
        f"acc={res.summary.accessibility_satisfied}/{res.summary.accessibility_required}"
    )

    assert res.solver_status in ("OPTIMAL", "FEASIBLE")
    assert res.summary.assigned_count == 400
    assert res.summary.unassigned_count == 0
    assert res.summary.accessibility_satisfied == res.summary.accessibility_required

    # Independently verify ZERO hard-constraint violations using validator!
    validation = validate_assignments(
        ValidateRequest(
            event_id="stress-400",
            guests=guests,
            tables=tables,
            rules=rules,
            assignments=res.assignments,
        )
    )
    assert validation.valid is True, f"Violations: {validation.violations}"
