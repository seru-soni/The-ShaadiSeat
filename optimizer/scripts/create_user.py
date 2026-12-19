"""
Bootstrap an organizer or guest account with a salted scrypt password hash in the
configured database (`DB_BACKEND=mongodb` or `DB_BACKEND=dynamodb`).

Usage:
  cd optimizer
  USER_EMAIL=meera@example.com USER_PASSWORD='<strong-password>' USER_NAME='Meera Kapoor' \
    USER_ROLE=organizer DB_BACKEND=mongodb MONGODB_URI='<uri>' \
    PYTHONPATH=src .venv/bin/python scripts/create_user.py
"""
from __future__ import annotations

import os
import sys
import uuid

from shaadi_optimizer.auth import hash_password
from shaadi_optimizer.config import load_settings
from shaadi_optimizer.db import ensure_local_table
from shaadi_optimizer.repository import create_repository


def main() -> None:
    email = os.getenv("USER_EMAIL", "").strip().lower()
    password = os.getenv("USER_PASSWORD", "")
    full_name = os.getenv("USER_NAME", "").strip()
    role = os.getenv("USER_ROLE", "organizer").strip().lower()
    user_id = os.getenv("USER_ID", "").strip() or f"usr-{uuid.uuid4().hex[:10]}"

    if not email or "@" not in email:
        sys.exit("USER_EMAIL must be a valid email address.")
    if len(password) < 8:
        sys.exit("USER_PASSWORD must be at least 8 characters.")
    if len(full_name) < 2:
        sys.exit("USER_NAME must be at least 2 characters.")
    if role not in ("organizer", "guest"):
        sys.exit("USER_ROLE must be 'organizer' or 'guest'.")

    settings = load_settings()
    if settings.db_backend == "dynamodb" and settings.dynamodb_endpoint_url:
        ensure_local_table(settings)

    repo = create_repository(settings)
    if repo.get_auth_user_by_email(email):
        sys.exit(f"Account already exists for {email}.")

    parts = [p for p in full_name.split() if p]
    initials = (parts[0][0] + parts[-1][0]).upper() if len(parts) > 1 else parts[0][:2].upper()

    repo.create_auth_user(
        {
            "id": user_id,
            "email": email,
            "fullName": full_name,
            "role": role,
            "passwordHash": hash_password(password),
        }
    )
    repo.upsert_profile(
        user_id,
        role,
        {
            "email": email,
            "fullName": full_name,
            "username": email.split("@")[0],
            "initials": initials,
            "settings": {"emailNotifications": True, "scheduleAlerts": True, "language": "en-IN"},
        },
    )
    print(f"Created {role} account {email} (id={user_id}) in {settings.db_backend}.")


if __name__ == "__main__":
    main()
