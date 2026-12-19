from __future__ import annotations

from typing import Any

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database

from .config import Settings
from .db import MAX_PROFILE_PHOTO_BYTES, utc_now_iso


def _clean_doc(doc: dict[str, Any] | None, *, strip_password: bool = True) -> dict[str, Any] | None:
    if not doc:
        return None
    out = {k: v for k, v in doc.items() if k != "_id"}
    if strip_password:
        out.pop("passwordHash", None)
    return out


class MongoRepository:
    """
    Production MongoDB / MongoDB Atlas repository adapter matching DynamoRepository's
    exact public interface so the FastAPI routes and OR-Tools optimizer stay decoupled
    from the underlying database engine.
    """

    def __init__(self, db: Database[dict[str, Any]], ensure_indexes: bool = True) -> None:
        self.db = db
        self.auth_users = db["auth_users"]
        self.profiles = db["profiles"]
        self.weddings = db["weddings"]
        self.events = db["events"]
        self.schedules = db["schedules"]
        self.households = db["households"]
        self.guests = db["guests"]
        self.invitations = db["invitations"]
        self.rsvps = db["rsvps"]
        self.notifications = db["notifications"]
        self.venues = db["venues"]
        self.rules = db["rules"]
        self.plans = db["plans"]
        self.audit_logs = db["audit_logs"]
        if ensure_indexes:
            self._ensure_indexes()

    def _ensure_indexes(self) -> None:
        self.auth_users.create_index([("email", ASCENDING)], unique=True)
        self.profiles.create_index([("id", ASCENDING)], unique=True)
        self.weddings.create_index([("id", ASCENDING)], unique=True)
        self.weddings.create_index([("organizerId", ASCENDING)])
        self.events.create_index([("id", ASCENDING)], unique=True)
        self.events.create_index([("organizerId", ASCENDING), ("dateISO", ASCENDING)])
        self.schedules.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.households.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.guests.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.guests.create_index([("email", ASCENDING)])
        self.invitations.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.invitations.create_index([("tokenHash", ASCENDING)], unique=True, sparse=True)
        self.rsvps.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.notifications.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.venues.create_index([("eventId", ASCENDING)], unique=True)
        self.rules.create_index([("eventId", ASCENDING), ("id", ASCENDING)], unique=True)
        self.plans.create_index([("eventId", ASCENDING), ("version", DESCENDING)])
        self.audit_logs.create_index([("eventId", ASCENDING), ("createdAt", DESCENDING)])

    @classmethod
    def from_settings(cls, settings: Settings) -> MongoRepository:
        if not settings.mongodb_uri:
            raise RuntimeError("MONGODB_URI must be set when DB_BACKEND=mongodb.")
        client: MongoClient[dict[str, Any]] = MongoClient(
            settings.mongodb_uri,
            serverSelectionTimeoutMS=5000,
        )
        return cls(client[settings.mongodb_db_name], ensure_indexes=True)

    # -------------------- Self-Hosted JWT Auth Accounts --------------------
    def get_auth_user_by_email(self, email: str) -> dict[str, Any] | None:
        clean_email = email.strip().lower()
        if not clean_email:
            return None
        doc = self.auth_users.find_one({"email": clean_email})
        return _clean_doc(doc, strip_password=False)

    def create_auth_user(self, record: dict[str, Any]) -> dict[str, Any]:
        clean_email = str(record["email"]).strip().lower()
        now = utc_now_iso()
        doc = {
            **record,
            "email": clean_email,
            "createdAt": record.get("createdAt") or now,
            "updatedAt": now,
        }
        self.auth_users.replace_one({"email": clean_email}, doc, upsert=True)
        return _clean_doc(doc, strip_password=True) or {}

    # -------------------- Profiles --------------------
    def get_profile(self, user_sub: str) -> dict[str, Any] | None:
        return _clean_doc(self.profiles.find_one({"id": user_sub}))

    def upsert_profile(self, user_sub: str, role: str, data: dict[str, Any]) -> dict[str, Any]:
        photo = data.get("photoDataUrl")
        if isinstance(photo, str) and len(photo) > MAX_PROFILE_PHOTO_BYTES:
            raise ValueError("Profile photo exceeds 60 KB limit.")
        safe = {k: v for k, v in data.items() if k not in ("_id", "passwordHash")}
        doc = {
            **safe,
            "id": user_sub,
            "role": role,
            "updatedAt": utc_now_iso(),
        }
        self.profiles.replace_one({"id": user_sub}, doc, upsert=True)
        return _clean_doc(doc) or {}

    # -------------------- Weddings & Events --------------------
    def list_weddings_by_organizer(self, org_sub: str) -> list[dict[str, Any]]:
        docs = self.weddings.find({"organizerId": org_sub}).sort("createdAt", DESCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def put_wedding(self, org_sub: str, wedding: dict[str, Any]) -> dict[str, Any]:
        wid = wedding["id"]
        doc = {**wedding, "id": wid, "organizerId": org_sub}
        self.weddings.replace_one({"id": wid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def list_events_by_organizer(self, org_sub: str) -> list[dict[str, Any]]:
        docs = self.events.find({"organizerId": org_sub}).sort("dateISO", ASCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def list_events_for_guest_email(self, email: str) -> list[dict[str, Any]]:
        clean_email = email.strip().lower()
        if not clean_email:
            return []
        event_ids = {
            str(g.get("eventId"))
            for g in self.guests.find({"email": clean_email}, {"eventId": 1})
            if g.get("eventId")
        }
        if not event_ids:
            return []
        docs = self.events.find({"id": {"$in": list(event_ids)}, "status": "active"}).sort("dateISO", ASCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def get_event(self, event_id: str) -> dict[str, Any] | None:
        return _clean_doc(self.events.find_one({"id": event_id}))

    def put_event(self, org_sub: str, event: dict[str, Any]) -> dict[str, Any]:
        eid = event["id"]
        doc = {**event, "id": eid, "organizerId": org_sub, "updatedAt": utc_now_iso()}
        self.events.replace_one({"id": eid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    # -------------------- Schedule --------------------
    def list_schedule(self, event_id: str) -> list[dict[str, Any]]:
        docs = self.schedules.find({"eventId": event_id}).sort([("dateISO", ASCENDING), ("startTime", ASCENDING)])
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def put_schedule_item(self, event_id: str, slot: dict[str, Any]) -> dict[str, Any]:
        sid = slot["id"]
        doc = {**slot, "id": sid, "eventId": event_id}
        self.schedules.replace_one({"eventId": event_id, "id": sid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def delete_schedule_item(self, event_id: str, item_id: str) -> bool:
        res = self.schedules.delete_one({"eventId": event_id, "id": item_id})
        return res.deleted_count > 0

    # -------------------- Households & Individual Guests --------------------
    def list_households(self, event_id: str) -> list[dict[str, Any]]:
        return [_clean_doc(d) for d in self.households.find({"eventId": event_id}) if d]  # type: ignore[misc]

    def put_household(self, event_id: str, hh: dict[str, Any]) -> dict[str, Any]:
        hid = hh["id"]
        doc = {**hh, "id": hid, "eventId": event_id, "updatedAt": utc_now_iso()}
        self.households.replace_one({"eventId": event_id, "id": hid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def list_guests(self, event_id: str) -> list[dict[str, Any]]:
        return [_clean_doc(d) for d in self.guests.find({"eventId": event_id}) if d]  # type: ignore[misc]

    def put_guest(self, event_id: str, guest: dict[str, Any]) -> dict[str, Any]:
        gid = guest["id"]
        email = str(guest.get("email") or "").strip().lower() or None
        doc = {**guest, "id": gid, "eventId": event_id, "email": email, "updatedAt": utc_now_iso()}
        self.guests.replace_one({"eventId": event_id, "id": gid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def delete_guest(self, event_id: str, guest_id: str) -> None:
        self.guests.delete_one({"eventId": event_id, "id": guest_id})

    # -------------------- Invitations, RSVPs & Notifications --------------------
    def list_invitations(self, event_id: str) -> list[dict[str, Any]]:
        return [_clean_doc(d) for d in self.invitations.find({"eventId": event_id}) if d]  # type: ignore[misc]

    def get_invitation_by_token_hash(self, token_hash: str) -> dict[str, Any] | None:
        return _clean_doc(self.invitations.find_one({"tokenHash": token_hash}))

    def put_invitation(self, event_id: str, invitation: dict[str, Any]) -> dict[str, Any]:
        # NEVER persist plaintext raw tokens in MongoDB either.
        safe = {k: v for k, v in invitation.items() if k != "devRawToken"}
        iid = safe["id"]
        doc = {**safe, "id": iid, "eventId": event_id, "updatedAt": utc_now_iso()}
        self.invitations.replace_one({"eventId": event_id, "id": iid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def list_rsvp_submissions(self, event_id: str) -> list[dict[str, Any]]:
        docs = self.rsvps.find({"eventId": event_id}).sort("submittedAt", DESCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def put_rsvp_submission(self, event_id: str, submission: dict[str, Any]) -> dict[str, Any]:
        sid = submission["id"]
        doc = {**submission, "id": sid, "eventId": event_id}
        self.rsvps.replace_one({"eventId": event_id, "id": sid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def list_notifications(self, event_id: str) -> list[dict[str, Any]]:
        docs = self.notifications.find({"eventId": event_id}).sort("createdAt", DESCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def put_notification(self, event_id: str, notif: dict[str, Any]) -> dict[str, Any]:
        nid = notif["id"]
        doc = {**notif, "id": nid, "eventId": event_id}
        self.notifications.replace_one({"eventId": event_id, "id": nid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    # -------------------- Venue, Rules & Seating Plans --------------------
    def get_venue(self, event_id: str) -> dict[str, Any] | None:
        return _clean_doc(self.venues.find_one({"eventId": event_id}))

    def put_venue(self, event_id: str, venue: dict[str, Any]) -> dict[str, Any]:
        doc = {**venue, "eventId": event_id, "updatedAt": utc_now_iso()}
        self.venues.replace_one({"eventId": event_id}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def list_rules(self, event_id: str) -> list[dict[str, Any]]:
        return [_clean_doc(d) for d in self.rules.find({"eventId": event_id}) if d]  # type: ignore[misc]

    def put_rule(self, event_id: str, rule: dict[str, Any]) -> dict[str, Any]:
        rid = rule["id"]
        doc = {**rule, "id": rid, "eventId": event_id}
        self.rules.replace_one({"eventId": event_id, "id": rid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def delete_rule(self, event_id: str, rule_id: str) -> None:
        self.rules.delete_one({"eventId": event_id, "id": rule_id})

    def list_plans(self, event_id: str) -> list[dict[str, Any]]:
        docs = self.plans.find({"eventId": event_id}).sort("version", DESCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]

    def put_plan(self, event_id: str, plan: dict[str, Any]) -> dict[str, Any]:
        pid = plan["id"]
        doc = {**plan, "id": pid, "eventId": event_id, "updatedAt": utc_now_iso()}
        self.plans.replace_one({"eventId": event_id, "id": pid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def publish_plan(self, event_id: str, plan_id: str) -> dict[str, Any] | None:
        plans = self.list_plans(event_id)
        target = next((p for p in plans if p.get("id") == plan_id), None)
        if not target:
            return None
        now = utc_now_iso()
        for p in plans:
            if p["id"] == plan_id:
                p["status"] = "published"
                p["publishedAt"] = now
                self.put_plan(event_id, p)
                target = p
            elif p.get("status") == "published":
                p["status"] = "draft"
                self.put_plan(event_id, p)
        return target

    # -------------------- Strict Guest Seat Lookup --------------------
    def get_published_seat_for_guest(self, event_id: str, email: str) -> dict[str, Any]:
        event = self.get_event(event_id)
        event_name = event.get("title", "") if event else ""
        published = next(
            (p for p in self.list_plans(event_id) if p.get("status") == "published" and p.get("publishedAt")),
            None,
        )
        if not published:
            return {"status": "plan_not_published", "eventId": event_id, "eventName": event_name}

        clean_email = email.strip().lower()
        guest = next(
            (g for g in self.list_guests(event_id) if str(g.get("email") or "").strip().lower() == clean_email),
            None,
        )
        if not guest:
            return {"status": "not_assigned", "eventId": event_id, "eventName": event_name, "reason": "no_matching_guest"}
        if guest.get("rsvpStatus") == "declined":
            return {"status": "not_assigned", "eventId": event_id, "eventName": event_name, "reason": "rsvp_declined"}

        assignment = next(
            (a for a in published.get("assignments", []) if a.get("guestId") == guest["id"]),
            None,
        )
        if not assignment:
            return {
                "status": "not_assigned",
                "eventId": event_id,
                "eventName": event_name,
                "reason": "rsvp_pending" if guest.get("rsvpStatus") == "pending" else "unassigned",
            }

        venue = self.get_venue(event_id) or {}
        table = next((t for t in venue.get("tables", []) if t.get("id") == assignment["tableId"]), None)
        if not table:
            return {"status": "not_assigned", "eventId": event_id, "eventName": event_name, "reason": "unassigned"}

        return {
            "status": "assigned",
            "eventId": event_id,
            "eventName": event_name,
            "guestId": guest["id"],
            "tableId": table["id"],
            "tableLabel": table["label"],
            "zones": table.get("zones", []),
            "publishedAt": published["publishedAt"],
        }

    # -------------------- Audit Trail --------------------
    def put_audit_log(self, event_id: str, entry: dict[str, Any]) -> dict[str, Any]:
        eid = entry["id"]
        doc = {**entry, "id": eid, "eventId": event_id, "createdAt": entry.get("createdAt") or utc_now_iso()}
        self.audit_logs.replace_one({"eventId": event_id, "id": eid}, doc, upsert=True)
        return _clean_doc(doc) or {}

    def list_audit_logs(self, event_id: str) -> list[dict[str, Any]]:
        docs = self.audit_logs.find({"eventId": event_id}).sort("createdAt", DESCENDING)
        return [_clean_doc(d) for d in docs if d]  # type: ignore[misc]
