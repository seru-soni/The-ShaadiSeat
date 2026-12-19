import { APP_ENV } from '../config/env';
import type { SeatingAssignment, SeatingConflict, SeatingPlanSummary } from '../types/domain';
import type { MappedSolvePayload } from './optimizerMapper';

const BASE_URL = APP_ENV.apiBaseUrl;

export interface OptimizerHealth {
  reachable: boolean;
  ortoolsVersion?: string;
}

export interface ApiSolveResponse {
  event_id: string;
  solver_status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'MODEL_INVALID' | 'UNKNOWN';
  objective_score?: number | null;
  solve_time_ms: number;
  assignments: Array<{ guest_id: string; table_id: string; reasons: string[] }>;
  unassigned_guest_ids: string[];
  conflicts: Array<{
    code: string;
    severity: 'error' | 'warning';
    message: string;
    guest_ids: string[];
    table_ids?: string[];
    suggestion?: string | null;
  }>;
  summary: {
    confirmed_count: number;
    assigned_count: number;
    unassigned_count: number;
    tables_used: number;
    family_cohesion_pct: number;
    preferences_satisfied: number;
    preferences_total: number;
    accessibility_satisfied: number;
    accessibility_required: number;
  };
}

export interface ConvertedSolveResult {
  solverStatus: ApiSolveResponse['solver_status'];
  objectiveScore?: number;
  solveTimeMs: number;
  assignments: SeatingAssignment[];
  unassignedGuestIds: string[];
  conflicts: SeatingConflict[];
  summary: SeatingPlanSummary;
}

export async function checkOptimizerHealth(): Promise<OptimizerHealth> {
  try {
    const res = await fetch(`${BASE_URL}/health`, { method: 'GET' });
    if (!res.ok) return { reachable: false };
    const data = (await res.json()) as { status?: string; ortools_version?: string };
    return { reachable: data.status === 'ok', ortoolsVersion: data.ortools_version };
  } catch {
    return { reachable: false };
  }
}

export async function runOptimizerSolve(payload: MappedSolvePayload): Promise<ConvertedSolveResult> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: payload.event_id,
        guests: payload.guests,
        tables: payload.tables,
        rules: payload.rules,
        warnings: payload.warnings,
        max_time_seconds: 15,
      }),
    });
  } catch {
    throw new Error(
      'Cannot reach the Python OR-Tools optimizer service at /api/optimizer. Start it with: cd optimizer && .venv/bin/uvicorn shaadi_optimizer.api:app --port 8008',
    );
  }
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Optimizer returned HTTP ${res.status}: ${detail || 'Unknown error'}`);
  }
  const data = (await res.json()) as ApiSolveResponse;
  return {
    solverStatus: data.solver_status,
    objectiveScore: data.objective_score ?? undefined,
    solveTimeMs: data.solve_time_ms,
    assignments: data.assignments.map((a) => ({
      guestId: a.guest_id,
      tableId: a.table_id,
      reasons: a.reasons,
    })),
    unassignedGuestIds: data.unassigned_guest_ids,
    conflicts: data.conflicts.map((c) => ({
      code: c.code,
      severity: c.severity,
      message: c.message,
      guestIds: c.guest_ids,
      tableIds: c.table_ids,
      suggestion: c.suggestion ?? undefined,
    })),
    summary: {
      confirmedCount: data.summary.confirmed_count,
      assignedCount: data.summary.assigned_count,
      unassignedCount: data.summary.unassigned_count,
      tablesUsed: data.summary.tables_used,
      familyCohesionPct: data.summary.family_cohesion_pct,
      preferencesSatisfied: data.summary.preferences_satisfied,
      preferencesTotal: data.summary.preferences_total,
      accessibilitySatisfied: data.summary.accessibility_satisfied,
      accessibilityRequired: data.summary.accessibility_required,
    },
  };
}

export async function validateManualMove(
  payload: MappedSolvePayload,
  assignments: SeatingAssignment[],
): Promise<{ valid: boolean; violations: SeatingConflict[] }> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: payload.event_id,
        guests: payload.guests,
        tables: payload.tables,
        rules: payload.rules,
        assignments: assignments.map((a) => ({
          guest_id: a.guestId,
          table_id: a.tableId,
          reasons: a.reasons,
        })),
      }),
    });
  } catch {
    throw new Error('Optimizer validator unreachable. Start the Python OR-Tools service to validate manual moves.');
  }
  if (!res.ok) {
    throw new Error(`Validator returned HTTP ${res.status}.`);
  }
  const data = (await res.json()) as {
    valid: boolean;
    violations: ApiSolveResponse['conflicts'];
  };
  return {
    valid: data.valid,
    violations: data.violations.map((c) => ({
      code: c.code,
      severity: c.severity,
      message: c.message,
      guestIds: c.guest_ids,
      tableIds: c.table_ids,
      suggestion: c.suggestion ?? undefined,
    })),
  };
}
