from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key

from .config import Settings

MAX_PROFILE_PHOTO_BYTES = 60_000  # Keep well under DynamoDB's 400 KB item limit.


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def generate_token() -> str:
    return f"shd_{secrets.token_urlsafe(24)}"


def _to_dynamo(value: Any) -> Any:
    """Convert Python floats recursively to Decimal for boto3 DynamoDB compatibility."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: _to_dynamo(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_to_dynamo(v) for v in value]
    return value


def _from_dynamo(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {k: _from_dynamo(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_from_dynamo(v) for v in value]
    return value


def _strip_keys(item: dict[str, Any]) -> dict[str, Any]:
    clean = _from_dynamo(item)
    for k in ("PK", "SK", "GSI1PK", "GSI1SK", "GSI2PK", "GSI2SK", "GSI3PK", "GSI3SK", "entityType"):
        clean.pop(k, None)
    return clean


class DynamoRepository:
    """
    Single-table DynamoDB repository for ShaadiSeat (`shaadiseat-app`).
    GSIs:
      - GSI1-ByOrganizer: PK=ORG#<sub >, SK=EVT#<dateISO>#<eventId>
      - GSI2-ByGuestEmail: PK=EMAIL#<email>, SK=EVT#<eventId>#GST#<guestId>
      - GSI3-ByTokenHash: PK=TOK#<sha256>, SK=INV
    """

    def __init__(self, table: Any) -> None:
        self.table = table

    @classmethod
    def from_settings(cls, settings: Settings) -> DynamoRepository:
        kwargs: dict[str, Any] = {"region_name": settings.aws_region}
        if settings.dynamodb_endpoint_url:
            kwargs["endpoint_url"] = settings.dynamodb_endpoint_url
        resource = boto3.resource("dynamodb", **kwargs)
        return cls(resource.Table(settings.dynamodb_table_name))

    # -------------------- Profiles --------------------
    def get_profile(self, user_sub: str) -> dict[str, Any] | None:
        res = self.table.get_item(Key={"PK": f"USER#{user_sub}", "SK": "PROFILE"})
        item = res.get("Item")
        return _strip_keys(item) if item else None

    def upsert_profile(self, user_sub: str, role: str, data: dict[str, Any]) -> dict[str, Any]:
        photo = data.get("photoDataUrl")
        if isinstance(photo, str) and len(photo) > MAX_PROFILE_PHOTO_BYTES:
            raise ValueError("Profile photo exceeds 60 KB limit for DynamoDB storage.")
        now = utc_now_iso()
        item = {
            **data,
            "id": user_sub,
            "role": role,  # Always server-authoritative
            "updatedAt": now,
            "PK": f"USER#{user_sub}",
            "SK": "PROFILE",
            "entityType": "PROFILE",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    # -------------------- Weddings & Events --------------------
    def list_weddings_by_organizer(self, org_sub: str) -> list[dict[str, Any]]:
        res = self.table.query(
            KeyConditionExpression=Key("PK").eq(f"ORG#{org_sub}") & Key("SK").begins_with("WED#")
        )
        return [_strip_keys(i) for i in res.get("Items", [])]

    def put_wedding(self, org_sub: str, wedding: dict[str, Any]) -> dict[str, Any]:
        wid = wedding["id"]
        item = {
            **wedding,
            "organizerId": org_sub,
            "PK": f"ORG#{org_sub}",
            "SK": f"WED#{wid}",
            "entityType": "WEDDING",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def get_event(self, event_id: str) -> dict[str, Any] | None:
        res = self.table.get_item(Key={"PK": f"EVT#{event_id}", "SK": "META"})
        item = res.get("Item")
        return _strip_keys(item) if item else None

    def list_events_by_organizer(self, org_sub: str) -> list[dict[str, Any]]:
        res = self.table.query(
            IndexName="GSI1-ByOrganizer",
            KeyConditionExpression=Key("GSI1PK").eq(f"ORG#{org_sub}") & Key("GSI1SK").begins_with("EVT#"),
        )
        return [_strip_keys(i) for i in res.get("Items", [])]

    def list_events_for_guest_email(self, email: str) -> list[dict[str, Any]]:
        clean = email.strip().lower()
        if not clean:
            return []
        res = self.table.query(
            IndexName="GSI2-ByGuestEmail",
            KeyConditionExpression=Key("GSI2PK").eq(f"EMAIL#{clean}") & Key("GSI2SK").begins_with("EVT#"),
        )
        event_ids = sorted({str(i["eventId"]) for i in res.get("Items", []) if "eventId" in i})
        events: list[dict[str, Any]] = []
        for eid in event_ids:
            evt = self.get_event(eid)
            if evt and evt.get("status") == "active":
                events.append(evt)
        return events

    def put_event(self, org_sub: str, event: dict[str, Any]) -> dict[str, Any]:
        eid = event["id"]
        date_iso = event.get("dateISO", "9999-12-31")
        item = {
            **event,
            "organizerId": org_sub,
            "updatedAt": utc_now_iso(),
            "PK": f"EVT#{eid}",
            "SK": "META",
            "GSI1PK": f"ORG#{org_sub}",
            "GSI1SK": f"EVT#{date_iso}#{eid}",
            "entityType": "EVENT",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    # -------------------- Schedule --------------------
    def list_schedule(self, event_id: str) -> list[dict[str, Any]]:
        res = self.table.query(
            KeyConditionExpression=Key("PK").eq(f"EVT#{event_id}") & Key("SK").begins_with("SCH#")
        )
        return [_strip_keys(i) for i in res.get("Items", [])]

    def put_schedule_item(self, event_id: str, slot: dict[str, Any]) -> dict[str, Any]:
        sid = slot["id"]
        date_iso = slot.get("dateISO", "9999-12-31")
        start_time = slot.get("startTime", "00:00")
        item = {
            **slot,
            "PK": f"EVT#{event_id}",
            "SK": f"SCH#{date_iso}#{start_time}#{sid}",
            "entityType": "SCHEDULE",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def delete_schedule_item(self, event_id: str, item_id: str) -> bool:
        for slot in self._raw_query(event_id, "SCH#"):
            if slot.get("id") == item_id:
                self.table.delete_item(Key={"PK": slot["PK"], "SK": slot["SK"]})
                return True
        return False

    # -------------------- Households & Individual Guests --------------------
    def _raw_query(self, event_id: str, sk_prefix: str) -> list[dict[str, Any]]:
        res = self.table.query(
            KeyConditionExpression=Key("PK").eq(f"EVT#{event_id}") & Key("SK").begins_with(sk_prefix)
        )
        return list(res.get("Items", []))

    def list_households(self, event_id: str) -> list[dict[str, Any]]:
        return [_strip_keys(i) for i in self._raw_query(event_id, "HH#")]

    def put_household(self, event_id: str, hh: dict[str, Any]) -> dict[str, Any]:
        item = {
            **hh,
            "eventId": event_id,
            "updatedAt": utc_now_iso(),
            "PK": f"EVT#{event_id}",
            "SK": f"HH#{hh['id']}",
            "entityType": "HOUSEHOLD",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def list_guests(self, event_id: str) -> list[dict[str, Any]]:
        return [_strip_keys(i) for i in self._raw_query(event_id, "GST#")]

    def put_guest(self, event_id: str, guest: dict[str, Any]) -> dict[str, Any]:
        email = str(guest.get("email") or "").strip().lower()
        item: dict[str, Any] = {
            **guest,
            "eventId": event_id,
            "email": email or None,
            "updatedAt": utc_now_iso(),
            "PK": f"EVT#{event_id}",
            "SK": f"GST#{guest['id']}",
            "entityType": "GUEST",
        }
        if email:
            item["GSI2PK"] = f"EMAIL#{email}"
            item["GSI2SK"] = f"EVT#{event_id}#GST#{guest['id']}"
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def delete_guest(self, event_id: str, guest_id: str) -> None:
        self.table.delete_item(Key={"PK": f"EVT#{event_id}", "SK": f"GST#{guest_id}"})

    # -------------------- Invitations, RSVPs & Notifications --------------------
    def list_invitations(self, event_id: str) -> list[dict[str, Any]]:
        return [_strip_keys(i) for i in self._raw_query(event_id, "INV#")]

    def get_invitation_by_token_hash(self, token_hash: str) -> dict[str, Any] | None:
        res = self.table.query(
            IndexName="GSI3-ByTokenHash",
            KeyConditionExpression=Key("GSI3PK").eq(f"TOK#{token_hash}") & Key("GSI3SK").eq("INV"),
        )
        items = res.get("Items", [])
        return _strip_keys(items[0]) if items else None

    def put_invitation(self, event_id: str, invitation: dict[str, Any]) -> dict[str, Any]:
        # NEVER persist plaintext raw tokens in DynamoDB.
        safe = {k: v for k, v in invitation.items() if k != "devRawToken"}
        item = {
            **safe,
            "eventId": event_id,
            "updatedAt": utc_now_iso(),
            "PK": f"EVT#{event_id}",
            "SK": f"INV#{safe['id']}",
            "GSI3PK": f"TOK#{safe['tokenHash']}",
            "GSI3SK": "INV",
            "entityType": "INVITATION",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def list_rsvp_submissions(self, event_id: str) -> list[dict[str, Any]]:
        return [_strip_keys(i) for i in self._raw_query(event_id, "RSVP#")]

    def put_rsvp_submission(self, event_id: str, sub: dict[str, Any]) -> dict[str, Any]:
        now = utc_now_iso()
        item = {
            **sub,
            "eventId": event_id,
            "updatedAt": now,
            "PK": f"EVT#{event_id}",
            "SK": f"RSVP#{sub['householdId']}",
            "entityType": "RSVP_SUBMISSION",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def list_notifications(self, event_id: str) -> list[dict[str, Any]]:
        items = [_strip_keys(i) for i in self._raw_query(event_id, "NTF#")]
        return sorted(items, key=lambda x: str(x.get("createdAt", "")), reverse=True)

    def put_notification(self, event_id: str, notif: dict[str, Any]) -> dict[str, Any]:
        ts = notif.get("createdAt") or utc_now_iso()
        item = {
            **notif,
            "eventId": event_id,
            "createdAt": ts,
            "PK": f"EVT#{event_id}",
            "SK": f"NTF#{ts}#{notif['id']}",
            "entityType": "NOTIFICATION",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    # -------------------- Venue, Rules & Seating Plans --------------------
    def get_venue(self, event_id: str) -> dict[str, Any] | None:
        res = self.table.get_item(Key={"PK": f"EVT#{event_id}", "SK": "VENUE"})
        item = res.get("Item")
        return _strip_keys(item) if item else None

    def put_venue(self, event_id: str, venue: dict[str, Any]) -> dict[str, Any]:
        item = {
            **venue,
            "eventId": event_id,
            "updatedAt": utc_now_iso(),
            "PK": f"EVT#{event_id}",
            "SK": "VENUE",
            "entityType": "VENUE",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def list_rules(self, event_id: str) -> list[dict[str, Any]]:
        return [_strip_keys(i) for i in self._raw_query(event_id, "RULE#")]

    def put_rule(self, event_id: str, rule: dict[str, Any]) -> dict[str, Any]:
        item = {
            **rule,
            "eventId": event_id,
            "PK": f"EVT#{event_id}",
            "SK": f"RULE#{rule['id']}",
            "entityType": "RULE",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def delete_rule(self, event_id: str, rule_id: str) -> None:
        self.table.delete_item(Key={"PK": f"EVT#{event_id}", "SK": f"RULE#{rule_id}"})

    def list_plans(self, event_id: str) -> list[dict[str, Any]]:
        items = [_strip_keys(i) for i in self._raw_query(event_id, "PLAN#")]
        return sorted(items, key=lambda x: int(x.get("version", 0)), reverse=True)

    def put_plan(self, event_id: str, plan: dict[str, Any]) -> dict[str, Any]:
        ver = int(plan.get("version", 1))
        item = {
            **plan,
            "eventId": event_id,
            "updatedAt": utc_now_iso(),
            "PK": f"EVT#{event_id}",
            "SK": f"PLAN#{ver:04d}",
            "entityType": "SEATING_PLAN",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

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

    # -------------------- Self-Hosted JWT Auth Accounts --------------------
    def get_auth_user_by_email(self, email: str) -> dict[str, Any] | None:
        clean_email = email.strip().lower()
        if not clean_email:
            return None
        res = self.table.get_item(Key={"PK": f"AUTH#{clean_email}", "SK": "META"})
        item = res.get("Item")
        return _strip_keys(item) if item else None

    def create_auth_user(self, record: dict[str, Any]) -> dict[str, Any]:
        clean_email = str(record["email"]).strip().lower()
        item = {
            **record,
            "email": clean_email,
            "createdAt": record.get("createdAt") or utc_now_iso(),
            "updatedAt": utc_now_iso(),
            "PK": f"AUTH#{clean_email}",
            "SK": "META",
            "GSI2PK": f"EMAIL#{clean_email}",
            "GSI2SK": "AUTH",
            "entityType": "AUTH_USER",
        }
        self.table.put_item(Item=_to_dynamo(item))
        clean = _strip_keys(item)
        clean.pop("passwordHash", None)
        return clean

    # -------------------- Audit Trail --------------------
    def put_audit_log(self, event_id: str, entry: dict[str, Any]) -> dict[str, Any]:
        ts = entry.get("createdAt") or utc_now_iso()
        eid = entry["id"]
        item = {
            **entry,
            "eventId": event_id,
            "createdAt": ts,
            "PK": f"EVT#{event_id}",
            "SK": f"AUDIT#{ts}#{eid}",
            "entityType": "AUDIT",
        }
        self.table.put_item(Item=_to_dynamo(item))
        return _strip_keys(item)

    def list_audit_logs(self, event_id: str) -> list[dict[str, Any]]:
        items = [_strip_keys(i) for i in self._raw_query(event_id, "AUDIT#")]
        return sorted(items, key=lambda x: str(x.get("createdAt") or ""), reverse=True)


def ensure_local_table(settings: Settings) -> None:
    """Utility to create `shaadiseat-app` + 3 GSIs on DynamoDB Local."""
    kwargs: dict[str, Any] = {"region_name": settings.aws_region}
    if settings.dynamodb_endpoint_url:
        kwargs["endpoint_url"] = settings.dynamodb_endpoint_url
    client = boto3.client("dynamodb", **kwargs)
    existing = client.list_tables().get("TableNames", [])
    if settings.dynamodb_table_name in existing:
        return
    client.create_table(
        TableName=settings.dynamodb_table_name,
        AttributeDefinitions=[
            {"AttributeName": "PK", "AttributeType": "S"},
            {"AttributeName": "SK", "AttributeType": "S"},
            {"AttributeName": "GSI1PK", "AttributeType": "S"},
            {"AttributeName": "GSI1SK", "AttributeType": "S"},
            {"AttributeName": "GSI2PK", "AttributeType": "S"},
            {"AttributeName": "GSI2SK", "AttributeType": "S"},
            {"AttributeName": "GSI3PK", "AttributeType": "S"},
            {"AttributeName": "GSI3SK", "AttributeType": "S"},
        ],
        KeySchema=[
            {"AttributeName": "PK", "KeyType": "HASH"},
            {"AttributeName": "SK", "KeyType": "RANGE"},
        ],
        GlobalSecondaryIndexes=[
            {
                "IndexName": "GSI1-ByOrganizer",
                "KeySchema": [
                    {"AttributeName": "GSI1PK", "KeyType": "HASH"},
                    {"AttributeName": "GSI1SK", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            },
            {
                "IndexName": "GSI2-ByGuestEmail",
                "KeySchema": [
                    {"AttributeName": "GSI2PK", "KeyType": "HASH"},
                    {"AttributeName": "GSI2SK", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            },
            {
                "IndexName": "GSI3-ByTokenHash",
                "KeySchema": [
                    {"AttributeName": "GSI3PK", "KeyType": "HASH"},
                    {"AttributeName": "GSI3SK", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            },
        ],
        BillingMode="PAY_PER_REQUEST",
    )
