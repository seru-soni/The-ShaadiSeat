"""
AWS SAM Lambda handler for ShaadiSeat seating-constraint validation.

Supports two input modes (via direct Lambda invoke or API Gateway HTTP API v2 POST /validate-seating):
  1. DynamoDB mode: {"event_id": "<id>", "plan_id": "<optional>", "assignments": [<optional override>]}
     Loads event, confirmed guests, venue tables, rules, and plan from DynamoDB Local via DynamoRepository.
  2. Inline mode: {"event_id": "<id>", "guests": [...], "tables": [...], "rules": [...], "assignments": [...]}
     Validates directly without requiring DynamoDB.

Reuses shaadi_optimizer.validator.validate_assignments and shaadi_optimizer.models directly.
"""
from __future__ import annotations

import base64
import json
from typing import Any

from pydantic import ValidationError

from shaadi_optimizer.config import load_settings
from shaadi_optimizer.db import DynamoRepository
from shaadi_optimizer.models import (
    OptimizerGuest,
    OptimizerRule,
    OptimizerTable,
    SeatingAssignment,
    ValidateRequest,
)
from shaadi_optimizer.validator import validate_assignments


def _json_response(status_code: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body),
    }


def _parse_event_body(event: dict[str, Any]) -> dict[str, Any]:
    if "body" not in event or event["body"] is None:
        return event
    raw = event["body"]
    if event.get("isBase64Encoded") and isinstance(raw, str):
        raw = base64.b64decode(raw).decode("utf-8")
    if isinstance(raw, str):
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object.")
        return parsed
    if isinstance(raw, dict):
        return raw
    raise ValueError("Unsupported request body format.")


def _resolve_caregiver_id(
    caregiver_name: str,
    source_guest: dict[str, Any],
    confirmed: list[dict[str, Any]],
) -> str | None:
    target = caregiver_name.strip().lower()
    if not target:
        return None
    same_hh = next(
        (
            g["id"]
            for g in confirmed
            if g["id"] != source_guest["id"]
            and g.get("householdId") == source_guest.get("householdId")
            and str(g.get("fullName") or "").strip().lower() == target
        ),
        None,
    )
    if same_hh:
        return same_hh
    matches = [
        g["id"]
        for g in confirmed
        if g["id"] != source_guest["id"]
        and str(g.get("fullName") or "").strip().lower() == target
    ]
    return matches[0] if len(matches) == 1 else None


def _build_request_from_dynamodb(
    repo: DynamoRepository,
    event_id: str,
    plan_id: str | None = None,
    override_assignments: list[dict[str, Any]] | None = None,
) -> tuple[ValidateRequest, dict[str, Any]]:
    event_doc = repo.get_event(event_id)
    if not event_doc:
        raise LookupError(f"Event '{event_id}' not found in DynamoDB.")

    venue = repo.get_venue(event_id)
    if not venue or not venue.get("tables"):
        raise LookupError(f"Venue tables for event '{event_id}' not found in DynamoDB.")

    all_guests = repo.list_guests(event_id)
    confirmed = [g for g in all_guests if g.get("rsvpStatus") == "confirmed"]
    confirmed_ids = {g["id"] for g in confirmed}

    opt_guests: list[OptimizerGuest] = []
    for g in confirmed:
        prefs = g.get("preferences") or {}
        acc = g.get("accessibility") or {}
        requires_cg = bool(acc.get("requiresCaregiver"))
        cg_id = (
            _resolve_caregiver_id(str(acc.get("caregiverName") or ""), g, confirmed)
            if requires_cg
            else None
        )
        is_elder = (
            g.get("relationship") == "Grandparent"
            or bool(acc.get("limitedMobility"))
            or bool(acc.get("wheelchairAccessible"))
        )
        opt_guests.append(
            OptimizerGuest(
                id=g["id"],
                full_name=g.get("fullName", g["id"]),
                household_id=g.get("householdId", ""),
                category=g.get("category", "Family"),
                relationship=g.get("relationship", "Relative"),
                wheelchair_accessible=bool(acc.get("wheelchairAccessible")),
                limited_mobility=bool(acc.get("limitedMobility")),
                requires_caregiver=requires_cg,
                caregiver_guest_id=cg_id,
                sit_with_family=bool(prefs.get("sitWithFamily", True)),
                prefer_warm_sheltered=bool(prefs.get("preferWarmSheltered")),
                prefer_near_stage=bool(prefs.get("preferNearStage")),
                prefer_quieter_area=bool(prefs.get("preferQuieterArea")),
                is_elder_priority=is_elder,
                is_vip=g.get("category") == "VIP",
            )
        )

    opt_tables = [
        OptimizerTable(
            id=t["id"],
            label=t.get("label", t["id"]),
            shape=t.get("shape", "round"),
            capacity=int(t["capacity"]),
            accessible_seats=int(t.get("accessibleSeats", 0)),
            zones=list(t.get("zones") or []),
            is_vip_reserved=bool(t.get("isVipReserved", False)),
            is_active=bool(t.get("isActive", True)),
        )
        for t in venue["tables"]
    ]

    raw_rules = repo.list_rules(event_id)
    opt_rules = [
        OptimizerRule(
            id=r["id"],
            type=r["type"],
            guest_ids=[gid for gid in (r.get("guestIds") or []) if gid in confirmed_ids],
            is_hard=bool(r.get("isHard", True)),
            reason=r.get("reason"),
        )
        for r in raw_rules
        if any(gid in confirmed_ids for gid in (r.get("guestIds") or []))
    ]

    plan_meta: dict[str, Any] = {}
    if override_assignments is not None:
        opt_assignments = [
            SeatingAssignment(
                guest_id=a.get("guest_id") or a.get("guestId"),
                table_id=a.get("table_id") or a.get("tableId"),
                reasons=list(a.get("reasons") or []),
            )
            for a in override_assignments
        ]
        plan_meta = {"plan_id": plan_id, "assignments_source": "override"}
    else:
        plans = repo.list_plans(event_id)
        if not plans:
            raise LookupError(f"No seating plans found for event '{event_id}' in DynamoDB.")
        target = (
            next((p for p in plans if p.get("id") == plan_id), None)
            if plan_id
            else plans[0]
        )
        if not target:
            raise LookupError(f"Seating plan '{plan_id}' not found for event '{event_id}'.")
        opt_assignments = [
            SeatingAssignment(
                guest_id=a["guestId"],
                table_id=a["tableId"],
                reasons=list(a.get("reasons") or []),
            )
            for a in (target.get("assignments") or [])
        ]
        plan_meta = {
            "plan_id": target.get("id"),
            "plan_version": target.get("version"),
            "plan_status": target.get("status"),
            "assignments_source": "dynamodb",
        }

    req = ValidateRequest(
        event_id=event_id,
        guests=opt_guests,
        tables=opt_tables,
        rules=opt_rules,
        assignments=opt_assignments,
    )
    return req, plan_meta


def lambda_handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    try:
        payload = _parse_event_body(event)
    except (ValueError, json.JSONDecodeError) as exc:
        return _json_response(400, {"error": f"Invalid JSON payload: {exc}"})

    # Mode 1: Inline validation payload (no DynamoDB required)
    if "guests" in payload and "tables" in payload:
        try:
            req = ValidateRequest.model_validate(payload)
        except ValidationError as exc:
            return _json_response(400, {"error": "Validation request schema error.", "details": exc.errors()})
        result = validate_assignments(req)
        return _json_response(
            200,
            {
                "source": "inline",
                "event_id": result.event_id,
                "valid": result.valid,
                "violation_count": len(result.violations),
                "violations": [v.model_dump() for v in result.violations],
            },
        )

    # Mode 2: DynamoDB Local validation (loads event, guests, venue, rules, and plan from shaadiseat-app)
    event_id = str(payload.get("event_id") or "").strip()
    if not event_id:
        return _json_response(
            400,
            {
                "error": (
                    "Provide either {'event_id': '...'} (DynamoDB lookup) or "
                    "{'event_id', 'guests', 'tables', 'assignments'} (inline validation)."
                )
            },
        )

    plan_id = str(payload["plan_id"]).strip() if payload.get("plan_id") else None
    override = payload.get("assignments") if isinstance(payload.get("assignments"), list) else None

    try:
        repo = DynamoRepository.from_settings(load_settings())
        req, meta = _build_request_from_dynamodb(repo, event_id, plan_id=plan_id, override_assignments=override)
    except LookupError as exc:
        return _json_response(404, {"error": str(exc)})
    except ValidationError as exc:
        return _json_response(400, {"error": "Invalid override assignment schema.", "details": exc.errors()})

    result = validate_assignments(req)
    return _json_response(
        200,
        {
            "source": "dynamodb",
            "event_id": result.event_id,
            **meta,
            "confirmed_guests": len(req.guests),
            "active_tables": sum(1 for t in req.tables if t.is_active),
            "hard_rules_checked": sum(1 for r in req.rules if r.is_hard),
            "valid": result.valid,
            "violation_count": len(result.violations),
            "violations": [v.model_dump() for v in result.violations],
        },
    )
