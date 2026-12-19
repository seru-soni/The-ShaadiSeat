from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    environment: str
    # Database backend selection: "dynamodb" (default, preserves DynamoDB Local / AWS) or "mongodb"
    db_backend: str
    aws_region: str
    dynamodb_table_name: str
    dynamodb_endpoint_url: str | None
    mongodb_uri: str
    mongodb_db_name: str
    # Authentication mode: "jwt" (server-side scrypt + HS256 JWT), "cognito" (AWS Cognito), or "dev_bypass" (non-prod only)
    auth_mode: str
    jwt_secret: str
    jwt_issuer: str
    jwt_access_ttl_minutes: int
    jwt_refresh_ttl_days: int
    allow_organizer_signup: bool
    # AWS Cognito (preserved for AWS deployments)
    cognito_region: str
    cognito_user_pool_id: str
    cognito_app_client_id: str
    # API Security & Solver Limits
    cors_origins: list[str]
    rate_limit_solve_per_min: int
    rate_limit_auth_per_min: int
    rate_limit_general_per_min: int
    optimizer_max_workers: int
    optimizer_default_time_seconds: float

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"

    @property
    def cognito_issuer(self) -> str:
        return f"https://cognito-idp.{self.cognito_region}.amazonaws.com/{self.cognito_user_pool_id}"

    @property
    def cognito_jwks_url(self) -> str:
        return f"{self.cognito_issuer}/.well-known/jwks.json"

    @property
    def is_aws_db_configured(self) -> bool:
        return bool(self.dynamodb_table_name)

    @property
    def is_mongo_configured(self) -> bool:
        return bool(self.mongodb_uri)

    @property
    def is_cognito_configured(self) -> bool:
        return bool(self.cognito_user_pool_id and self.cognito_app_client_id)


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def load_settings() -> Settings:
    raw_origins = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173",
    )
    origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    aws_region = os.getenv("AWS_REGION", "ap-south-1")
    environment = os.getenv("ENVIRONMENT", "development").strip().lower()
    db_backend = os.getenv("DB_BACKEND", "dynamodb").strip().lower()
    if db_backend not in ("dynamodb", "mongodb"):
        raise ValueError(f"Unsupported DB_BACKEND '{db_backend}'. Use 'dynamodb' or 'mongodb'.")

    default_auth = "jwt" if os.getenv("JWT_SECRET") else "cognito"
    auth_mode = os.getenv("AUTH_MODE", default_auth).strip().lower()

    return Settings(
        environment=environment,
        db_backend=db_backend,
        aws_region=aws_region,
        dynamodb_table_name=os.getenv("DYNAMODB_TABLE_NAME", "shaadiseat-app"),
        dynamodb_endpoint_url=os.getenv("DYNAMODB_ENDPOINT_URL") or None,
        mongodb_uri=os.getenv("MONGODB_URI", "").strip(),
        mongodb_db_name=os.getenv("MONGODB_DB_NAME", "shaadiseat").strip() or "shaadiseat",
        auth_mode=auth_mode,
        jwt_secret=os.getenv("JWT_SECRET", ""),
        jwt_issuer=os.getenv("JWT_ISSUER", "shaadiseat-api"),
        jwt_access_ttl_minutes=max(5, int(os.getenv("JWT_ACCESS_TTL_MINUTES", "30"))),
        jwt_refresh_ttl_days=max(1, int(os.getenv("JWT_REFRESH_TTL_DAYS", "7"))),
        allow_organizer_signup=_parse_bool(os.getenv("ALLOW_ORGANIZER_SIGNUP"), default=True),
        cognito_region=os.getenv("COGNITO_REGION", aws_region),
        cognito_user_pool_id=os.getenv("COGNITO_USER_POOL_ID", ""),
        cognito_app_client_id=os.getenv("COGNITO_APP_CLIENT_ID", ""),
        cors_origins=origins,
        rate_limit_solve_per_min=max(1, int(os.getenv("RATE_LIMIT_SOLVE_PER_MIN", "10"))),
        rate_limit_auth_per_min=max(1, int(os.getenv("RATE_LIMIT_AUTH_PER_MIN", "20"))),
        rate_limit_general_per_min=max(10, int(os.getenv("RATE_LIMIT_GENERAL_PER_MIN", "120"))),
        optimizer_max_workers=max(1, int(os.getenv("OPTIMIZER_MAX_WORKERS", "4"))),
        optimizer_default_time_seconds=float(os.getenv("OPTIMIZER_DEFAULT_TIME_SECONDS", "15.0")),
    )


def validate_production_settings(settings: Settings) -> None:
    """Fail fast if unsafe dev settings are ever enabled in production."""
    if not settings.is_production:
        return
    if settings.auth_mode == "dev_bypass":
        raise RuntimeError("AUTH_MODE=dev_bypass is strictly forbidden when ENVIRONMENT=production.")
    if settings.auth_mode == "jwt" and len(settings.jwt_secret) < 32:
        raise RuntimeError("JWT_SECRET must be at least 32 characters when ENVIRONMENT=production and AUTH_MODE=jwt.")
    if settings.db_backend == "mongodb" and not settings.mongodb_uri:
        raise RuntimeError("MONGODB_URI is required when DB_BACKEND=mongodb in production.")
    if "*" in settings.cors_origins:
        raise RuntimeError("Wildcard CORS_ORIGINS='*' is forbidden when ENVIRONMENT=production.")
