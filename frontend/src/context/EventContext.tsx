import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isRemoteApiMode } from '../config/env';
import { apiRequest } from '../services/apiClient';
import {
  createEventRecord,
  deleteScheduleItemRecord,
  loadEventStore,
  resetDemoEventStore,
  setEventStatusRecord,
  updateEventRecord,
  upsertScheduleItemRecord,
} from '../services/eventService';
import { canViewEvent } from '../services/permissions';
import type {
  EventFormInput,
  ScheduleFormInput,
  ScheduleItem,
  WeddingEvent,
  WeddingGroup,
} from '../types/domain';
import { formatDisplayDate, formatTimeRange } from '../utils/countdown';
import { useAuth } from './AuthContext';

interface ActionResult {
  ok: boolean;
  error?: string;
  eventId?: string;
}

interface EventContextValue {
  weddings: WeddingGroup[];
  events: WeddingEvent[];
  archivedEvents: WeddingEvent[];
  selectedEvent: WeddingEvent | null;
  selectedEventId: string | null;
  isEmptyDemo: boolean;
  isBusy: boolean;
  selectEvent: (eventId: string) => void;
  toggleEmptyDemo: () => void;
  createEvent: (input: EventFormInput) => Promise<ActionResult>;
  updateEvent: (eventId: string, input: EventFormInput) => Promise<ActionResult>;
  archiveEvent: (eventId: string) => Promise<ActionResult>;
  restoreEvent: (eventId: string) => Promise<ActionResult>;
  saveScheduleItem: (eventId: string, input: ScheduleFormInput, itemId?: string) => Promise<ActionResult>;
  removeScheduleItem: (eventId: string, itemId: string) => Promise<ActionResult>;
  resetDemoData: () => Promise<void>;
}

const EventContext = createContext<EventContextValue | undefined>(undefined);
const SELECTED_EVENT_KEY = 'shaadi_phase2_selected_event';

function readSelectedId(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_EVENT_KEY);
  } catch {
    return null;
  }
}

export const EventProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [store, setStore] = useState(() =>
    isRemoteApiMode ? { weddings: [] as WeddingGroup[], events: [] as WeddingEvent[] } : loadEventStore(),
  );
  const [isEmptyDemo, setIsEmptyDemo] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(readSelectedId);

  const refreshFromAws = useCallback(async () => {
    if (!isRemoteApiMode || !user) return;
    setIsBusy(true);
    try {
      const [weddings, rawEvents] = await Promise.all([
        apiRequest<WeddingGroup[]>('/weddings'),
        apiRequest<WeddingEvent[]>('/events'),
      ]);
      // Backend records omit frontend-only demo snapshots (e.g. guestView/stats); keep arrays safe without inventing counts.
      const events: WeddingEvent[] = rawEvents.map((evt) => ({
        ...evt,
        schedule: Array.isArray(evt.schedule) ? evt.schedule : [],
        announcements: Array.isArray(evt.announcements) ? evt.announcements : [],
        invitedGuestIds: Array.isArray(evt.invitedGuestIds) ? evt.invitedGuestIds : [],
        recentActivity: Array.isArray(evt.recentActivity) ? evt.recentActivity : [],
      }));
      setStore({ weddings, events });
    } catch {
      setStore({ weddings: [], events: [] });
    } finally {
      setIsBusy(false);
    }
  }, [user]);

  useEffect(() => {
    if (!isRemoteApiMode) return;
    if (!user) {
      setStore({ weddings: [], events: [] });
      return;
    }
    void refreshFromAws();
  }, [user, refreshFromAws]);

  const authorizedEvents = useMemo(() => {
    if (isEmptyDemo || !user) return [];
    if (isRemoteApiMode) return store.events; // Server already enforces RBAC / ownership.
    return store.events.filter((evt) => canViewEvent(user, evt));
  }, [isEmptyDemo, store.events, user]);

  const events = useMemo(
    () => authorizedEvents.filter((evt) => evt.status === 'active'),
    [authorizedEvents],
  );

  const archivedEvents = useMemo(
    () => (user?.role === 'organizer' ? authorizedEvents.filter((evt) => evt.status === 'archived') : []),
    [authorizedEvents, user],
  );

  const weddings = useMemo(() => {
    if (isEmptyDemo || !user) return [];
    if (isRemoteApiMode && user.role === 'organizer') return store.weddings;
    if (user.role === 'organizer') {
      return store.weddings.filter((w) => w.organizerId === user.id);
    }
    const allowedWeddingIds = new Set(events.map((e) => e.weddingId));
    return store.weddings.filter((w) => allowedWeddingIds.has(w.id));
  }, [isEmptyDemo, store.weddings, events, user]);

  const selectedEvent = useMemo(() => {
    if (events.length === 0) return null;
    return events.find((e) => e.id === selectedEventId) ?? events[0] ?? null;
  }, [events, selectedEventId]);

  const selectEvent = useCallback((eventId: string) => {
    setSelectedEventId(eventId);
    try {
      window.localStorage.setItem(SELECTED_EVENT_KEY, eventId);
    } catch {
      // Ignore storage error.
    }
  }, []);

  const toggleEmptyDemo = useCallback(() => {
    setIsEmptyDemo((prev) => !prev);
  }, []);

  const createEvent = useCallback(
    async (input: EventFormInput): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      setIsBusy(true);
      try {
        if (isRemoteApiMode) {
          const created = await apiRequest<WeddingEvent>('/events', {
            method: 'POST',
            body: JSON.stringify({
              ...input,
              displayDate: formatDisplayDate(input.dateISO),
              timeRange: formatTimeRange(input.startTime, input.endTime),
              rsvpDeadline: formatDisplayDate(input.rsvpDeadlineISO),
              organizerContact: {
                name: user.fullName,
                role: user.hostRoleTitle || 'Wedding Organizer',
                organization: user.organization,
                email: user.email,
                phone: user.phone || 'Not provided',
              },
              announcements: [],
              invitedGuestIds: [],
              stats: {
                totalInvited: 0,
                confirmed: 0,
                pending: 0,
                declined: 0,
                totalTables: 0,
                totalCapacity: input.expectedCapacity,
                accessibleRequired: 0,
                accessibleAvailable: 0,
                warmTablesAvailable: 0,
                unassignedConfirmed: 0,
                seatingStatus: 'not_generated',
              },
              recentActivity: [],
              guestView: {
                invitationStatus: 'sent',
                rsvpStatus: 'pending',
                attendingCount: 0,
                maxAllowedGuests: 0,
                householdMembers: [],
                assignedTable: null,
              },
            }),
          });
          await refreshFromAws();
          selectEvent(created.id);
          return { ok: true, eventId: created.id };
        }
        const res = await createEventRecord(user, store, input);
        setStore(res.state);
        setIsEmptyDemo(false);
        selectEvent(res.createdEvent.id);
        return { ok: true, eventId: res.createdEvent.id };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to create event.' };
      } finally {
        setIsBusy(false);
      }
    },
    [user, store, selectEvent, refreshFromAws],
  );

  const updateEvent = useCallback(
    async (eventId: string, input: EventFormInput): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      setIsBusy(true);
      try {
        if (isRemoteApiMode) {
          await apiRequest<WeddingEvent>(`/events/${eventId}`, {
            method: 'PUT',
            body: JSON.stringify({
              ...input,
              displayDate: formatDisplayDate(input.dateISO),
              timeRange: formatTimeRange(input.startTime, input.endTime),
              rsvpDeadline: formatDisplayDate(input.rsvpDeadlineISO),
            }),
          });
          await refreshFromAws();
          return { ok: true, eventId };
        }
        const res = await updateEventRecord(user, store, eventId, input);
        setStore(res.state);
        return { ok: true, eventId };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to update event.' };
      } finally {
        setIsBusy(false);
      }
    },
    [user, store, refreshFromAws],
  );

  const archiveEvent = useCallback(
    async (eventId: string): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      setIsBusy(true);
      try {
        if (isRemoteApiMode) {
          await apiRequest(`/events/${eventId}/archive`, { method: 'POST' });
          await refreshFromAws();
          return { ok: true };
        }
        const next = await setEventStatusRecord(user, store, eventId, 'archived');
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to archive event.' };
      } finally {
        setIsBusy(false);
      }
    },
    [user, store, refreshFromAws],
  );

  const restoreEvent = useCallback(
    async (eventId: string): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      setIsBusy(true);
      try {
        if (isRemoteApiMode) {
          await apiRequest(`/events/${eventId}/restore`, { method: 'POST' });
          await refreshFromAws();
          selectEvent(eventId);
          return { ok: true };
        }
        const next = await setEventStatusRecord(user, store, eventId, 'active');
        setStore(next);
        selectEvent(eventId);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to restore event.' };
      } finally {
        setIsBusy(false);
      }
    },
    [user, store, selectEvent, refreshFromAws],
  );

  const saveScheduleItem = useCallback(
    async (eventId: string, input: ScheduleFormInput, itemId?: string): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      setIsBusy(true);
      try {
        if (isRemoteApiMode) {
          const sid = itemId ?? `sch-${Date.now().toString(36)}`;
          const slot: ScheduleItem = {
            id: sid,
            dateISO: input.dateISO,
            startTime: input.startTime,
            endTime: input.endTime,
            timeRange: formatTimeRange(input.startTime, input.endTime),
            title: input.title.trim(),
            location: input.location.trim(),
            description: input.description.trim() || undefined,
          };
          await apiRequest(`/events/${eventId}/schedule/${sid}`, {
            method: 'PUT',
            body: JSON.stringify(slot),
          });
          await refreshFromAws();
          return { ok: true };
        }
        const next = await upsertScheduleItemRecord(user, store, eventId, input, itemId);
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to save activity.' };
      } finally {
        setIsBusy(false);
      }
    },
    [user, store, refreshFromAws],
  );

  const removeScheduleItem = useCallback(
    async (eventId: string, itemId: string): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      setIsBusy(true);
      try {
        if (isRemoteApiMode) {
          await apiRequest(`/events/${eventId}/schedule/${itemId}`, { method: 'DELETE' });
          await refreshFromAws();
          return { ok: true };
        }
        const next = await deleteScheduleItemRecord(user, store, eventId, itemId);
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to delete activity.' };
      } finally {
        setIsBusy(false);
      }
    },
    [user, store, refreshFromAws],
  );

  const resetDemoData = useCallback(async () => {
    if (isRemoteApiMode) {
      await refreshFromAws();
      return;
    }
    setIsBusy(true);
    try {
      const fresh = await resetDemoEventStore();
      setStore(fresh);
      setIsEmptyDemo(false);
      if (fresh.events[0]) selectEvent(fresh.events[0].id);
    } finally {
      setIsBusy(false);
    }
  }, [selectEvent, refreshFromAws]);

  const value = useMemo<EventContextValue>(
    () => ({
      weddings,
      events,
      archivedEvents,
      selectedEvent,
      selectedEventId: selectedEvent?.id ?? null,
      isEmptyDemo,
      isBusy,
      selectEvent,
      toggleEmptyDemo,
      createEvent,
      updateEvent,
      archiveEvent,
      restoreEvent,
      saveScheduleItem,
      removeScheduleItem,
      resetDemoData,
    }),
    [
      weddings,
      events,
      archivedEvents,
      selectedEvent,
      isEmptyDemo,
      isBusy,
      selectEvent,
      toggleEmptyDemo,
      createEvent,
      updateEvent,
      archiveEvent,
      restoreEvent,
      saveScheduleItem,
      removeScheduleItem,
      resetDemoData,
    ],
  );

  return <EventContext.Provider value={value}>{children}</EventContext.Provider>;
};

export function useEvents(): EventContextValue {
  const ctx = useContext(EventContext);
  if (!ctx) {
    throw new Error('useEvents must be used inside EventProvider');
  }
  return ctx;
}
