from __future__ import annotations

import os
from typing import Any

from fastapi.testclient import TestClient

from shaadi_optimizer.api import app
from shaadi_optimizer.db import DynamoRepository
from shaadi_optimizer.routes import set_repo_override


class InMemoryDynamoTable:
    """Minimal in-memory DynamoDB table test double supporting PK/SK + GSI1/2/3 queries."""

    def __init__(self) -> None:
        self.items: dict[tuple[str, str], dict[str, Any]] = {}

    def put_item(self, Item: dict[str, Any]) -> None:
        self.items[(Item["PK"], Item["SK"])] = dict(Item)

    def get_item(self, Key: dict[str, str]) -> dict[str, Any]:
        found = self.items.get((Key["PK"], Key["SK"]))
        return {"Item": dict(found)} if found else {}

    def delete_item(self, Key: dict[str, str]) -> None:
        self.items.pop((Key["PK"], Key["SK"]), None)

    def query(self, KeyConditionExpression: Any, IndexName: str | None = None) -> dict[str, Any]:
        expr = KeyConditionExpression.get_expression()
        pk_attr, pk_val = None, None
        sk_attr, sk_op, sk_val = None, None, None

        def walk(node: Any) -> None:
            nonlocal pk_attr, pk_val, sk_attr, sk_op, sk_val
            e = node.get_expression()
            op = e["operator"]
            if op == "AND":
                for v in e["values"]:
                    walk(v)
            elif op == "=":
                left, right = e["values"]
                if left.name in ("PK", "GSI1PK", "GSI2PK", "GSI3PK"):
                    pk_attr, pk_val = left.name, right
                else:
                    sk_attr, sk_op, sk_val = left.name, "=", right
            elif op == "begins_with":
                left, right = e["values"]
                sk_attr, sk_op, sk_val = left.name, "begins_with", right

        walk(KeyConditionExpression)
        out: list[dict[str, Any]] = []
        for item in self.items.values():
            if pk_attr and item.get(pk_attr) != pk_val:
                continue
            if sk_attr:
                val = item.get(sk_attr)
                if not isinstance(val, str):
                    continue
                if sk_op == "=" and val != sk_val:
                    continue
                if sk_op == "begins_with" and not val.startswith(sk_val):
                    continue
            out.append(dict(item))
        return {"Items": out}


def _setup_client() -> tuple[TestClient, InMemoryDynamoTable]:
    os.environ["ENVIRONMENT"] = "test"
    os.environ["AUTH_MODE"] = "dev_bypass"
    table = InMemoryDynamoTable()
    set_repo_override(DynamoRepository(table))
    return TestClient(app), table


ORG1 = {"X-Dev-User-Sub": "org-1", "X-Dev-User-Email": "org1@demo.com", "X-Dev-User-Role": "organizer"}
ORG2 = {"X-Dev-User-Sub": "org-2", "X-Dev-User-Email": "org2@demo.com", "X-Dev-User-Role": "organizer"}
GUEST1 = {"X-Dev-User-Sub": "gst-1", "X-Dev-User-Email": "rohan@demo.com", "X-Dev-User-Role": "guest"}


def test_end_to_end_aws_routes_rbac_and_published_seat():
    client, table = _setup_client()
    try:
        # 1. Create event as ORG1
        r = client.post(
            "/events",
            headers=ORG1,
            json={
                "id": "evt-1",
                "title": "Wedding Ceremony",
                "couplePrimary": "Ananya",
                "coupleSecondary": "Arjun",
                "dateISO": "2027-01-24",
                "venueName": "Heritage Courtyard",
                "rsvpDeadlineISO": "2027-01-05",
            },
        )
        assert r.status_code == 201
        assert r.json()["organizerId"] == "org-1"

        # 2. Cross-organizer & guest blocked from editing event
        assert client.put("/events/evt-1", headers=ORG2, json={"title": "Hijack"}).status_code == 403
        assert client.post("/events", headers=GUEST1, json={"title": "Hack"}).status_code == 403

        # 3. Profile photo > 60KB rejected to respect DynamoDB 400KB item limit
        bad_prof = client.put("/profile", headers=GUEST1, json={"fullName": "Rohan", "photoDataUrl": "x" * 70_000})
        assert bad_prof.status_code == 400

        # 4. Create household + 2 individual guests (Rohan confirmed, Anita pending)
        hh = client.post("/events/evt-1/households", headers=ORG1, json={"id": "hh-1", "name": "Sharma Family", "maxAllowedGuests": 2})
        assert hh.status_code == 201
        g1 = client.post("/events/evt-1/guests", headers=ORG1, json={"id": "g1", "householdId": "hh-1", "fullName": "Rohan Sharma", "email": "rohan@demo.com", "rsvpStatus": "confirmed", "preferences": {}, "accessibility": {"wheelchairAccessible": False}})
        g2 = client.post("/events/evt-1/guests", headers=ORG1, json={"id": "g2", "householdId": "hh-1", "fullName": "Priya Sharma", "email": "priya@demo.com", "rsvpStatus": "pending", "preferences": {}, "accessibility": {"wheelchairAccessible": False}})
        assert g1.status_code == 201 and g2.status_code == 201

        # 5. Generate invitation -> rawToken returned ONCE, NEVER stored in DynamoDB!
        inv = client.post("/events/evt-1/invitations", headers=ORG1, json={"householdId": "hh-1"})
        assert inv.status_code == 201
        raw_token = inv.json()["rawToken"]
        stored_inv = table.items[("EVT#evt-1", f"INV#{inv.json()['invitation']['id']}")]
        assert "devRawToken" not in stored_inv
        assert raw_token not in str(stored_inv)

        # 6. Public invitation validation & household-only RSVP
        pub = client.get(f"/public/invitations/{raw_token}")
        assert pub.status_code == 200
        assert len(pub.json()["members"]) == 2
        assert client.get("/public/invitations/shd_nonexistent").status_code == 404

        # Reject unauthorized guestId outside household
        bad_rsvp = client.post(
            f"/public/invitations/{raw_token}/rsvp",
            json={"submittedByName": "Rohan", "memberResponses": [{"guestId": "evil-guest", "rsvpStatus": "confirmed"}]},
        )
        assert bad_rsvp.status_code == 403

        # 7. Save venue + run real OR-Tools /seating/solve -> draft stays hidden from guest!
        client.put(
            "/events/evt-1/venue",
            headers=ORG1,
            json={
                "id": "ven-1",
                "name": "Courtyard",
                "tables": [{"id": "t1", "eventId": "evt-1", "label": "Table 1 · Lotus", "shape": "round", "capacity": 6, "x": 50, "y": 50, "zones": ["warm_sheltered"], "accessibleSeats": 2, "isVipReserved": False, "isActive": True}],
                "landmarks": [],
            },
        )
        solved = client.post(
            "/events/evt-1/seating/solve",
            headers=ORG1,
            json={
                "event_id": "evt-1",
                "guests": [{"id": "g1", "full_name": "Rohan Sharma", "household_id": "hh-1", "prefer_warm_sheltered": True}],
                "tables": [{"id": "t1", "label": "Table 1 · Lotus", "capacity": 6, "zones": ["warm_sheltered"]}],
            },
        )
        assert solved.status_code == 200
        plan = solved.json()
        assert plan["status"] == "draft"
        assert plan["solverStatus"] == "OPTIMAL"

        # Guest MUST see plan_not_published while plan is draft
        seat_before = client.get("/events/evt-1/my-seat", headers=GUEST1).json()
        assert seat_before["status"] == "plan_not_published"

        # 8. Publish plan -> guest sees ONLY their own seat!
        pub_plan = client.post(f"/events/evt-1/plans/{plan['id']}/publish", headers=ORG1)
        assert pub_plan.status_code == 200 and pub_plan.json()["status"] == "published"

        seat_after = client.get("/events/evt-1/my-seat", headers=GUEST1).json()
        assert seat_after["status"] == "assigned"
        assert seat_after["tableLabel"] == "Table 1 · Lotus"
        assert seat_after["guestId"] == "g1"

        # 8b. Validate manual move returns camelCase conflict keys (guestIds/tableIds)
        bad_val = client.post(
            "/events/evt-1/seating/validate",
            headers=ORG1,
            json={
                "event_id": "evt-1",
                "guests": [
                    {"id": "g1", "full_name": "Rohan Sharma", "household_id": "hh-1"},
                    {"id": "g2", "full_name": "Priya Sharma", "household_id": "hh-1"},
                ],
                "tables": [{"id": "t1", "label": "Table 1 · Lotus", "capacity": 1, "zones": []}],
                "assignments": [
                    {"guest_id": "g1", "table_id": "t1", "reasons": []},
                    {"guest_id": "g2", "table_id": "t1", "reasons": []},
                ],
            },
        )
        assert bad_val.status_code == 200
        assert bad_val.json()["valid"] is False
        assert "guestIds" in bad_val.json()["violations"][0]
        assert "guest_ids" not in bad_val.json()["violations"][0]

        # 8c. Manual plan edit via PUT reverts published plan back to draft
        edited = client.put(
            f"/events/evt-1/plans/{plan['id']}",
            headers=ORG1,
            json={**plan, "assignments": plan["assignments"]},
        )
        assert edited.status_code == 200 and edited.json()["status"] == "draft"
        assert client.get("/events/evt-1/my-seat", headers=GUEST1).json()["status"] == "plan_not_published"

        # 8d. Authenticated guest household lookup & RSVP (strictly scoped to own household)
        hh_me = client.get("/events/evt-1/my-household", headers=GUEST1)
        assert hh_me.status_code == 200
        assert hh_me.json()["household"]["id"] == "hh-1"
        assert len(hh_me.json()["members"]) == 2

        # Block outside-household guest modification
        bad_my_rsvp = client.post(
            "/events/evt-1/my-rsvp",
            headers=GUEST1,
            json={"submittedByName": "Rohan", "memberResponses": [{"guestId": "evil-id", "rsvpStatus": "confirmed"}]},
        )
        assert bad_my_rsvp.status_code == 403

        ok_my_rsvp = client.post(
            "/events/evt-1/my-rsvp",
            headers=GUEST1,
            json={
                "submittedByName": "Rohan Sharma",
                "memberResponses": [
                    {"guestId": "g1", "rsvpStatus": "confirmed", "preferences": {}, "accessibility": {"wheelchairAccessible": False}},
                    {"guestId": "g2", "rsvpStatus": "confirmed", "preferences": {}, "accessibility": {"wheelchairAccessible": False}},
                ],
            },
        )
        assert ok_my_rsvp.status_code == 200 and ok_my_rsvp.json()["ok"] is True

        # Organizer reads RSVP submissions & logs a reminder (blocked for non-owners/guests)
        assert client.get("/events/evt-1/rsvps", headers=GUEST1).status_code == 403
        rsvps = client.get("/events/evt-1/rsvps", headers=ORG1)
        assert rsvps.status_code == 200 and len(rsvps.json()) == 1
        rem = client.post(
            "/events/evt-1/reminders",
            headers=ORG1,
            json={"householdId": "hh-1", "type": "invitation_reminder"},
        )
        assert rem.status_code == 201 and rem.json()["deliveryChannel"] == "simulated_dev"

        # 9. Revoke invitation -> public link returns 410 Gone
        rev = client.post(f"/events/evt-1/invitations/{inv.json()['invitation']['id']}/revoke", headers=ORG1)
        assert rev.status_code == 200
        assert client.get(f"/public/invitations/{raw_token}").status_code == 410

        # 10. Unauthenticated request rejected when AUTH_MODE=cognito
        os.environ["AUTH_MODE"] = "cognito"
        assert client.get("/events").status_code == 401
    finally:
        set_repo_override(None)
        os.environ["AUTH_MODE"] = "cognito"


def test_failed_writes_deadline_and_expired_cognito_jwt():
    import time
    from types import SimpleNamespace
    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa
    from shaadi_optimizer import auth as auth_mod

    client, _ = _setup_client()
    try:
        # Past-deadline event & household
        client.post(
            "/events",
            headers=ORG1,
            json={
                "id": "evt-past",
                "title": "Past Deadline Event",
                "dateISO": "2027-01-24",
                "rsvpDeadlineISO": "2020-01-01",
            },
        )
        client.post("/events/evt-past/households", headers=ORG1, json={"id": "hh-p", "name": "Past HH", "maxAllowedGuests": 1})
        client.post(
            "/events/evt-past/guests",
            headers=ORG1,
            json={"id": "gp1", "householdId": "hh-p", "fullName": "Rohan", "email": "rohan@demo.com", "rsvpStatus": "pending"},
        )
        # Deadline passed -> authenticated my-rsvp fails with 400
        late = client.post(
            "/events/evt-past/my-rsvp",
            headers=GUEST1,
            json={"submittedByName": "Rohan", "memberResponses": [{"guestId": "gp1", "rsvpStatus": "confirmed"}]},
        )
        assert late.status_code == 400
        assert "deadline" in late.json()["detail"].lower()

        # Future-deadline event for negative write assertions
        client.post(
            "/events",
            headers=ORG1,
            json={"id": "evt-2", "title": "Write Guard Event", "dateISO": "2027-02-01", "rsvpDeadlineISO": "2027-01-20"},
        )
        client.post("/events/evt-2/households", headers=ORG1, json={"id": "hh-2", "name": "Guard HH", "maxAllowedGuests": 1})
        client.post(
            "/events/evt-2/guests",
            headers=ORG1,
            json={"id": "gg1", "householdId": "hh-2", "fullName": "Rohan", "email": "rohan@demo.com", "rsvpStatus": "confirmed"},
        )

        # Exceeding household allowance -> 400
        over = client.post(
            "/events/evt-2/my-rsvp",
            headers=GUEST1,
            json={
                "submittedByName": "Rohan",
                "memberResponses": [
                    {"guestId": "gg1", "rsvpStatus": "confirmed"},
                    {"guestId": "gg2", "rsvpStatus": "confirmed"},
                ],
            },
        )
        assert over.status_code == 400

        # Non-existent event & plan -> 404
        assert client.put("/events/evt-missing/venue", headers=ORG1, json={"tables": []}).status_code == 404
        assert client.post("/events/evt-2/plans/plan-missing/publish", headers=ORG1).status_code == 404
        assert client.post("/events/evt-2/invitations/inv-missing/revoke", headers=ORG1).status_code == 404

        # Cross-organizer & guest blocked from all write routes -> 403
        for headers in (ORG2, GUEST1):
            assert client.put("/events/evt-2/venue", headers=headers, json={"tables": []}).status_code == 403
            assert client.post("/events/evt-2/rules", headers=headers, json={"type": "must_separate", "guestIds": ["gg1", "gg2"]}).status_code == 403
            assert client.delete("/events/evt-2/rules/r1", headers=headers).status_code == 403
            assert client.post("/events/evt-2/guests", headers=headers, json={"fullName": "X"}).status_code == 403
            assert client.delete("/events/evt-2/guests/gg1", headers=headers).status_code == 403
            assert client.post("/events/evt-2/plans/p1/publish", headers=headers).status_code == 403
            assert client.post("/events/evt-2/seating/solve", headers=headers, json={"event_id": "evt-2", "guests": [], "tables": []}).status_code == 403

        # Expired / wrong-audience / malformed Cognito JWT rejected with 401
        priv_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pub_key = priv_key.public_key()
        orig_jwks = auth_mod._get_jwks_client
        auth_mod._get_jwks_client = lambda _url: SimpleNamespace(
            get_signing_key_from_jwt=lambda _tok: SimpleNamespace(key=pub_key)
        )
        os.environ["AUTH_MODE"] = "cognito"
        os.environ["COGNITO_REGION"] = "ap-south-1"
        os.environ["COGNITO_USER_POOL_ID"] = "ap-south-1_TestPool"
        os.environ["COGNITO_APP_CLIENT_ID"] = "test-client-id"
        issuer = "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_TestPool"

        expired_tok = jwt.encode(
            {"sub": "u1", "email": "org1@demo.com", "token_use": "id", "aud": "test-client-id", "iss": issuer, "exp": int(time.time()) - 120},
            priv_key,
            algorithm="RS256",
        )
        wrong_aud_tok = jwt.encode(
            {"sub": "u1", "email": "org1@demo.com", "token_use": "id", "aud": "wrong-client", "iss": issuer, "exp": int(time.time()) + 300},
            priv_key,
            algorithm="RS256",
        )
        valid_tok = jwt.encode(
            {
                "sub": "org-1",
                "email": "org1@demo.com",
                "token_use": "id",
                "aud": "test-client-id",
                "iss": issuer,
                "cognito:groups": ["organizer"],
                "exp": int(time.time()) + 300,
            },
            priv_key,
            algorithm="RS256",
        )
        try:
            assert client.get("/events", headers={"Authorization": f"Bearer {expired_tok}"}).status_code == 401
            assert client.get("/events", headers={"Authorization": f"Bearer {wrong_aud_tok}"}).status_code == 401
            assert client.get("/events", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401
            ok = client.get("/events", headers={"Authorization": f"Bearer {valid_tok}"})
            assert ok.status_code == 200
            assert len(ok.json()) == 2
        finally:
            auth_mod._get_jwks_client = orig_jwks
    finally:
        set_repo_override(None)
        os.environ["AUTH_MODE"] = "cognito"
