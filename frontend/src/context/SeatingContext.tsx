import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isRemoteApiMode } from '../config/env';
import { apiRequest } from '../services/apiClient';
import {
  addSeatingRule,
  generateStarterVenue,
  getPublishedAssignmentForGuest,
  loadSeatingStore,
  publishPlanInStore,
  removeSeatingRule,
  savePlanToStore,
  upsertVenue,
  type PublishedSeatLookup,
} from '../services/seatingService';
import { buildOptimizerPayload } from '../services/optimizerMapper';
import {
  checkOptimizerHealth,
  runOptimizerSolve,
  validateManualMove,
  type OptimizerHealth,
} from '../services/optimizerClient';
import { canManageEvent } from '../services/permissions';
import type {
  EventGuest,
  SeatingAssignment,
  SeatingConflict,
  SeatingDataStore,
  SeatingPlan,
  SeatingRule,
  VenueLayout,
  WeddingEvent,
} from '../types/domain';
import { useAuth } from './AuthContext';
import { useEvents } from './EventContext';

const SEATING_STORAGE_KEY = 'shaadi_phase4_dev_seating_v1';

interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

interface SeatingContextValue {
  store: SeatingDataStore;
  isSolving: boolean;
  health: OptimizerHealth | null;
  getVenue: (eventId: string) => VenueLayout | null;
  getRules: (eventId: string) => SeatingRule[];
  getLatestPlan: (eventId: string) => SeatingPlan | null;
  getPublishedPlan: (eventId: string) => SeatingPlan | null;
  getGuestPublishedTable: (
    eventId: string,
    eventName: string,
    guestEmail: string,
    allGuests: EventGuest[],
  ) => PublishedSeatLookup;
  checkHealth: () => Promise<OptimizerHealth>;
  saveVenue: (event: WeddingEvent, venue: VenueLayout) => Promise<ActionResult>;
  createStarterVenue: (event: WeddingEvent) => Promise<ActionResult<VenueLayout>>;
  addRule: (event: WeddingEvent, rule: Omit<SeatingRule, 'id' | 'createdAt' | 'eventId' | 'organizerId'>) => Promise<ActionResult>;
  deleteRule: (event: WeddingEvent, ruleId: string) => Promise<ActionResult>;
  solveForEvent: (
    event: WeddingEvent,
    eventGuests: EventGuest[],
  ) => Promise<ActionResult<{ plan: SeatingPlan; warnings: string[] }>>;
  moveGuestToTable: (
    event: WeddingEvent,
    eventGuests: EventGuest[],
    plan: SeatingPlan,
    guestId: string,
    targetTableId: string,
  ) => Promise<ActionResult<{ violations?: SeatingConflict[] }>>;
  publishPlan: (event: WeddingEvent, planId: string) => Promise<ActionResult>;
}

const EMPTY_SEATING: SeatingDataStore = { venues: [], rules: [], plans: [] };
const SeatingContext = createContext<SeatingContextValue | undefined>(undefined);

export const SeatingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { selectedEventId } = useEvents();
  const [store, setStore] = useState<SeatingDataStore>(() =>
    isRemoteApiMode ? EMPTY_SEATING : loadSeatingStore(),
  );
  const [guestSeatCache, setGuestSeatCache] = useState<Record<string, PublishedSeatLookup>>({});
  const [isSolving, setIsSolving] = useState(false);
  const [health, setHealth] = useState<OptimizerHealth | null>(null);

  // Local mode: keep state synchronized across tabs when organizer publishes a seating plan.
  useEffect(() => {
    if (isRemoteApiMode) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === SEATING_STORAGE_KEY) {
        setStore(loadSeatingStore());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const refreshAwsForEvent = useCallback(
    async (eventId: string) => {
      if (!isRemoteApiMode || !user || !eventId) return;
      try {
        if (user.role === 'organizer') {
          const [venue, rules, plans] = await Promise.all([
            apiRequest<VenueLayout | null>(`/events/${eventId}/venue`),
            apiRequest<SeatingRule[]>(`/events/${eventId}/rules`),
            apiRequest<SeatingPlan[]>(`/events/${eventId}/plans`),
          ]);
          setStore((prev) => ({
            venues: [
              ...prev.venues.filter((v) => v.eventId !== eventId),
              ...(venue ? [venue] : []),
            ],
            rules: [...prev.rules.filter((r) => r.eventId !== eventId), ...rules],
            plans: [...prev.plans.filter((p) => p.eventId !== eventId), ...plans],
          }));
        } else {
          const lookup = await apiRequest<PublishedSeatLookup>(`/events/${eventId}/my-seat`);
          const formatted: PublishedSeatLookup =
            lookup.status === 'assigned'
              ? { ...lookup, publishedAt: new Date(lookup.publishedAt).toLocaleDateString() }
              : lookup;
          setGuestSeatCache((prev) => ({ ...prev, [eventId]: formatted }));
        }
      } catch {
        // Leave existing state unchanged on transient error
      }
    },
    [user],
  );

  useEffect(() => {
    if (!isRemoteApiMode) return;
    if (!user || !selectedEventId) {
      setStore(EMPTY_SEATING);
      setGuestSeatCache({});
      return;
    }
    void refreshAwsForEvent(selectedEventId);
  }, [user, selectedEventId, refreshAwsForEvent]);

  const getVenue = useCallback(
    (eventId: string) => store.venues.find((v) => v.eventId === eventId) ?? null,
    [store.venues],
  );

  const getRules = useCallback(
    (eventId: string) => store.rules.filter((r) => r.eventId === eventId),
    [store.rules],
  );

  const getLatestPlan = useCallback(
    (eventId: string) =>
      store.plans
        .filter((p) => p.eventId === eventId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null,
    [store.plans],
  );

  const getPublishedPlan = useCallback(
    (eventId: string) =>
      store.plans.find((p) => p.eventId === eventId && p.status === 'published') ?? null,
    [store.plans],
  );

  const getGuestPublishedTable = useCallback(
    (eventId: string, eventName: string, guestEmail: string, allGuests: EventGuest[]): PublishedSeatLookup => {
      if (isRemoteApiMode) {
        return (
          guestSeatCache[eventId] ?? {
            status: 'plan_not_published',
            eventId,
            eventName,
          }
        );
      }
      return getPublishedAssignmentForGuest(store, eventId, eventName, guestEmail, allGuests);
    },
    [store, guestSeatCache],
  );

  const checkHealth = useCallback(async () => {
    const res = await checkOptimizerHealth();
    setHealth(res);
    return res;
  }, []);

  const saveVenue = useCallback(
    async (event: WeddingEvent, venue: VenueLayout): Promise<ActionResult> => {
      if (!canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized: only the event organizer can edit the venue.' };
      }
      if (isRemoteApiMode) {
        try {
          const saved = await apiRequest<VenueLayout>(`/events/${event.id}/venue`, {
            method: 'PUT',
            body: JSON.stringify(venue),
          });
          setStore((prev) => ({
            ...prev,
            venues: [...prev.venues.filter((v) => v.eventId !== event.id), saved],
          }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to save venue.' };
        }
      }
      setStore((prev) => upsertVenue(prev, venue));
      return { ok: true };
    },
    [user],
  );

  const createStarterVenue = useCallback(
    async (event: WeddingEvent): Promise<ActionResult<VenueLayout>> => {
      if (!user || !canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized.' };
      }
      const venue = generateStarterVenue(event.id, user.id, event.venueName, event.expectedCapacity);
      if (isRemoteApiMode) {
        try {
          const saved = await apiRequest<VenueLayout>(`/events/${event.id}/venue`, {
            method: 'PUT',
            body: JSON.stringify(venue),
          });
          setStore((prev) => ({
            ...prev,
            venues: [...prev.venues.filter((v) => v.eventId !== event.id), saved],
          }));
          return { ok: true, data: saved };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to create starter venue.' };
        }
      }
      setStore((prev) => upsertVenue(prev, venue));
      return { ok: true, data: venue };
    },
    [user],
  );

  const addRule = useCallback(
    async (
      event: WeddingEvent,
      rule: Omit<SeatingRule, 'id' | 'createdAt' | 'eventId' | 'organizerId'>,
    ): Promise<ActionResult> => {
      if (!user || !canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized.' };
      }
      if (isRemoteApiMode) {
        try {
          const payload: SeatingRule = {
            ...rule,
            id: `rule-${Date.now().toString(36)}`,
            eventId: event.id,
            organizerId: user.id,
            createdAt: new Date().toISOString(),
          };
          const saved = await apiRequest<SeatingRule>(`/events/${event.id}/rules`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setStore((prev) => ({
            ...prev,
            rules: [saved, ...prev.rules.filter((r) => r.id !== saved.id)],
          }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to add rule.' };
        }
      }
      setStore((prev) =>
        addSeatingRule(prev, {
          ...rule,
          eventId: event.id,
          organizerId: user.id,
        }),
      );
      return { ok: true };
    },
    [user],
  );

  const deleteRule = useCallback(
    async (event: WeddingEvent, ruleId: string): Promise<ActionResult> => {
      if (!canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized.' };
      }
      if (isRemoteApiMode) {
        try {
          await apiRequest(`/events/${event.id}/rules/${ruleId}`, { method: 'DELETE' });
          setStore((prev) => ({ ...prev, rules: prev.rules.filter((r) => r.id !== ruleId) }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to delete rule.' };
        }
      }
      setStore((prev) => removeSeatingRule(prev, ruleId));
      return { ok: true };
    },
    [user],
  );

  const solveForEvent = useCallback(
    async (
      event: WeddingEvent,
      eventGuests: EventGuest[],
    ): Promise<ActionResult<{ plan: SeatingPlan; warnings: string[] }>> => {
      if (!user || !canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized.' };
      }
      const sourceStore = isRemoteApiMode ? store : loadSeatingStore();
      const venue = sourceStore.venues.find((v) => v.eventId === event.id);
      if (!venue || venue.tables.filter((t) => t.isActive).length === 0) {
        return { ok: false, error: 'Configure at least one active table in the Venue tab first.' };
      }
      const rules = sourceStore.rules.filter((r) => r.eventId === event.id);
      const payload = buildOptimizerPayload(event.id, eventGuests, venue.tables, rules);

      setIsSolving(true);
      try {
        if (isRemoteApiMode) {
          const savedPlan = await apiRequest<SeatingPlan>(`/events/${event.id}/seating/solve`, {
            method: 'POST',
            body: JSON.stringify({
              event_id: payload.event_id,
              guests: payload.guests,
              tables: payload.tables,
              rules: payload.rules,
              warnings: payload.warnings,
              max_time_seconds: 15,
            }),
          });
          setStore((prev) => ({
            ...prev,
            plans: [savedPlan, ...prev.plans.filter((p) => p.id !== savedPlan.id)],
          }));
          setHealth({ reachable: true });
          return { ok: true, data: { plan: savedPlan, warnings: payload.unresolvedNotes } };
        }

        const result = await runOptimizerSolve(payload);
        let savedPlan!: SeatingPlan;
        setStore((prev) => {
          const existingVersions = prev.plans.filter((p) => p.eventId === event.id).length;
          const now = new Date().toISOString();
          savedPlan = {
            id: `plan-${Date.now().toString(36)}`,
            eventId: event.id,
            organizerId: user.id,
            version: existingVersions + 1,
            status:
              result.solverStatus === 'INFEASIBLE' || result.solverStatus === 'MODEL_INVALID'
                ? 'infeasible'
                : 'draft',
            solverStatus: result.solverStatus,
            objectiveScore: result.objectiveScore,
            solveTimeMs: result.solveTimeMs,
            assignments: result.assignments,
            unassignedGuestIds: result.unassignedGuestIds,
            conflicts: result.conflicts,
            summary: result.summary,
            createdAt: now,
            updatedAt: now,
          };
          return savePlanToStore(prev, savedPlan);
        });
        setHealth({ reachable: true });
        return { ok: true, data: { plan: savedPlan, warnings: payload.unresolvedNotes } };
      } catch (err) {
        setHealth({ reachable: false });
        return { ok: false, error: err instanceof Error ? err.message : 'Solver request failed.' };
      } finally {
        setIsSolving(false);
      }
    },
    [user, store],
  );

  const moveGuestToTable = useCallback(
    async (
      event: WeddingEvent,
      eventGuests: EventGuest[],
      plan: SeatingPlan,
      guestId: string,
      targetTableId: string,
    ): Promise<ActionResult<{ violations?: SeatingConflict[] }>> => {
      if (!canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized.' };
      }
      const sourceStore = isRemoteApiMode ? store : loadSeatingStore();
      const venue = sourceStore.venues.find((v) => v.eventId === event.id);
      if (!venue) return { ok: false, error: 'Venue not found.' };

      const rules = sourceStore.rules.filter((r) => r.eventId === event.id);
      const payload = buildOptimizerPayload(event.id, eventGuests, venue.tables, rules);

      const nextAssignments: SeatingAssignment[] = plan.assignments.some((a) => a.guestId === guestId)
        ? plan.assignments.map((a) =>
            a.guestId === guestId ? { ...a, tableId: targetTableId, reasons: ['manual_adjustment'] } : a,
          )
        : [...plan.assignments, { guestId, tableId: targetTableId, reasons: ['manual_adjustment'] }];

      try {
        if (isRemoteApiMode) {
          const validation = await apiRequest<{ valid: boolean; violations: SeatingConflict[] }>(
            `/events/${event.id}/seating/validate`,
            {
              method: 'POST',
              body: JSON.stringify({
                event_id: payload.event_id,
                guests: payload.guests,
                tables: payload.tables,
                rules: payload.rules,
                assignments: nextAssignments.map((a) => ({
                  guest_id: a.guestId,
                  table_id: a.tableId,
                  reasons: a.reasons,
                })),
              }),
            },
          );
          if (!validation.valid) {
            return {
              ok: false,
              error: validation.violations[0]?.message ?? 'Move violates a hard seating constraint.',
              data: { violations: validation.violations },
            };
          }
          const updatedPlan: SeatingPlan = {
            ...plan,
            status: 'draft',
            assignments: nextAssignments,
            unassignedGuestIds: plan.unassignedGuestIds.filter((id) => id !== guestId),
            updatedAt: new Date().toISOString(),
            summary: {
              ...plan.summary,
              assignedCount: nextAssignments.length,
              unassignedCount: Math.max(0, plan.summary.confirmedCount - nextAssignments.length),
              tablesUsed: new Set(nextAssignments.map((a) => a.tableId)).size,
            },
          };
          const saved = await apiRequest<SeatingPlan>(`/events/${event.id}/plans/${plan.id}`, {
            method: 'PUT',
            body: JSON.stringify(updatedPlan),
          });
          setStore((prev) => ({
            ...prev,
            plans: [saved, ...prev.plans.filter((p) => p.id !== saved.id)],
          }));
          return { ok: true };
        }

        const validation = await validateManualMove(payload, nextAssignments);
        if (!validation.valid) {
          return {
            ok: false,
            error: validation.violations[0]?.message ?? 'Move violates a hard seating constraint.',
            data: { violations: validation.violations },
          };
        }
        const now = new Date().toISOString();
        const updatedPlan: SeatingPlan = {
          ...plan,
          status: 'draft',
          assignments: nextAssignments,
          unassignedGuestIds: plan.unassignedGuestIds.filter((id) => id !== guestId),
          updatedAt: now,
          summary: {
            ...plan.summary,
            assignedCount: nextAssignments.length,
            unassignedCount: Math.max(0, plan.summary.confirmedCount - nextAssignments.length),
            tablesUsed: new Set(nextAssignments.map((a) => a.tableId)).size,
          },
        };
        setStore((prev) => savePlanToStore(prev, updatedPlan));
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Validation failed.' };
      }
    },
    [user, store],
  );

  const publishPlan = useCallback(
    async (event: WeddingEvent, planId: string): Promise<ActionResult> => {
      if (!canManageEvent(user, event)) {
        return { ok: false, error: 'Unauthorized.' };
      }
      if (isRemoteApiMode) {
        try {
          const published = await apiRequest<SeatingPlan>(
            `/events/${event.id}/plans/${planId}/publish`,
            { method: 'POST' },
          );
          setStore((prev) => ({
            ...prev,
            plans: prev.plans.map((p) => {
              if (p.eventId !== event.id) return p;
              if (p.id === planId) return published;
              return p.status === 'published' ? { ...p, status: 'draft' } : p;
            }),
          }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to publish seating plan.' };
        }
      }
      const current = loadSeatingStore();
      const plan =
        current.plans.find((p) => p.id === planId && p.eventId === event.id) ??
        store.plans.find((p) => p.id === planId && p.eventId === event.id);
      if (!plan || plan.status === 'infeasible' || plan.assignments.length === 0) {
        return { ok: false, error: 'Only a feasible seating plan with assignments can be published.' };
      }
      setStore((prev) => {
        const hydrated = prev.plans.some((p) => p.id === planId)
          ? prev
          : savePlanToStore(prev, plan);
        return publishPlanInStore(hydrated, event.id, planId);
      });
      return { ok: true };
    },
    [user, store.plans],
  );

  const value = useMemo<SeatingContextValue>(
    () => ({
      store,
      isSolving,
      health,
      getVenue,
      getRules,
      getLatestPlan,
      getPublishedPlan,
      getGuestPublishedTable,
      checkHealth,
      saveVenue,
      createStarterVenue,
      addRule,
      deleteRule,
      solveForEvent,
      moveGuestToTable,
      publishPlan,
    }),
    [
      store,
      isSolving,
      health,
      getVenue,
      getRules,
      getLatestPlan,
      getPublishedPlan,
      getGuestPublishedTable,
      checkHealth,
      saveVenue,
      createStarterVenue,
      addRule,
      deleteRule,
      solveForEvent,
      moveGuestToTable,
      publishPlan,
    ],
  );

  return <SeatingContext.Provider value={value}>{children}</SeatingContext.Provider>;
};

export function useSeating(): SeatingContextValue {
  const ctx = useContext(SeatingContext);
  if (!ctx) {
    throw new Error('useSeating must be used inside SeatingProvider');
  }
  return ctx;
}
