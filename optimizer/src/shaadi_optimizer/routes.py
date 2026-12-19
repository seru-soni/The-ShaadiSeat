from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, status

from .auth import AuthUser, get_current_user, require_organizer
from .config import Settings, load_settings
from .db import DynamoRepository, generate_token, hash_token, utc_now_iso
from .models import SolveRequest, ValidateRequest
from .solver import solve_seating
from .validator import validate_assignments

router = APIRouter()

_repo_override: DynamoRepository | None = None


def set_repo_override(repo: DynamoRepository | None) -> None:
    """Test hook allowing pytest to inject an in-memory DynamoDB double."""
    global _repo_override
    _repo_override = repo


def get_repo() -> DynamoRepository:
    if _repo_override is not None:
        return _repo_override
    return DynamoRepository.from_settings(load_settings())


def _gen_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def _serialize_conflict(conflict: Any) -> dict[str, Any]:
    data = conflict.model_dump()
    out: dict[str, Any] = {
        "code": data["code"],
        "severity": data["severity"],
        "message": data["message"],
        "guestIds": data.get("guest_ids", []),
    }
    if data.get("table_ids") is not None:
        out["tableIds"] = data["table_ids"]
    if data.get("suggestion") is not None:
        out["suggestion"] = data["suggestion"]
    return out


def _require_event_owner(repo: DynamoRepository, event_id: str, user: AuthUser) -> dict[str, Any]:
    evt = repo.get_event(event_id)
    if not evt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    if user.role != "organizer" or evt.get("organizerId") != user.sub:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized for this event.")
    return evt


def _is_past_deadline(event: dict[str, Any]) -> bool:
    deadline_iso = str(event.get("rsvpDeadlineISO") or "")
    if not deadline_iso:
        return False
    try:
        dt = datetime.fromisoformat(f"{deadline_iso}T23:59:59+00:00")
        return datetime.now(timezone.utc) > dt
    except ValueError:
        return False


# -------------------- Profiles --------------------
@router.get("/profile")
def get_my_profile(
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    profile = repo.get_profile(user.sub)
    if not profile:
        return {
            "id": user.sub,
            "email": user.email,
            "role": user.role,
            "fullName": user.email.split("@")[0],
            "username": user.email.split("@")[0],
            "initials": (user.email[:2] or "US").upper(),
            "settings": {"emailNotifications": True, "scheduleAlerts": True, "language": "en-IN"},
        }
    return profile


@router.put("/profile")
def update_my_profile(
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    try:
        return repo.upsert_profile(user.sub, user.role, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


# -------------------- Weddings & Events --------------------
@router.get("/weddings")
def list_weddings(
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    if user.role == "organizer":
        return repo.list_weddings_by_organizer(user.sub)
    return []


@router.get("/events")
def list_events(
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    if user.role == "organizer":
        events = repo.list_events_by_organizer(user.sub)
    else:
        events = repo.list_events_for_guest_email(user.email)
    for evt in events:
        evt["schedule"] = repo.list_schedule(evt["id"])
    return events


@router.post("/events", status_code=status.HTTP_201_CREATED)
def create_event(
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    now = utc_now_iso()
    wedding_id = str(payload.get("weddingId") or "").strip() or _gen_id("wed")
    if not payload.get("weddingId"):
        repo.put_wedding(
            user.sub,
            {
                "id": wedding_id,
                "name": f"{payload.get('couplePrimary', '')} & {payload.get('coupleSecondary', '')} Wedding".strip(),
                "couplePrimary": payload.get("couplePrimary", ""),
                "coupleSecondary": payload.get("coupleSecondary", ""),
                "createdAt": now,
            },
        )
    event_id = str(payload.get("id") or _gen_id("evt"))
    record = {
        **payload,
        "id": event_id,
        "weddingId": wedding_id,
        "organizerId": user.sub,
        "status": "active",
        "createdAt": now,
        "updatedAt": now,
    }
    saved = repo.put_event(user.sub, record)
    saved["schedule"] = []
    return saved


@router.put("/events/{event_id}")
def update_event(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    existing = _require_event_owner(repo, event_id, user)
    merged = {**existing, **payload, "id": event_id, "organizerId": user.sub}
    return repo.put_event(user.sub, merged)


@router.post("/events/{event_id}/archive")
def archive_event(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    existing = _require_event_owner(repo, event_id, user)
    return repo.put_event(user.sub, {**existing, "status": "archived", "archivedAt": utc_now_iso()})


@router.post("/events/{event_id}/restore")
def restore_event(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    existing = _require_event_owner(repo, event_id, user)
    existing.pop("archivedAt", None)
    return repo.put_event(user.sub, {**existing, "status": "active"})


# -------------------- Schedule --------------------
@router.put("/events/{event_id}/schedule/{item_id}")
def upsert_schedule(
    event_id: str,
    item_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    return repo.put_schedule_item(event_id, {**payload, "id": item_id})


@router.delete("/events/{event_id}/schedule/{item_id}")
def remove_schedule(
    event_id: str,
    item_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, bool]:
    _require_event_owner(repo, event_id, user)
    return {"deleted": repo.delete_schedule_item(event_id, item_id)}


# -------------------- Households & Individual Guests --------------------
@router.get("/events/{event_id}/households")
def list_households(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_households(event_id)


@router.post("/events/{event_id}/households", status_code=status.HTTP_201_CREATED)
def create_household(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    hh = {**payload, "id": str(payload.get("id") or _gen_id("hh")), "organizerId": user.sub, "createdAt": utc_now_iso()}
    return repo.put_household(event_id, hh)


@router.get("/events/{event_id}/guests")
def list_guests(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_guests(event_id)


@router.post("/events/{event_id}/guests", status_code=status.HTTP_201_CREATED)
def create_guest(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    guest = {**payload, "id": str(payload.get("id") or _gen_id("gst")), "organizerId": user.sub, "createdAt": utc_now_iso()}
    return repo.put_guest(event_id, guest)


@router.put("/events/{event_id}/guests/{guest_id}")
def update_guest(
    event_id: str,
    guest_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    return repo.put_guest(event_id, {**payload, "id": guest_id, "organizerId": user.sub})


@router.delete("/events/{event_id}/guests/{guest_id}")
def remove_guest(
    event_id: str,
    guest_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, bool]:
    _require_event_owner(repo, event_id, user)
    repo.delete_guest(event_id, guest_id)
    return {"deleted": True}


# -------------------- Invitations & Notifications --------------------
@router.get("/events/{event_id}/invitations")
def list_invitations(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_invitations(event_id)


@router.post("/events/{event_id}/invitations", status_code=status.HTTP_201_CREATED)
def generate_invitation(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    evt = _require_event_owner(repo, event_id, user)
    household_id = str(payload.get("householdId") or "").strip()
    members = [g for g in repo.list_guests(event_id) if g.get("householdId") == household_id]
    if not members:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Household has no invited guests.")

    now = utc_now_iso()
    for inv in repo.list_invitations(event_id):
        if inv.get("householdId") == household_id and inv.get("status") != "revoked":
            repo.put_invitation(event_id, {**inv, "status": "revoked", "revokedAt": now})

    raw_token = generate_token()
    deadline = str(evt.get("rsvpDeadlineISO") or "")
    expires_at = f"{deadline}T23:59:59+00:00" if deadline else now
    saved = repo.put_invitation(
        event_id,
        {
            "id": _gen_id("inv"),
            "organizerId": user.sub,
            "householdId": household_id,
            "tokenHash": hash_token(raw_token),  # Raw token is NOT stored in DynamoDB!
            "status": "sent",
            "maxAllowedGuests": len(members),
            "expiresAt": expires_at,
            "sentAt": now,
            "createdAt": now,
        },
    )
    repo.put_notification(
        event_id,
        {
            "id": _gen_id("ntf"),
            "organizerId": user.sub,
            "householdId": household_id,
            "type": "invitation_generated",
            "title": "Invitation link generated",
            "message": f"Created unique invitation link for {len(members)} invited member(s).",
            "deliveryChannel": "simulated_dev",
            "createdAt": now,
        },
    )
    # Return rawToken ONCE so organizer can copy/share it immediately.
    return {"invitation": saved, "rawToken": raw_token}


@router.post("/events/{event_id}/invitations/{invitation_id}/revoke")
def revoke_invitation(
    event_id: str,
    invitation_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    inv = next((i for i in repo.list_invitations(event_id) if i.get("id") == invitation_id), None)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    return repo.put_invitation(event_id, {**inv, "status": "revoked", "revokedAt": utc_now_iso()})


@router.get("/events/{event_id}/notifications")
def list_notifications(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_notifications(event_id)


@router.get("/events/{event_id}/rsvps")
def list_rsvp_submissions(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_rsvp_submissions(event_id)


@router.post("/events/{event_id}/reminders", status_code=status.HTTP_201_CREATED)
def log_reminder(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    evt = _require_event_owner(repo, event_id, user)
    household_id = str(payload.get("householdId") or "").strip()
    notif_type = str(payload.get("type") or "invitation_reminder")
    hh = next((h for h in repo.list_households(event_id) if h.get("id") == household_id), None)
    if not hh:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Household not found.")
    now = utc_now_iso()
    return repo.put_notification(
        event_id,
        {
            "id": _gen_id("ntf"),
            "organizerId": user.sub,
            "householdId": household_id,
            "type": notif_type,
            "title": (
                f"Deadline approaching — {hh['name']}"
                if notif_type == "deadline_approaching"
                else f"Reminder logged — {hh['name']}"
            ),
            "message": f"RSVP reminder logged for {hh['name']} (deadline {evt.get('rsvpDeadline', '')}).",
            "deliveryChannel": "simulated_dev",
            "createdAt": now,
        },
    )


@router.get("/events/{event_id}/my-household")
def get_my_household(
    event_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any] | None:
    """Strictly returns ONLY the authenticated guest's own household & members."""
    clean_email = user.email.strip().lower()
    if not clean_email:
        return None
    guests = repo.list_guests(event_id)
    mine = next((g for g in guests if str(g.get("email") or "").strip().lower() == clean_email), None)
    if not mine:
        return None
    hh = next((h for h in repo.list_households(event_id) if h.get("id") == mine["householdId"]), None)
    if not hh:
        return None
    members = [g for g in guests if g.get("householdId") == hh["id"]]
    active_invs = sorted(
        (i for i in repo.list_invitations(event_id) if i.get("householdId") == hh["id"] and i.get("status") != "revoked"),
        key=lambda i: str(i.get("createdAt") or ""),
        reverse=True,
    )
    inv = active_invs[0] if active_invs else None
    return {"household": hh, "members": members, "invitation": inv}


@router.post("/events/{event_id}/my-rsvp")
def submit_my_rsvp(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Authenticated guest RSVP submission strictly scoped to their own household."""
    event = repo.get_event(event_id)
    if not event or event.get("status") != "active":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event unavailable.")
    if _is_past_deadline(event):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="RSVP deadline has passed.")

    hh_bundle = get_my_household(event_id, user, repo)
    if not hh_bundle:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No household linked to this account.")

    household = hh_bundle["household"]
    members = hh_bundle["members"]
    allowed_ids = {m["id"] for m in members}
    responses = payload.get("memberResponses") or []
    if not responses or len(responses) > int(household["maxAllowedGuests"]):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid household response count.")
    for r in responses:
        if r.get("guestId") not in allowed_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify guests outside household.")

    member_map = {m["id"]: m for m in members}
    now = utc_now_iso()
    for r in responses:
        existing = member_map[r["guestId"]]
        repo.put_guest(
            event_id,
            {
                **existing,
                "fullName": str(r.get("fullName") or existing["fullName"]).strip(),
                "rsvpStatus": r["rsvpStatus"],
                "invitationStatus": "accepted",
                "preferences": r.get("preferences", existing.get("preferences", {})),
                "accessibility": r.get("accessibility", existing.get("accessibility", {})),
                "rsvpUpdatedAt": now,
            },
        )
    if hh_bundle.get("invitation"):
        repo.put_invitation(event_id, {**hh_bundle["invitation"], "status": "accepted", "acceptedAt": now})
    sub = repo.put_rsvp_submission(
        event_id,
        {
            "id": _gen_id("rsvp"),
            "householdId": household["id"],
            "submittedByName": str(payload.get("submittedByName") or user.email),
            "memberResponses": responses,
            "submittedAt": now,
        },
    )
    return {"ok": True, "submission": sub}


# -------------------- Public Tokenized Invitation & RSVP (Household-Isolated) --------------------
@router.get("/public/invitations/{raw_token}")
def validate_public_invitation(
    raw_token: str,
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    inv = repo.get_invitation_by_token_hash(hash_token(raw_token))
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation link not found.")
    if inv.get("status") == "revoked":
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This invitation has been revoked.")
    expires_at = str(inv.get("expiresAt") or "")
    if expires_at and inv.get("status") != "accepted":
        try:
            if datetime.now(timezone.utc) > datetime.fromisoformat(expires_at.replace("Z", "+00:00")):
                raise HTTPException(status_code=status.HTTP_410_GONE, detail="This invitation has expired.")
        except ValueError:
            pass
    event = repo.get_event(inv["eventId"])
    if not event or event.get("status") != "active":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event unavailable.")
    hh = next((h for h in repo.list_households(event["id"]) if h["id"] == inv["householdId"]), None)
    # Strict privacy boundary: ONLY return members of THIS household.
    members = [g for g in repo.list_guests(event["id"]) if g.get("householdId") == inv["householdId"]]
    return {
        "valid": True,
        "event": event,
        "household": hh,
        "members": members,
        "invitation": inv,
        "deadlinePassed": _is_past_deadline(event),
    }


@router.post("/public/invitations/{raw_token}/rsvp")
def submit_public_rsvp(
    raw_token: str,
    payload: dict[str, Any] = Body(...),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    info = validate_public_invitation(raw_token, repo)
    event = info["event"]
    if info["deadlinePassed"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="RSVP deadline has passed.")

    household_id = info["invitation"]["householdId"]
    allowed_ids = {m["id"] for m in info["members"]}
    responses = payload.get("memberResponses") or []
    if not responses or len(responses) > int(info["household"]["maxAllowedGuests"]):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid household response count.")
    for r in responses:
        if r.get("guestId") not in allowed_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify guests outside household.")

    member_map = {m["id"]: m for m in info["members"]}
    now = utc_now_iso()
    for r in responses:
        existing = member_map[r["guestId"]]
        repo.put_guest(
            event["id"],
            {
                **existing,
                "fullName": str(r.get("fullName") or existing["fullName"]).strip(),
                "rsvpStatus": r["rsvpStatus"],
                "invitationStatus": "accepted",
                "preferences": r.get("preferences", existing.get("preferences", {})),
                "accessibility": r.get("accessibility", existing.get("accessibility", {})),
                "rsvpUpdatedAt": now,
            },
        )
    repo.put_invitation(event["id"], {**info["invitation"], "status": "accepted", "acceptedAt": now})
    sub = repo.put_rsvp_submission(
        event["id"],
        {
            "id": _gen_id("rsvp"),
            "householdId": household_id,
            "submittedByName": str(payload.get("submittedByName") or "Representative"),
            "memberResponses": responses,
            "submittedAt": now,
        },
    )
    return {"ok": True, "submission": sub}


# -------------------- Venue, Rules, Optimizer & Published Guest Seat --------------------
@router.get("/events/{event_id}/venue")
def get_venue(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any] | None:
    _require_event_owner(repo, event_id, user)
    return repo.get_venue(event_id)


@router.put("/events/{event_id}/venue")
def save_venue(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    return repo.put_venue(event_id, {**payload, "organizerId": user.sub})


@router.get("/events/{event_id}/rules")
def list_rules(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_rules(event_id)


@router.post("/events/{event_id}/rules", status_code=status.HTTP_201_CREATED)
def add_rule(
    event_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    rule = {**payload, "id": str(payload.get("id") or _gen_id("rule")), "organizerId": user.sub, "createdAt": utc_now_iso()}
    return repo.put_rule(event_id, rule)


@router.delete("/events/{event_id}/rules/{rule_id}")
def delete_rule(
    event_id: str,
    rule_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, bool]:
    _require_event_owner(repo, event_id, user)
    repo.delete_rule(event_id, rule_id)
    return {"deleted": True}


@router.get("/events/{event_id}/plans")
def list_plans(
    event_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    _require_event_owner(repo, event_id, user)
    return repo.list_plans(event_id)


@router.post("/events/{event_id}/seating/solve")
def solve_and_save_draft(
    event_id: str,
    request: SolveRequest,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    settings: Settings = load_settings()
    bounded = request.model_copy(
        update={
            "event_id": event_id,
            "num_workers": min(request.num_workers, settings.optimizer_max_workers),
        }
    )
    solved = solve_seating(bounded)
    existing_count = len(repo.list_plans(event_id))
    now = utc_now_iso()
    plan = {
        "id": _gen_id("plan"),
        "eventId": event_id,
        "organizerId": user.sub,
        "version": existing_count + 1,
        "status": "infeasible" if solved.solver_status in ("INFEASIBLE", "MODEL_INVALID") else "draft",
        "solverStatus": solved.solver_status,
        "objectiveScore": solved.objective_score,
        "solveTimeMs": solved.solve_time_ms,
        "assignments": [
            {"guestId": a.guest_id, "tableId": a.table_id, "reasons": a.reasons}
            for a in solved.assignments
        ],
        "unassignedGuestIds": solved.unassigned_guest_ids,
        "conflicts": [_serialize_conflict(c) for c in solved.conflicts],
        "summary": {
            "confirmedCount": solved.summary.confirmed_count,
            "assignedCount": solved.summary.assigned_count,
            "unassignedCount": solved.summary.unassigned_count,
            "tablesUsed": solved.summary.tables_used,
            "familyCohesionPct": solved.summary.family_cohesion_pct,
            "preferencesSatisfied": solved.summary.preferences_satisfied,
            "preferencesTotal": solved.summary.preferences_total,
            "accessibilitySatisfied": solved.summary.accessibility_satisfied,
            "accessibilityRequired": solved.summary.accessibility_required,
        },
        "createdAt": now,
        "updatedAt": now,
    }
    return repo.put_plan(event_id, plan)


@router.post("/events/{event_id}/seating/validate")
def validate_event_move(
    event_id: str,
    request: ValidateRequest,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    res = validate_assignments(request.model_copy(update={"event_id": event_id}))
    return {
        "valid": res.valid,
        "violations": [_serialize_conflict(c) for c in res.violations],
    }


@router.put("/events/{event_id}/plans/{plan_id}")
def update_seating_plan(
    event_id: str,
    plan_id: str,
    payload: dict[str, Any] = Body(...),
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    existing = next((p for p in repo.list_plans(event_id) if p.get("id") == plan_id), None)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seating plan not found.")
    merged = {
        **existing,
        **payload,
        "id": plan_id,
        "eventId": event_id,
        "organizerId": user.sub,
        "version": existing["version"],
        "status": "draft",  # Manual edits always revert to draft before re-publishing
    }
    return repo.put_plan(event_id, merged)


@router.post("/events/{event_id}/plans/{plan_id}/publish")
def publish_seating_plan(
    event_id: str,
    plan_id: str,
    user: AuthUser = Depends(require_organizer),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    _require_event_owner(repo, event_id, user)
    published = repo.publish_plan(event_id, plan_id)
    if not published:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seating plan not found.")
    return published


@router.get("/events/{event_id}/my-seat")
def get_my_published_seat(
    event_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DynamoRepository = Depends(get_repo),
) -> dict[str, Any]:
    """Strictly returns ONLY the authenticated caller's own published table assignment."""
    return repo.get_published_seat_for_guest(event_id, user.email)
