import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isRemoteApiMode } from '../config/env';
import { apiRequest } from '../services/apiClient';
import {
  computeRsvpStats,
  createGuestRecord,
  createHouseholdRecord,
  deleteGuestRecord,
  ensureInvitationHashes,
  generateHouseholdInvitation,
  importGuestsFromCsvRows,
  loadGuestStoreSync,
  resetDemoGuestStore,
  revokeHouseholdInvitation,
  sendSimulatedReminder,
  submitHouseholdRsvp,
  updateGuestRecord,
  validateInvitationByToken,
  type InviteValidationResult,
} from '../services/guestService';
import type { ParsedCsvGuestRow } from '../services/csvUtils';
import type {
  ComputedRsvpStats,
  EventGuest,
  GuestDataStore,
  GuestFormInput,
  Household,
  HouseholdFormInput,
  Invitation,
  NotificationRecord,
  RsvpMemberResponse,
  RsvpSubmission,
  WeddingEvent,
} from '../types/domain';
import { useAuth } from './AuthContext';
import { useEvents } from './EventContext';

interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

interface GuestContextValue {
  isReady: boolean;
  store: GuestDataStore;
  getEventHouseholds: (eventId: string) => Household[];
  getEventGuests: (eventId: string) => EventGuest[];
  getEventInvitations: (eventId: string) => Invitation[];
  getEventNotifications: (eventId: string) => NotificationRecord[];
  getEventStats: (eventId: string) => ComputedRsvpStats;
  getGuestHouseholdForEvent: (eventId: string, guestEmail: string) => {
    household: Household;
    members: EventGuest[];
    invitation: Invitation | null;
  } | null;
  createHousehold: (event: WeddingEvent, input: HouseholdFormInput) => Promise<ActionResult<Household>>;
  createGuest: (event: WeddingEvent, input: GuestFormInput) => Promise<ActionResult<EventGuest>>;
  updateGuest: (event: WeddingEvent, guestId: string, input: GuestFormInput) => Promise<ActionResult>;
  deleteGuest: (event: WeddingEvent, guestId: string) => Promise<ActionResult>;
  importCsvRows: (
    event: WeddingEvent,
    rows: ParsedCsvGuestRow[],
    skipDuplicates: boolean,
  ) => Promise<ActionResult<{ importedCount: number; skippedCount: number }>>;
  generateInvitation: (event: WeddingEvent, householdId: string) => Promise<ActionResult<{ invitation: Invitation; rawToken: string }>>;
  revokeInvitation: (event: WeddingEvent, invitationId: string) => Promise<ActionResult>;
  sendReminder: (
    event: WeddingEvent,
    householdId: string,
    type?: 'invitation_reminder' | 'deadline_approaching',
  ) => Promise<ActionResult>;
  validateToken: (rawToken: string, allActiveEvents: WeddingEvent[]) => Promise<InviteValidationResult>;
  submitRsvp: (
    event: WeddingEvent,
    householdId: string,
    submittedByName: string,
    responses: RsvpMemberResponse[],
    invitationId?: string,
  ) => Promise<ActionResult>;
  resetDemoGuests: () => Promise<void>;
}

const EMPTY_STORE: GuestDataStore = {
  households: [],
  guests: [],
  invitations: [],
  rsvpSubmissions: [],
  notifications: [],
};

const GuestContext = createContext<GuestContextValue | undefined>(undefined);

export const GuestProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { selectedEventId } = useEvents();
  const [store, setStore] = useState<GuestDataStore>(() =>
    isRemoteApiMode ? EMPTY_STORE : loadGuestStoreSync(),
  );
  const [isReady, setIsReady] = useState(!isRemoteApiMode);
  const inviteTokenByIdRef = useRef<Map<string, string>>(new Map());

  // Local mode: hash seeded demo invitation tokens once using Web Crypto SHA-256.
  useEffect(() => {
    if (isRemoteApiMode) return;
    let active = true;
    ensureInvitationHashes(loadGuestStoreSync()).then((hashed) => {
      if (active) {
        setStore(hashed);
        setIsReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshAwsForEvent = useCallback(
    async (eventId: string) => {
      if (!isRemoteApiMode || !user || !eventId) return;
      try {
        if (user.role === 'organizer') {
          const [households, guests, invitations, rsvps, notifications] = await Promise.all([
            apiRequest<Household[]>(`/events/${eventId}/households`),
            apiRequest<EventGuest[]>(`/events/${eventId}/guests`),
            apiRequest<Invitation[]>(`/events/${eventId}/invitations`),
            apiRequest<RsvpSubmission[]>(`/events/${eventId}/rsvps`),
            apiRequest<NotificationRecord[]>(`/events/${eventId}/notifications`),
          ]);
          setStore((prev) => ({
            households: [...prev.households.filter((h) => h.eventId !== eventId), ...households],
            guests: [...prev.guests.filter((g) => g.eventId !== eventId), ...guests],
            invitations: [...prev.invitations.filter((i) => i.eventId !== eventId), ...invitations],
            rsvpSubmissions: [...prev.rsvpSubmissions.filter((s) => s.eventId !== eventId), ...rsvps],
            notifications: [...prev.notifications.filter((n) => n.eventId !== eventId), ...notifications],
          }));
        } else {
          const bundle = await apiRequest<{
            household: Household;
            members: EventGuest[];
            invitation: Invitation | null;
          } | null>(`/events/${eventId}/my-household`);
          setStore((prev) => ({
            ...prev,
            households: [
              ...prev.households.filter((h) => h.eventId !== eventId),
              ...(bundle ? [bundle.household] : []),
            ],
            guests: [
              ...prev.guests.filter((g) => g.eventId !== eventId),
              ...(bundle ? bundle.members : []),
            ],
            invitations: [
              ...prev.invitations.filter((i) => i.eventId !== eventId),
              ...(bundle?.invitation ? [bundle.invitation] : []),
            ],
          }));
        }
      } catch {
        // Keep existing state safely on transient error
      } finally {
        setIsReady(true);
      }
    },
    [user],
  );

  useEffect(() => {
    if (!isRemoteApiMode) return;
    if (!user || !selectedEventId) {
      setStore(EMPTY_STORE);
      setIsReady(true);
      return;
    }
    void refreshAwsForEvent(selectedEventId);
  }, [user, selectedEventId, refreshAwsForEvent]);

  const getEventHouseholds = useCallback(
    (eventId: string) => {
      if (!user || user.role !== 'organizer') return [];
      return store.households.filter((h) => h.eventId === eventId && (isRemoteApiMode || h.organizerId === user.id));
    },
    [store.households, user],
  );

  const getEventGuests = useCallback(
    (eventId: string) => {
      if (!user || user.role !== 'organizer') return [];
      return store.guests.filter((g) => g.eventId === eventId && (isRemoteApiMode || g.organizerId === user.id));
    },
    [store.guests, user],
  );

  const getEventInvitations = useCallback(
    (eventId: string) => {
      if (!user || user.role !== 'organizer') return [];
      return store.invitations
        .filter((i) => i.eventId === eventId && (isRemoteApiMode || i.organizerId === user.id))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    [store.invitations, user],
  );

  const getEventNotifications = useCallback(
    (eventId: string) => {
      if (!user || user.role !== 'organizer') return [];
      return store.notifications
        .filter((n) => n.eventId === eventId && (isRemoteApiMode || n.organizerId === user.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    [store.notifications, user],
  );

  const getEventStats = useCallback(
    (eventId: string) => computeRsvpStats(eventId, store),
    [store],
  );

  // Strict household isolation for signed-in guests.
  const getGuestHouseholdForEvent = useCallback(
    (eventId: string, guestEmail: string) => {
      const cleanEmail = guestEmail.trim().toLowerCase();
      if (!cleanEmail) return null;
      const myRecord = store.guests.find(
        (g) => g.eventId === eventId && g.email?.trim().toLowerCase() === cleanEmail,
      );
      if (!myRecord) return null;
      const household = store.households.find(
        (h) => h.id === myRecord.householdId && h.eventId === eventId,
      );
      if (!household) return null;
      const members = store.guests.filter(
        (g) => g.householdId === household.id && g.eventId === eventId,
      );
      const invitation =
        store.invitations
          .filter((i) => i.householdId === household.id && i.eventId === eventId && i.status !== 'revoked')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
      return { household, members, invitation };
    },
    [store],
  );

  const createHousehold = useCallback(
    async (event: WeddingEvent, input: HouseholdFormInput): Promise<ActionResult<Household>> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        try {
          const payload = {
            id: `hh-${Date.now().toString(36)}`,
            name: input.name.trim(),
            maxAllowedGuests: input.maxAllowedGuests,
            notes: input.notes.trim() || undefined,
          };
          const saved = await apiRequest<Household>(`/events/${event.id}/households`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setStore((prev) => ({
            ...prev,
            households: [saved, ...prev.households.filter((h) => h.id !== saved.id)],
          }));
          return { ok: true, data: saved };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to create household.' };
        }
      }
      try {
        const res = createHouseholdRecord(user, event, store, input);
        setStore(res.store);
        return { ok: true, data: res.household };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to create household.' };
      }
    },
    [user, store],
  );

  const createGuest = useCallback(
    async (event: WeddingEvent, input: GuestFormInput): Promise<ActionResult<EventGuest>> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        try {
          const now = new Date().toISOString();
          let householdId = input.householdId;
          if (householdId === '__new__') {
            const hhName = input.newHouseholdName?.trim();
            if (!hhName) {
              return { ok: false, error: 'Enter a household name.' };
            }
            const createdHh = await apiRequest<Household>(`/events/${event.id}/households`, {
              method: 'POST',
              body: JSON.stringify({
                id: `hh-${Date.now().toString(36)}`,
                name: hhName,
                maxAllowedGuests: 4,
              }),
            });
            householdId = createdHh.id;
            setStore((prev) => ({
              ...prev,
              households: [createdHh, ...prev.households.filter((h) => h.id !== createdHh.id)],
            }));
          }
          const guestPayload: EventGuest = {
            id: `gst-${Date.now().toString(36)}`,
            eventId: event.id,
            organizerId: user.id,
            householdId,
            fullName: input.fullName.trim(),
            email: input.email.trim().toLowerCase() || undefined,
            phone: input.phone.trim() || undefined,
            relationship: input.relationship,
            category: input.category,
            isRepresentative: input.isRepresentative,
            invitationStatus: 'draft',
            rsvpStatus: 'pending',
            preferences: input.preferences,
            accessibility: input.accessibility,
            createdAt: now,
            updatedAt: now,
          };
          const saved = await apiRequest<EventGuest>(`/events/${event.id}/guests`, {
            method: 'POST',
            body: JSON.stringify(guestPayload),
          });
          setStore((prev) => ({
            ...prev,
            guests: [saved, ...prev.guests.filter((g) => g.id !== saved.id)],
          }));
          return { ok: true, data: saved };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to add guest.' };
        }
      }
      try {
        const res = createGuestRecord(user, event, store, input);
        setStore(res.store);
        return { ok: true, data: res.guest };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to add guest.' };
      }
    },
    [user, store],
  );

  const updateGuest = useCallback(
    async (event: WeddingEvent, guestId: string, input: GuestFormInput): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        const existing = store.guests.find((g) => g.id === guestId);
        if (!existing) return { ok: false, error: 'Guest not found.' };
        try {
          const payload: EventGuest = {
            ...existing,
            fullName: input.fullName.trim(),
            email: input.email.trim().toLowerCase() || undefined,
            phone: input.phone.trim() || undefined,
            householdId: input.householdId,
            relationship: input.relationship,
            category: input.category,
            isRepresentative: input.isRepresentative,
            preferences: input.preferences,
            accessibility: input.accessibility,
            updatedAt: new Date().toISOString(),
          };
          const saved = await apiRequest<EventGuest>(`/events/${event.id}/guests/${guestId}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          setStore((prev) => ({
            ...prev,
            guests: prev.guests.map((g) => (g.id === guestId ? saved : g)),
          }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to update guest.' };
        }
      }
      try {
        const next = updateGuestRecord(user, event, store, guestId, input);
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to update guest.' };
      }
    },
    [user, store],
  );

  const deleteGuest = useCallback(
    async (event: WeddingEvent, guestId: string): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        try {
          await apiRequest(`/events/${event.id}/guests/${guestId}`, { method: 'DELETE' });
          setStore((prev) => ({ ...prev, guests: prev.guests.filter((g) => g.id !== guestId) }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to remove guest.' };
        }
      }
      try {
        const next = deleteGuestRecord(user, event, store, guestId);
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to remove guest.' };
      }
    },
    [user, store],
  );

  const importCsvRows = useCallback(
    async (
      event: WeddingEvent,
      rows: ParsedCsvGuestRow[],
      skipDuplicates: boolean,
    ): Promise<ActionResult<{ importedCount: number; skippedCount: number }>> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      try {
        const res = importGuestsFromCsvRows(user, event, store, rows, skipDuplicates);
        if (isRemoteApiMode) {
          const existingHhIds = new Set(store.households.map((h) => h.id));
          const existingGIds = new Set(store.guests.map((g) => g.id));
          const newHouseholds = res.store.households.filter((h) => !existingHhIds.has(h.id));
          const newGuests = res.store.guests.filter((g) => !existingGIds.has(g.id));
          const savedHouseholds: Household[] = [];
          const savedGuests: EventGuest[] = [];
          try {
            for (const hh of newHouseholds) {
              const saved = await apiRequest<Household>(`/events/${event.id}/households`, {
                method: 'POST',
                body: JSON.stringify(hh),
              });
              savedHouseholds.push(saved);
            }
            for (const g of newGuests) {
              const saved = await apiRequest<EventGuest>(`/events/${event.id}/guests`, {
                method: 'POST',
                body: JSON.stringify(g),
              });
              savedGuests.push(saved);
            }
          } catch (err) {
            await refreshAwsForEvent(event.id);
            const detail = err instanceof Error ? err.message : 'CSV import failed.';
            const partial = savedGuests.length > 0 ? ` (${savedGuests.length} guest(s) saved before failure.)` : '';
            return { ok: false, error: `${detail}${partial}` };
          }
          await refreshAwsForEvent(event.id);
          return {
            ok: true,
            data: { importedCount: savedGuests.length, skippedCount: res.skippedCount },
          };
        }
        setStore(res.store);
        return {
          ok: true,
          data: { importedCount: res.importedCount, skippedCount: res.skippedCount },
        };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'CSV import failed.' };
      }
    },
    [user, store, refreshAwsForEvent],
  );

  const generateInvitation = useCallback(
    async (
      event: WeddingEvent,
      householdId: string,
    ): Promise<ActionResult<{ invitation: Invitation; rawToken: string }>> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        try {
          const res = await apiRequest<{ invitation: Invitation; rawToken: string }>(
            `/events/${event.id}/invitations`,
            { method: 'POST', body: JSON.stringify({ householdId }) },
          );
          await refreshAwsForEvent(event.id);
          return {
            ok: true,
            data: {
              invitation: { ...res.invitation, devRawToken: res.rawToken },
              rawToken: res.rawToken,
            },
          };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to generate invitation.' };
        }
      }
      try {
        const res = await generateHouseholdInvitation(user, event, store, householdId);
        setStore(res.store);
        return { ok: true, data: { invitation: res.invitation, rawToken: res.rawToken } };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to generate invitation.' };
      }
    },
    [user, store, refreshAwsForEvent],
  );

  const revokeInvitation = useCallback(
    async (event: WeddingEvent, invitationId: string): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        try {
          const updated = await apiRequest<Invitation>(
            `/events/${event.id}/invitations/${invitationId}/revoke`,
            { method: 'POST' },
          );
          setStore((prev) => ({
            ...prev,
            invitations: prev.invitations.map((i) =>
              i.id === invitationId ? { ...updated, devRawToken: undefined } : i,
            ),
          }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to revoke invitation.' };
        }
      }
      try {
        const next = revokeHouseholdInvitation(user, event, store, invitationId);
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to revoke invitation.' };
      }
    },
    [user, store],
  );

  const sendReminder = useCallback(
    async (
      event: WeddingEvent,
      householdId: string,
      type: 'invitation_reminder' | 'deadline_approaching' = 'invitation_reminder',
    ): Promise<ActionResult> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (isRemoteApiMode) {
        try {
          const saved = await apiRequest<NotificationRecord>(`/events/${event.id}/reminders`, {
            method: 'POST',
            body: JSON.stringify({ householdId, type }),
          });
          setStore((prev) => ({
            ...prev,
            notifications: [saved, ...prev.notifications.filter((n) => n.id !== saved.id)],
          }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Unable to record reminder.' };
        }
      }
      try {
        const next = sendSimulatedReminder(user, event, store, householdId, type);
        setStore(next);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to record reminder.' };
      }
    },
    [user, store],
  );

  const validateToken = useCallback(
    async (rawToken: string, allActiveEvents: WeddingEvent[]): Promise<InviteValidationResult> => {
      if (isRemoteApiMode) {
        try {
          const data = await apiRequest<{
            valid: true;
            event: WeddingEvent;
            household: Household;
            members: EventGuest[];
            invitation: Invitation;
            deadlinePassed: boolean;
          }>(`/public/invitations/${encodeURIComponent(rawToken)}`, { method: 'GET' }, false);
          inviteTokenByIdRef.current.set(data.invitation.id, rawToken);
          return data;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'This invitation link is invalid or unavailable.';
          return {
            valid: false,
            reason: msg.toLowerCase().includes('revoked')
              ? 'revoked'
              : msg.toLowerCase().includes('expired')
                ? 'expired'
                : 'not_found',
            message: msg,
          };
        }
      }
      const readyStore = await ensureInvitationHashes(store);
      return validateInvitationByToken(rawToken, readyStore, allActiveEvents);
    },
    [store],
  );

  const submitRsvp = useCallback(
    async (
      event: WeddingEvent,
      householdId: string,
      submittedByName: string,
      responses: RsvpMemberResponse[],
      invitationId?: string,
    ): Promise<ActionResult> => {
      if (isRemoteApiMode) {
        const rawToken = invitationId ? inviteTokenByIdRef.current.get(invitationId) : undefined;
        const path = rawToken
          ? `/public/invitations/${encodeURIComponent(rawToken)}/rsvp`
          : `/events/${event.id}/my-rsvp`;
        const includeAuth = !rawToken;
        try {
          await apiRequest(
            path,
            { method: 'POST', body: JSON.stringify({ submittedByName, memberResponses: responses }) },
            includeAuth,
          );
          if (user) {
            await refreshAwsForEvent(event.id);
          }
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Could not submit RSVP.' };
        }
      }
      try {
        const res = submitHouseholdRsvp(store, event, householdId, submittedByName, responses, invitationId);
        setStore(res.store);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not submit RSVP.' };
      }
    },
    [store, user, refreshAwsForEvent],
  );

  const resetDemoGuests = useCallback(async () => {
    if (isRemoteApiMode) {
      if (selectedEventId) await refreshAwsForEvent(selectedEventId);
      return;
    }
    const fresh = await resetDemoGuestStore();
    setStore(fresh);
  }, [selectedEventId, refreshAwsForEvent]);

  const value = useMemo<GuestContextValue>(
    () => ({
      isReady,
      store,
      getEventHouseholds,
      getEventGuests,
      getEventInvitations,
      getEventNotifications,
      getEventStats,
      getGuestHouseholdForEvent,
      createHousehold,
      createGuest,
      updateGuest,
      deleteGuest,
      importCsvRows,
      generateInvitation,
      revokeInvitation,
      sendReminder,
      validateToken,
      submitRsvp,
      resetDemoGuests,
    }),
    [
      isReady,
      store,
      getEventHouseholds,
      getEventGuests,
      getEventInvitations,
      getEventNotifications,
      getEventStats,
      getGuestHouseholdForEvent,
      createHousehold,
      createGuest,
      updateGuest,
      deleteGuest,
      importCsvRows,
      generateInvitation,
      revokeInvitation,
      sendReminder,
      validateToken,
      submitRsvp,
      resetDemoGuests,
    ],
  );

  return <GuestContext.Provider value={value}>{children}</GuestContext.Provider>;
};

export function useGuests(): GuestContextValue {
  const ctx = useContext(GuestContext);
  if (!ctx) {
    throw new Error('useGuests must be used inside GuestProvider');
  }
  return ctx;
}
