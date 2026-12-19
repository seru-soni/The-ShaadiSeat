from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal

import jwt
from fastapi import Depends, HTTPException, Request, status
from jwt import PyJWKClient

from .config import Settings, load_settings

UserRole = Literal["organizer", "guest"]

_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32


@dataclass(frozen=True)
class AuthUser:
    sub: str
    email: str
    role: UserRole
    groups: tuple[str, ...] = ()


# -------------------- Password Hashing (OWASP memory-hard scrypt) --------------------
def hash_password(password: str) -> str:
    """Hash a plaintext password using stdlib hashlib.scrypt with a random 16-byte salt."""
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    hash_b64 = base64.b64encode(derived).decode("ascii")
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${salt_b64}${hash_b64}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored scrypt hash using constant-time compare."""
    if not password or not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    try:
        _, n_str, r_str, p_str, salt_b64, expected_b64 = stored_hash.split("$", 5)
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(expected_b64.encode("ascii"))
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_str),
            r=int(r_str),
            p=int(p_str),
            dklen=len(expected),
        )
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


# -------------------- Signed Self-Hosted HS256 JWT --------------------
def _require_jwt_secret(settings: Settings) -> str:
    if len(settings.jwt_secret) < 32:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Server JWT authentication is not properly configured (JWT_SECRET must be >= 32 characters).",
        )
    return settings.jwt_secret


def issue_jwt_pair(user_sub: str, email: str, role: UserRole, settings: Settings) -> dict[str, object]:
    secret = _require_jwt_secret(settings)
    now = datetime.now(timezone.utc)
    access_exp = now + timedelta(minutes=settings.jwt_access_ttl_minutes)
    refresh_exp = now + timedelta(days=settings.jwt_refresh_ttl_days)
    clean_email = email.strip().lower()

    access_token = jwt.encode(
        {
            "sub": user_sub,
            "email": clean_email,
            "role": role,
            "token_use": "access",
            "iss": settings.jwt_issuer,
            "iat": int(now.timestamp()),
            "exp": int(access_exp.timestamp()),
            "jti": secrets.token_hex(12),
        },
        secret,
        algorithm="HS256",
    )
    refresh_token = jwt.encode(
        {
            "sub": user_sub,
            "email": clean_email,
            "role": role,
            "token_use": "refresh",
            "iss": settings.jwt_issuer,
            "iat": int(now.timestamp()),
            "exp": int(refresh_exp.timestamp()),
            "jti": secrets.token_hex(12),
        },
        secret,
        algorithm="HS256",
    )
    return {
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "tokenType": "Bearer",
        "expiresIn": settings.jwt_access_ttl_minutes * 60,
    }


def verify_local_jwt(
    token: str,
    settings: Settings,
    expected_use: Literal["access", "refresh"] = "access",
) -> AuthUser:
    secret = _require_jwt_secret(settings)
    try:
        claims = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            issuer=settings.jwt_issuer,
            options={"require": ["sub", "exp", "iat", "iss", "token_use"]},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc

    if claims.get("token_use") != expected_use:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token type.",
        )

    sub = str(claims.get("sub") or "").strip()
    if not sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing subject claim.")

    email = str(claims.get("email") or "").strip().lower()
    raw_role = str(claims.get("role") or "guest").strip().lower()
    role: UserRole = "organizer" if raw_role == "organizer" else "guest"
    return AuthUser(sub=sub, email=email, role=role, groups=(role,))


# -------------------- Amazon Cognito RS256 JWKS (preserved for AWS deployments) --------------------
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
            options={"verify_aud": False},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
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
    # Explicit local development bypass (HARD-BLOCKED in production).
    if settings.auth_mode == "dev_bypass":
        if settings.is_production:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Development authentication bypass is disabled in production.",
            )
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

    if settings.auth_mode == "jwt":
        return verify_local_jwt(token, settings, expected_use="access")
    return verify_cognito_token(token, settings)


def require_organizer(user: AuthUser = Depends(get_current_user)) -> AuthUser:
    if user.role != "organizer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organizer role required for this action.",
        )
    return user
