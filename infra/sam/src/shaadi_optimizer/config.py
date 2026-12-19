from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    environment: str
    aws_region: str
    dynamodb_table_name: str
    dynamodb_endpoint_url: str | None
    cognito_region: str
    cognito_user_pool_id: str
    cognito_app_client_id: str
    auth_mode: str  # "cognito" (production default) or "dev_bypass" (local tests only)
    cors_origins: list[str]
    optimizer_max_workers: int
    optimizer_default_time_seconds: float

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
    def is_cognito_configured(self) -> bool:
        return bool(self.cognito_user_pool_id and self.cognito_app_client_id)


def load_settings() -> Settings:
    raw_origins = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173",
    )
    origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    aws_region = os.getenv("AWS_REGION", "ap-south-1")
    return Settings(
        environment=os.getenv("ENVIRONMENT", "development"),
        aws_region=aws_region,
        dynamodb_table_name=os.getenv("DYNAMODB_TABLE_NAME", "shaadiseat-app"),
        dynamodb_endpoint_url=os.getenv("DYNAMODB_ENDPOINT_URL") or None,
        cognito_region=os.getenv("COGNITO_REGION", aws_region),
        cognito_user_pool_id=os.getenv("COGNITO_USER_POOL_ID", ""),
        cognito_app_client_id=os.getenv("COGNITO_APP_CLIENT_ID", ""),
        auth_mode=os.getenv("AUTH_MODE", "cognito").lower(),
        cors_origins=origins,
        optimizer_max_workers=int(os.getenv("OPTIMIZER_MAX_WORKERS", "4")),
        optimizer_default_time_seconds=float(os.getenv("OPTIMIZER_DEFAULT_TIME_SECONDS", "15.0")),
    )
