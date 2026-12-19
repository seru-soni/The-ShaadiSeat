"""Shaadi Seating Solver — Google OR-Tools CP-SAT optimization package."""

__all__ = ["solve_seating", "validate_assignments", "run_pre_solve_diagnostics"]

from .diagnostics import run_pre_solve_diagnostics
from .solver import solve_seating
from .validator import validate_assignments
