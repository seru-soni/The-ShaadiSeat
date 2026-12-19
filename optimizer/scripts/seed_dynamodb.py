"""
One-time idempotent seed script to populate DynamoDB (`shaadiseat-app`) with
sample wedding events, individual guests, households, hashed invitations, and venues.

Usage:
  ORGANIZER_SUB=<cognito-sub> AWS_REGION=ap-south-1 DYNAMODB_TABLE_NAME=shaadiseat-app \
    PYTHONPATH=src .venv/bin/python scripts/seed_dynamodb.py
"""
from __future__ import annotations

import os
from shaadi_optimizer.config import load_settings
from shaadi_optimizer.db import DynamoRepository, ensure_local_table, hash_token, utc_now_iso


def main() -> None:
    settings = load_settings()
    if settings.dynamodb_endpoint_url:
        ensure_local_table(settings)
    repo = DynamoRepository.from_settings(settings)

    org_sub = os.getenv("ORGANIZER_SUB", "usr-org-01")
    now = utc_now_iso()

    repo.put_wedding(
        org_sub,
        {
            "id": "wed-ananya-arjun",
            "name": "Ananya & Arjun Wedding",
            "couplePrimary": "Ananya",
            "coupleSecondary": "Arjun",
            "createdAt": now,
        },
    )

    event_id = "evt-ananya-arjun-ceremony"
    repo.put_event(
        org_sub,
        {
            "id": event_id,
            "weddingId": "wed-ananya-arjun",
            "organizerId": org_sub,
            "status": "active",
            "title": "Wedding Ceremony & Dinner",
            "functionType": "Wedding Ceremony",
            "couplePrimary": "Ananya",
            "coupleSecondary": "Arjun",
            "dateISO": "2027-01-24",
            "displayDate": "24 January 2027",
            "startTime": "16:30",
            "endTime": "23:00",
            "timeRange": "4:30 PM – 11:00 PM",
            "venueName": "The Heritage Courtyard, Jaipur",
            "venueAddress": "18 Rambagh Road, Bhawani Singh Marg, Jaipur, RJ 302005",
            "expectedCapacity": 340,
            "rsvpDeadlineISO": "2027-01-05",
            "rsvpDeadline": "5 January 2027",
            "description": "An intimate courtyard wedding celebration followed by dinner.",
            "organizerContact": {
                "name": "Meera Kapoor",
                "role": "Lead Wedding Organizer",
                "organization": "Kapoor Celebrations",
                "email": "meera@shaadiseat.demo",
                "phone": "+91 98201 44110",
            },
            "announcements": [],
            "createdAt": now,
        },
    )

    repo.put_schedule_item(
        event_id,
        {
            "id": "sch-1",
            "dateISO": "2027-01-24",
            "startTime": "16:30",
            "endTime": "17:15",
            "timeRange": "4:30 PM – 5:15 PM",
            "title": "Guest Arrival & Welcome Tea",
            "location": "West Verandah",
        },
    )

    repo.put_household(
        event_id,
        {
            "id": "hh-sharma-cer",
            "organizerId": org_sub,
            "name": "Sharma Family",
            "maxAllowedGuests": 3,
            "createdAt": now,
        },
    )
    repo.put_guest(
        event_id,
        {
            "id": "gst-rohan-cer",
            "organizerId": org_sub,
            "householdId": "hh-sharma-cer",
            "fullName": "Rohan Sharma",
            "email": "rohan.sharma@shaadiseat.demo",
            "relationship": "Representative",
            "category": "Family",
            "isRepresentative": True,
            "invitationStatus": "accepted",
            "rsvpStatus": "confirmed",
            "preferences": {"sitWithFamily": True, "preferredFriendNames": [], "preferWarmSheltered": False, "preferNearStage": True, "preferQuieterArea": False},
            "accessibility": {"wheelchairAccessible": False, "limitedMobility": False, "requiresCaregiver": False},
            "createdAt": now,
        },
    )
    repo.put_invitation(
        event_id,
        {
            "id": "inv-sharma-cer",
            "organizerId": org_sub,
            "householdId": "hh-sharma-cer",
            "tokenHash": hash_token("shd_demo_sharma_ceremony_2027"),
            "status": "accepted",
            "maxAllowedGuests": 3,
            "expiresAt": "2027-01-05T23:59:59+00:00",
            "sentAt": now,
            "acceptedAt": now,
            "createdAt": now,
        },
    )
    repo.put_venue(
        event_id,
        {
            "id": "ven-ananya-arjun-ceremony",
            "organizerId": org_sub,
            "name": "The Heritage Courtyard Layout",
            "landmarks": [
                {"id": "lm-stage", "type": "stage", "label": "Mandap & Stage", "x": 34, "y": 4, "width": 32, "height": 10},
                {"id": "lm-entrance", "type": "entrance", "label": "Main Entrance", "x": 40, "y": 89, "width": 20, "height": 8},
            ],
            "tables": [
                {"id": "tbl-cer-1", "eventId": event_id, "label": "Table 1 · Lotus", "shape": "round", "capacity": 6, "x": 32, "y": 34, "zones": ["warm_sheltered", "wheelchair_accessible", "vip", "near_stage"], "accessibleSeats": 2, "isVipReserved": True, "isActive": True},
                {"id": "tbl-cer-2", "eventId": event_id, "label": "Table 2 · Jasmine", "shape": "round", "capacity": 6, "x": 60, "y": 34, "zones": ["warm_sheltered", "wheelchair_accessible", "quiet_zone"], "accessibleSeats": 2, "isVipReserved": False, "isActive": True},
            ],
        },
    )
    print(f"Seeded {event_id} for organizer {org_sub} in table {settings.dynamodb_table_name}.")


if __name__ == "__main__":
    main()
