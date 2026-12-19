from __future__ import annotations

import ortools
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import load_settings
from .models import SolveRequest, SolveResponse, ValidateRequest, ValidateResponse
from .routes import router as api_router
from .solver import solve_seating
from .validator import validate_assignments

settings = load_settings()

app = FastAPI(
    title="Shaadi Seating API & Optimizer",
    version="0.2.0",
    description="FastAPI backend + Google OR-Tools CP-SAT wedding seating optimization engine.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Dev-User-Sub", "X-Dev-User-Email", "X-Dev-User-Role"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "engine": "google-ortools-cp-sat",
        "ortools_version": getattr(ortools, "__version__", "unknown"),
        "environment": settings.environment,
        "auth_mode": settings.auth_mode,
    }


# Preserved direct Phase 4 solver endpoints
@app.post("/solve", response_model=SolveResponse)
def solve(request: SolveRequest) -> SolveResponse:
    return solve_seating(request)


@app.post("/validate", response_model=ValidateResponse)
def validate(request: ValidateRequest) -> ValidateResponse:
    return validate_assignments(request)


# AWS-backed Cognito + DynamoDB REST routes
app.include_router(api_router)
