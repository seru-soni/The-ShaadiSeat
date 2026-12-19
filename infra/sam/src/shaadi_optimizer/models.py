from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field

TableShape = Literal["round", "rectangular"]

ZoneTag = Literal[
    "warm_sheltered",
    "draught_prone",
    "wheelchair_accessible",
    "vip",
    "near_stage",
    "quiet_zone",
]

SeatingRuleType = Literal[
    "must_separate",
    "must_sit_together",
    "prefer_together",
    "avoid_draught",
    "require_warm",
]

ConflictCode = Literal[
    "INSUFFICIENT_CAPACITY",
    "INSUFFICIENT_ACCESSIBLE_SEATS",
    "INSUFFICIENT_WARM_CAPACITY",
    "SEPARATION_CYCLE_OR_CLIQUE",
    "PAIR_EXCEEDS_TABLE_CAPACITY",
    "CAREGIVER_MISSING_OR_DECLINED",
    "SEPARATE_VS_TOGETHER_CONTRADICTION",
    "NO_ELIGIBLE_TABLE",
    "SOLVER_INFEASIBLE",
    "CAPACITY_EXCEEDED",
    "ACCESSIBILITY_VIOLATION",
    "SEPARATION_VIOLATION",
    "CAREGIVER_SPLIT",
    "DRAUGHT_VIOLATION",
    "WARM_REQUIREMENT_VIOLATION",
]


class OptimizerGuest(BaseModel):
    id: str
    full_name: str
    household_id: str
    category: str = "Family"
    relationship: str = "Relative"
    wheelchair_accessible: bool = False
    limited_mobility: bool = False
    requires_caregiver: bool = False
    caregiver_guest_id: str | None = None
    sit_with_family: bool = True
    prefer_warm_sheltered: bool = False
    prefer_near_stage: bool = False
    prefer_quieter_area: bool = False
    preferred_friend_ids: list[str] = Field(default_factory=list)
    is_elder_priority: bool = False
    is_vip: bool = False


class OptimizerTable(BaseModel):
    id: str
    label: str
    shape: TableShape = "round"
    capacity: int = Field(ge=1, le=20)
    accessible_seats: int = Field(default=0, ge=0)
    zones: list[ZoneTag] = Field(default_factory=list)
    is_vip_reserved: bool = False
    is_active: bool = True

    def effective_accessible_seats(self) -> int:
        if self.accessible_seats > 0:
            return min(self.accessible_seats, self.capacity)
        if "wheelchair_accessible" in self.zones:
            return self.capacity
        return 0


class OptimizerRule(BaseModel):
    id: str
    type: SeatingRuleType
    guest_ids: list[str]
    is_hard: bool = True
    reason: str | None = None


class ObjectiveWeights(BaseModel):
    family_split_penalty: int = 80
    elder_warm_bonus: int = 60
    standard_warm_bonus: int = 20
    elder_draught_penalty: int = 35
    standard_draught_penalty: int = 10
    friend_together_bonus: int = 30
    vip_table_bonus: int = 25
    near_stage_bonus: int = 15
    quiet_zone_bonus: int = 15
    table_open_penalty: int = 2


class SolveRequest(BaseModel):
    event_id: str
    guests: list[OptimizerGuest]
    tables: list[OptimizerTable]
    rules: list[OptimizerRule] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    weights: ObjectiveWeights = Field(default_factory=ObjectiveWeights)
    max_time_seconds: float = Field(default=15.0, ge=0.5, le=120.0)
    num_workers: int = Field(default=8, ge=1, le=16)


class SeatingAssignment(BaseModel):
    guest_id: str
    table_id: str
    reasons: list[str] = Field(default_factory=list)


class SeatingConflict(BaseModel):
    code: ConflictCode
    severity: Literal["error", "warning"] = "error"
    message: str
    guest_ids: list[str] = Field(default_factory=list)
    table_ids: list[str] = Field(default_factory=list)
    suggestion: str | None = None


class SolveSummary(BaseModel):
    confirmed_count: int
    assigned_count: int
    unassigned_count: int
    tables_used: int
    family_cohesion_pct: float
    preferences_satisfied: int
    preferences_total: int
    accessibility_satisfied: int
    accessibility_required: int


class SolveResponse(BaseModel):
    event_id: str
    solver_status: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "MODEL_INVALID", "UNKNOWN"]
    objective_score: int | None = None
    solve_time_ms: int
    assignments: list[SeatingAssignment] = Field(default_factory=list)
    unassigned_guest_ids: list[str] = Field(default_factory=list)
    conflicts: list[SeatingConflict] = Field(default_factory=list)
    summary: SolveSummary


class ValidateRequest(BaseModel):
    event_id: str
    guests: list[OptimizerGuest]
    tables: list[OptimizerTable]
    rules: list[OptimizerRule] = Field(default_factory=list)
    assignments: list[SeatingAssignment]


class ValidateResponse(BaseModel):
    event_id: str
    valid: bool
    violations: list[SeatingConflict] = Field(default_factory=list)
