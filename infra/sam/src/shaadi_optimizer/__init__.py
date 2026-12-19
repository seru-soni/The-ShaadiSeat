"""Lightweight subset of shaadi_optimizer for AWS SAM Lambda validation (no OR-Tools)."""

__all__ = ["validate_assignments"]

from .validator import validate_assignments
