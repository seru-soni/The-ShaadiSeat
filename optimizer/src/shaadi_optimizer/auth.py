from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import jwt
from fastapi import Depends, HTTPException, Request, status
from jwt import PyJWKClient

from .config import Settings, load_settings

UserRole = Literal["organizer", "guest"]


@dataclass(frozen=True)
class AuthUser:
    sub: str
    email: str
    role: UserRole
    groups: tuple[str, ...] = ()


_jwks_clients: dict[str, PyJWKClient] = {}


def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    client = _jwks_clients.get(jwks_url)
    if client is None:
        client = PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
        _jwks_clients[jwks_url] = client
    return client


def verify_cognito_token(token: str, settings: Settings) -> AuthUser:
    """Verify an Amazon Cognito ID or Access JWT against the pool's public JWKS."""
    if not settings.is_cognito_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Amazon Cognito is not configured on this server.",
        )
    try:
        signing_key = _get_jwks_client(settings.cognito_jwks_url).get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=settings.cognito_issuer,
            options={"verify_aud": False},  # Access tokens use client_id instead of aud
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired authentication token: {exc}",
        ) from exc

    token_use = claims.get("token_use")
    if token_use == "id":
        if claims.get("aud") != settings.cognito_app_client_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token audience does not match app client.",
            )
    elif token_use == "access":
        if claims.get("client_id") != settings.cognito_app_client_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token client_id does not match app client.",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unsupported Cognito token_use claim.",
        )

    sub = str(claims.get("sub") or "").strip()
    if not sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing sub claim.")

    email = str(claims.get("email") or "").strip().lower()
    raw_groups = claims.get("cognito:groups") or []
    groups = tuple(str(g).lower() for g in raw_groups)
    role: UserRole = "organizer" if "organizer" in groups else "guest"
    return AuthUser(sub=sub, email=email, role=role, groups=groups)


def get_settings() -> Settings:
    return load_settings()


def get_current_user(request: Request, settings: Settings = Depends(get_settings)) -> AuthUser:
    # Explicit local development bypass (NEVER enable in production).
    if settings.auth_mode == "dev_bypass" and settings.environment != "production":
        sub = request.headers.get("X-Dev-User-Sub", "usr-org-01").strip()
        email = request.headers.get("X-Dev-User-Email", "meera@shaadiseat.demo").strip().lower()
        raw_role = request.headers.get("X-Dev-User-Role", "organizer").strip().lower()
        role: UserRole = "organizer" if raw_role == "organizer" else "guest"
        return AuthUser(sub=sub, email=email, role=role, groups=(role,))

    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer authentication token.",
        )
    token = auth_header[7:].strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Empty authentication token.")
    return verify_cognito_token(token, settings)


def require_organizer(user: AuthUser = Depends(get_current_user)) -> AuthUser:
    if user.role != "organizer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organizer role required for this action.",
        )
    return user
