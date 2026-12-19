from __future__ import annotations

import logging

import ortools
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .auth import get_current_user
from .config import load_settings, validate_production_settings
from .models import SolveRequest, SolveResponse, ValidateRequest, ValidateResponse
from .routes import router as api_router
from .security import SecurityHeadersMiddleware, client_identifier, rate_limiter
from .solver import solve_seating
from .validator import validate_assignments

logger = logging.getLogger("shaadi_api")
settings = load_settings()
validate_production_settings(settings)

app = FastAPI(
    title="Shaadi Seating API & Optimizer",
    version="0.3.0",
    description="FastAPI backend + Google OR-Tools CP-SAT wedding seating optimization engine.",
)

app.add_middleware(SecurityHeadersMiddleware)

_allow_headers = ["Content-Type", "Authorization"]
if not settings.is_production and settings.auth_mode == "dev_bypass":
    _allow_headers.extend(["X-Dev-User-Sub", "X-Dev-User-Email", "X-Dev-User-Role"])

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=_allow_headers,
)


@app.exception_handler(Exception)
async def safe_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled server exception: %s", type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error."},
    )


@app.get("/health")
def health() -> dict[str, str]:
    live = load_settings()
    return {
        "status": "ok",
        "engine": "google-ortools-cp-sat",
        "ortools_version": getattr(ortools, "__version__", "unknown"),
        "environment": live.environment,
        "auth_mode": live.auth_mode,
        "db_backend": live.db_backend,
    }


def _guard_stateless_solver(request: Request) -> None:
    live = load_settings()
    rate_limiter.check(
        f"solve:{client_identifier(request)}",
        limit=live.rate_limit_solve_per_min,
        window_seconds=60,
    )
    if live.is_production:
        user = get_current_user(request, live)
        if user.role != "organizer":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Organizer role required for solver endpoints in production.",
            )


# Preserved direct Phase 4 solver endpoints (rate-limited; organizer-auth required in production)
@app.post("/solve", response_model=SolveResponse, dependencies=[Depends(_guard_stateless_solver)])
def solve(request: SolveRequest) -> SolveResponse:
    live = load_settings()
    bounded = request.model_copy(
        update={
            "num_workers": min(request.num_workers, live.optimizer_max_workers),
            "max_time_seconds": min(request.max_time_seconds, live.optimizer_default_time_seconds),
        }
    )
    return solve_seating(bounded)


@app.post("/validate", response_model=ValidateResponse, dependencies=[Depends(_guard_stateless_solver)])
def validate(request: ValidateRequest) -> ValidateResponse:
    return validate_assignments(request)


# Full REST API (JWT / Cognito / dev_bypass + DynamoDB / MongoDB)
app.include_router(api_router)
