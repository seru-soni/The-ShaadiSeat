from __future__ import annotations

import os
import secrets
import shutil
import subprocess
import tempfile
import time
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pymongo import MongoClient

from shaadi_optimizer.api import app
from shaadi_optimizer.auth import hash_password, verify_password
from shaadi_optimizer.config import load_settings, validate_production_settings
from shaadi_optimizer.db import DynamoRepository
from shaadi_optimizer.mongo_db import MongoRepository
from shaadi_optimizer.routes import set_repo_override
from shaadi_optimizer.security import rate_limiter
from test_aws_api import InMemoryDynamoTable

TEST_JWT_SECRET = "s" * 40


def _reset_env(auth_mode: str = "jwt", environment: str = "test") -> None:
    os.environ["ENVIRONMENT"] = environment
    os.environ["AUTH_MODE"] = auth_mode
    os.environ["JWT_SECRET"] = TEST_JWT_SECRET
    os.environ["ALLOW_ORGANIZER_SIGNUP"] = "true"
    os.environ["RATE_LIMIT_AUTH_PER_MIN"] = "50"
    os.environ["RATE_LIMIT_SOLVE_PER_MIN"] = "3"
    rate_limiter.reset()


def test_scrypt_password_hashing_and_constant_time_verify():
    pw = "Sh@adiSecure2027!"
    h1 = hash_password(pw)
    h2 = hash_password(pw)
    assert h1.startswith("scrypt$")
    assert h1 != h2  # Random salt per hash
    assert verify_password(pw, h1) is True
    assert verify_password("WrongPassword!", h1) is False
    assert verify_password("", h1) is False
    with pytest.raises(ValueError):
        hash_password("short")


def test_production_settings_fail_fast_guards():
    # dev_bypass blocked in production
    os.environ["ENVIRONMENT"] = "production"
    os.environ["AUTH_MODE"] = "dev_bypass"
    with pytest.raises(RuntimeError, match="dev_bypass"):
        validate_production_settings(load_settings())

    # Weak JWT_SECRET blocked in production
    os.environ["AUTH_MODE"] = "jwt"
    os.environ["JWT_SECRET"] = "too-short"
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        validate_production_settings(load_settings())

    # Wildcard CORS blocked in production
    os.environ["JWT_SECRET"] = TEST_JWT_SECRET
    os.environ["CORS_ORIGINS"] = "*"
    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        validate_production_settings(load_settings())

    # Restore safe test defaults
    os.environ["CORS_ORIGINS"] = "http://localhost:5173"
    _reset_env()


def test_jwt_auth_history_audit_assistant_and_rate_limiting():
    _reset_env(auth_mode="jwt", environment="test")
    table = InMemoryDynamoTable()
    set_repo_override(DynamoRepository(table))
    client = TestClient(app)

    try:
        # 1. Register organizer + guest accounts (passwords hashed, never returned!)
        reg_org = client.post(
            "/auth/register",
            json={"email": "org@shaadi.test", "password": "StrongPassword1!", "fullName": "Meera Kapoor", "role": "organizer"},
        )
        assert reg_org.status_code == 201
        org_data = reg_org.json()
        assert "passwordHash" not in str(org_data)
        assert org_data["user"]["role"] == "organizer"
        org_headers = {"Authorization": f"Bearer {org_data['accessToken']}"}

        # Duplicate registration blocked
        assert (
            client.post(
                "/auth/register",
                json={"email": "org@shaadi.test", "password": "StrongPassword1!", "fullName": "Dup", "role": "organizer"},
            ).status_code
            == 409
        )

        # Wrong password rejected
        assert client.post("/auth/login", json={"email": "org@shaadi.test", "password": "wrong"}).status_code == 401

        # Valid login + refresh token flow
        login_org = client.post("/auth/login", json={"email": "org@shaadi.test", "password": "StrongPassword1!"})
        assert login_org.status_code == 200
        refreshed = client.post("/auth/refresh", json={"refreshToken": login_org.json()["refreshToken"]})
        assert refreshed.status_code == 200
        # Access token rejected as refresh token
        assert client.post("/auth/refresh", json={"refreshToken": login_org.json()["accessToken"]}).status_code == 401

        # Guest registration
        reg_gst = client.post(
            "/auth/register",
            json={"email": "rohan@shaadi.test", "password": "GuestPassword1!", "fullName": "Rohan Sharma", "role": "guest"},
        )
        assert reg_gst.status_code == 201
        gst_headers = {"Authorization": f"Bearer {reg_gst.json()['accessToken']}"}

        # Organizer self-signup disabled check
        os.environ["ALLOW_ORGANIZER_SIGNUP"] = "false"
        blocked_org = client.post(
            "/auth/register",
            json={"email": "evil@shaadi.test", "password": "StrongPassword1!", "fullName": "Evil", "role": "organizer"},
        )
        assert blocked_org.status_code == 403
        os.environ["ALLOW_ORGANIZER_SIGNUP"] = "true"

        # 2. Security headers present on responses
        me = client.get("/auth/me", headers=org_headers)
        assert me.status_code == 200
        assert me.headers.get("X-Content-Type-Options") == "nosniff"
        assert me.headers.get("X-Frame-Options") == "DENY"

        # 3. Create event, guest, venue, solve & publish -> verify History, Audit, and Assistant!
        evt = client.post(
            "/events",
            headers=org_headers,
            json={
                "id": "evt-jwt",
                "title": "JWT Reception",
                "couplePrimary": "Ananya",
                "coupleSecondary": "Arjun",
                "dateISO": "2027-02-14",
                "displayDate": "14 February 2027",
                "venueName": "Amber Courtyard",
                "venueAddress": "Jaipur",
                "rsvpDeadline": "1 February 2027",
                "rsvpDeadlineISO": "2027-02-01",
            },
        )
        assert evt.status_code == 201
        client.post("/events/evt-jwt/households", headers=org_headers, json={"id": "hh-1", "name": "Sharma", "maxAllowedGuests": 2})
        client.post(
            "/events/evt-jwt/guests",
            headers=org_headers,
            json={"id": "g1", "householdId": "hh-1", "fullName": "Rohan Sharma", "email": "rohan@shaadi.test", "rsvpStatus": "confirmed", "preferences": {}, "accessibility": {"wheelchairAccessible": False}},
        )
        client.put(
            "/events/evt-jwt/venue",
            headers=org_headers,
            json={
                "id": "v1",
                "name": "Amber Courtyard",
                "tables": [{"id": "t1", "eventId": "evt-jwt", "label": "Table 1 · Lotus", "shape": "round", "capacity": 6, "zones": ["warm_sheltered"], "accessibleSeats": 2, "isActive": True}],
                "landmarks": [],
            },
        )
        solve_payload = {
            "event_id": "evt-jwt",
            "guests": [{"id": "g1", "full_name": "Rohan Sharma", "household_id": "hh-1"}],
            "tables": [{"id": "t1", "label": "Table 1 · Lotus", "capacity": 6, "zones": ["warm_sheltered"]}],
        }
        solved = client.post("/events/evt-jwt/seating/solve", headers=org_headers, json=solve_payload)
        assert solved.status_code == 200
        plan_id = solved.json()["id"]
        pub = client.post(f"/events/evt-jwt/plans/{plan_id}/publish", headers=org_headers)
        assert pub.status_code == 200

        # Real DB-backed History & Audit
        org_hist = client.get("/history", headers=org_headers)
        assert org_hist.status_code == 200 and org_hist.json()[0]["badge"] == "Published"
        gst_hist = client.get("/history", headers=gst_headers)
        assert gst_hist.status_code == 200 and gst_hist.json()[0]["badge"] == "Seated"
        assert "Table 1 · Lotus" in gst_hist.json()[0]["summary"]

        assert client.get("/events/evt-jwt/audit", headers=gst_headers).status_code == 403
        audits = client.get("/events/evt-jwt/audit", headers=org_headers)
        assert audits.status_code == 200 and len(audits.json()) >= 3

        # Real DB-grounded Assistant (role & privacy isolated)
        org_ans = client.post("/assistant/query", headers=org_headers, json={"eventId": "evt-jwt", "question": "How many guests confirmed?"})
        assert org_ans.status_code == 200 and "Confirmed: 1" in org_ans.json()["text"]
        gst_ans = client.post("/assistant/query", headers=gst_headers, json={"eventId": "evt-jwt", "question": "Which table am I assigned to?"})
        assert gst_ans.status_code == 200 and "Table 1 · Lotus" in gst_ans.json()["text"]

        # 4. Rate limiter triggers HTTP 429 on expensive solver endpoint (limit=3/min)
        statuses = [
            client.post("/events/evt-jwt/seating/solve", headers=org_headers, json=solve_payload).status_code
            for _ in range(3)
        ]
        assert 429 in statuses

        # 5. Production mode blocks dev_bypass headers completely
        os.environ["ENVIRONMENT"] = "production"
        os.environ["AUTH_MODE"] = "dev_bypass"
        assert client.get("/events", headers={"X-Dev-User-Sub": "org-1", "X-Dev-User-Role": "organizer"}).status_code == 503
    finally:
        set_repo_override(None)
        _reset_env(auth_mode="cognito", environment="test")


def test_mongodb_repository_real_local_mongod():
    """Tests MongoRepository end-to-end against a temporary local mongod instance if installed."""
    mongod_bin = shutil.which("mongod")
    if not mongod_bin:
        pytest.skip("mongod binary not installed locally.")

    port = 27099
    db_dir = tempfile.mkdtemp(prefix="shaadi_mongo_test_")
    proc = subprocess.Popen(
        [mongod_bin, "--dbpath", db_dir, "--port", str(port), "--bind_ip", "127.0.0.1", "--logpath", f"{db_dir}/mongod.log"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    client: MongoClient[dict[str, Any]] | None = None
    try:
        # Wait for mongod startup (up to 6s)
        deadline = time.time() + 6
        while time.time() < deadline:
            try:
                client = MongoClient(f"mongodb://127.0.0.1:{port}", serverSelectionTimeoutMS=500)
                client.admin.command("ping")
                break
            except Exception:
                time.sleep(0.25)
        assert client is not None

        db_name = f"shaadi_test_{secrets.token_hex(4)}"
        repo = MongoRepository(client[db_name], ensure_indexes=True)

        # Auth account never leaks passwordHash
        created = repo.create_auth_user(
            {"id": "usr-m1", "email": "mongo@test.dev", "fullName": "Mongo Org", "role": "organizer", "passwordHash": hash_password("MongoPass1!")}
        )
        assert "passwordHash" not in created
        raw_auth = repo.get_auth_user_by_email("mongo@test.dev")
        assert raw_auth and verify_password("MongoPass1!", raw_auth["passwordHash"])

        # Event -> guest -> venue -> plan -> publish -> strict guest seat lookup -> audit
        repo.put_event("usr-m1", {"id": "evt-m1", "title": "Mongo Ceremony", "dateISO": "2027-03-01", "status": "active"})
        assert len(repo.list_events_by_organizer("usr-m1")) == 1
        repo.put_guest("evt-m1", {"id": "gm1", "householdId": "hhm1", "fullName": "Rohan", "email": "rohan@m.dev", "rsvpStatus": "confirmed"})
        assert len(repo.list_events_for_guest_email("rohan@m.dev")) == 1
        repo.put_venue("evt-m1", {"id": "vm1", "tables": [{"id": "tm1", "label": "Table M1", "capacity": 6, "zones": ["vip"]}]})
        repo.put_plan("evt-m1", {"id": "pm1", "version": 1, "status": "draft", "assignments": [{"guestId": "gm1", "tableId": "tm1", "reasons": []}]})
        assert repo.get_published_seat_for_guest("evt-m1", "rohan@m.dev")["status"] == "plan_not_published"
        repo.publish_plan("evt-m1", "pm1")
        seat = repo.get_published_seat_for_guest("evt-m1", "rohan@m.dev")
        assert seat["status"] == "assigned" and seat["tableLabel"] == "Table M1"
        repo.put_audit_log("evt-m1", {"id": "am1", "actor": "mongo@test.dev", "action": "seating_published", "summary": "Published v1"})
        assert len(repo.list_audit_logs("evt-m1")) == 1

        # Token hash lookup
        repo.put_invitation("evt-m1", {"id": "im1", "householdId": "hhm1", "tokenHash": "abc123hash", "devRawToken": "SHOULD_BE_STRIPPED", "status": "sent"})
        found_inv = repo.get_invitation_by_token_hash("abc123hash")
        assert found_inv is not None and "devRawToken" not in found_inv
    finally:
        if client is not None:
            client.close()
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(db_dir, ignore_errors=True)
