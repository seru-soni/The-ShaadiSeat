import {
  DEMO_GUESTS,
  DEMO_HOUSEHOLDS,
  DEMO_INVITATIONS,
  DEMO_NOTIFICATIONS,
  DEMO_RSVP_SUBMISSIONS,
  EMPTY_ACCESSIBILITY,
  EMPTY_PREFS,
} from '../data/guestSeedData';
import type {
  ComputedRsvpStats,
  EventGuest,
  GuestDataStore,
  GuestFormInput,
  Household,
  HouseholdFormInput,
  Invitation,
  InvitationStatus,
  NotificationRecord,
  NotificationType,
  RsvpMemberResponse,
  RsvpSubmission,
  User,
  WeddingEvent,
} from '../types/domain';
import { generateInvitationToken, hashInvitationToken } from './cryptoUtils';
import type { ParsedCsvGuestRow } from './csvUtils';
import { canManageGuests, isPastRsvpDeadline } from './permissions';

/**
 * Development-only localStorage persistence adapter for Phase 3.
 * Real DynamoDB tables + SES email delivery replace this layer in Phase 6.
 */
const STORE_KEY = 'shaadi_phase3_dev_guests_v1';

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function readRawStore(): GuestDataStore | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as GuestDataStore;
  } catch {
    return null;
  }
}

export function saveGuestStore(store: GuestDataStore): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // Gracefully ignore storage quota issues in dev browser mode.
  }
}

export function loadGuestStoreSync(): GuestDataStore {
  const existing = readRawStore();
  if (existing && Array.isArray(existing.guests) && Array.isArray(existing.households)) {
    return existing;
  }
  return {
    households: DEMO_HOUSEHOLDS,
    guests: DEMO_GUESTS,
    invitations: DEMO_INVITATIONS,
    rsvpSubmissions: DEMO_RSVP_SUBMISSIONS,
    notifications: DEMO_NOTIFICATIONS,
  };
}

/** Ensure every seeded invitation has a real SHA-256 tokenHash on bootstrap. */
export async function ensureInvitationHashes(store: GuestDataStore): Promise<GuestDataStore> {
  let changed = false;
  const invitations = await Promise.all(
    store.invitations.map(async (inv) => {
      if (!inv.tokenHash && inv.devRawToken) {
        changed = true;
        return { ...inv, tokenHash: await hashInvitationToken(inv.devRawToken) };
      }
      return inv;
    }),
  );
  if (!changed) return store;
  const next = { ...store, invitations };
  saveGuestStore(next);
  return next;
}

export async function resetDemoGuestStore(): Promise<GuestDataStore> {
  const fresh: GuestDataStore = {
    households: DEMO_HOUSEHOLDS,
    guests: DEMO_GUESTS,
    invitations: DEMO_INVITATIONS,
    rsvpSubmissions: DEMO_RSVP_SUBMISSIONS,
    notifications: DEMO_NOTIFICATIONS,
  };
  const hashed = await ensureInvitationHashes(fresh);
  saveGuestStore(hashed);
  return hashed;
}

export function getEffectiveInvitationStatus(inv: Invitation, nowDate: Date = new Date()): InvitationStatus {
  if (inv.status === 'revoked') return 'revoked';
  if (inv.status === 'accepted') return 'accepted';
  if (inv.expiresAt && new Date(inv.expiresAt).getTime() < nowDate.getTime()) {
    return 'expired';
  }
  return inv.status;
}

function makeNotification(
  eventId: string,
  organizerId: string,
  type: NotificationType,
  title: string,
  message: string,
  householdId?: string,
): NotificationRecord {
  return {
    id: genId('ntf'),
    eventId,
    organizerId,
    householdId,
    type,
    title,
    message,
    deliveryChannel: 'simulated_dev',
    createdAt: new Date().toISOString(),
  };
}

export function computeRsvpStats(
  eventId: string,
  store: GuestDataStore,
): ComputedRsvpStats {
  const guests = store.guests.filter((g) => g.eventId === eventId);
  const households = store.households.filter((h) => h.eventId === eventId);
  const submissions = store.rsvpSubmissions
    .filter((s) => s.eventId === eventId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  let confirmed = 0;
  let pending = 0;
  let declined = 0;
  let wheelchairCount = 0;
  let limitedMobilityCount = 0;
  let caregiverCount = 0;
  let warmPreferredCount = 0;
  let nearStageCount = 0;
  let quietPreferredCount = 0;
  let familyTogetherCount = 0;

  for (const g of guests) {
    if (g.rsvpStatus === 'confirmed') confirmed += 1;
    else if (g.rsvpStatus === 'declined') declined += 1;
    else pending += 1;

    if (g.rsvpStatus !== 'declined') {
      if (g.accessibility.wheelchairAccessible) wheelchairCount += 1;
      if (g.accessibility.limitedMobility) limitedMobilityCount += 1;
      if (g.accessibility.requiresCaregiver) caregiverCount += 1;
      if (g.preferences.preferWarmSheltered) warmPreferredCount += 1;
      if (g.preferences.preferNearStage) nearStageCount += 1;
      if (g.preferences.preferQuieterArea) quietPreferredCount += 1;
      if (g.preferences.sitWithFamily) familyTogetherCount += 1;
    }
  }

  let pendingHouseholds = 0;
  let respondedHouseholds = 0;
  for (const h of households) {
    const members = guests.filter((g) => g.householdId === h.id);
    if (members.length === 0) {
      pendingHouseholds += 1;
    } else if (members.some((m) => m.rsvpStatus === 'pending')) {
      pendingHouseholds += 1;
    } else {
      respondedHouseholds += 1;
    }
  }

  return {
    totalInvited: guests.length,
    confirmed,
    pending,
    declined,
    totalHouseholds: households.length,
    pendingHouseholds,
    respondedHouseholds,
    wheelchairCount,
    limitedMobilityCount,
    caregiverCount,
    warmPreferredCount,
    nearStageCount,
    quietPreferredCount,
    familyTogetherCount,
    recentSubmissions: submissions.slice(0, 8),
  };
}

export function createHouseholdRecord(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  input: HouseholdFormInput,
): { store: GuestDataStore; household: Household } {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can create households.');
  }
  const now = new Date().toISOString();
  const household: Household = {
    id: genId('hh'),
    eventId: event.id,
    organizerId: actor.id,
    name: input.name.trim(),
    maxAllowedGuests: input.maxAllowedGuests,
    notes: input.notes.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
  const next: GuestDataStore = {
    ...store,
    households: [household, ...store.households],
  };
  saveGuestStore(next);
  return { store: next, household };
}

export function createGuestRecord(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  input: GuestFormInput,
): { store: GuestDataStore; guest: EventGuest } {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can add guests.');
  }
  const now = new Date().toISOString();
  let householdId = input.householdId;
  let nextHouseholds = store.households;

  if (householdId === '__new__' && input.newHouseholdName?.trim()) {
    const newHh: Household = {
      id: genId('hh'),
      eventId: event.id,
      organizerId: actor.id,
      name: input.newHouseholdName.trim(),
      maxAllowedGuests: 4,
      createdAt: now,
      updatedAt: now,
    };
    householdId = newHh.id;
    nextHouseholds = [newHh, ...nextHouseholds];
  }

  const targetHh = nextHouseholds.find((h) => h.id === householdId && h.eventId === event.id);
  if (!targetHh) throw new Error('Selected household does not belong to this event.');

  const guest: EventGuest = {
    id: genId('gst'),
    eventId: event.id,
    organizerId: actor.id,
    householdId,
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase() || undefined,
    phone: input.phone.trim() || undefined,
    relationship: input.relationship,
    category: input.category,
    isRepresentative: input.isRepresentative,
    invitationStatus: 'draft',
    rsvpStatus: 'pending',
    preferences: { ...input.preferences },
    accessibility: { ...input.accessibility },
    createdAt: now,
    updatedAt: now,
  };

  let nextGuests = [guest, ...store.guests];
  if (input.isRepresentative) {
    nextGuests = nextGuests.map((g) =>
      g.householdId === householdId && g.id !== guest.id
        ? { ...g, isRepresentative: false }
        : g,
    );
    nextHouseholds = nextHouseholds.map((h) =>
      h.id === householdId ? { ...h, representativeGuestId: guest.id, updatedAt: now } : h,
    );
  }

  // Ensure household allowance fits individual records added by organizer.
  const hhCount = nextGuests.filter((g) => g.householdId === householdId).length;
  nextHouseholds = nextHouseholds.map((h) =>
    h.id === householdId && h.maxAllowedGuests < hhCount
      ? { ...h, maxAllowedGuests: hhCount, updatedAt: now }
      : h,
  );

  const next: GuestDataStore = { ...store, households: nextHouseholds, guests: nextGuests };
  saveGuestStore(next);
  return { store: next, guest };
}

export function updateGuestRecord(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  guestId: string,
  input: GuestFormInput,
): GuestDataStore {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can edit guests.');
  }
  const existing = store.guests.find((g) => g.id === guestId && g.eventId === event.id);
  if (!existing) throw new Error('Guest record not found for this event.');

  const now = new Date().toISOString();
  let nextGuests = store.guests.map((g) => {
    if (g.id === guestId) {
      return {
        ...g,
        fullName: input.fullName.trim(),
        email: input.email.trim().toLowerCase() || undefined,
        phone: input.phone.trim() || undefined,
        householdId: input.householdId,
        relationship: input.relationship,
        category: input.category,
        isRepresentative: input.isRepresentative,
        preferences: { ...input.preferences },
        accessibility: { ...input.accessibility },
        updatedAt: now,
      };
    }
    if (input.isRepresentative && g.householdId === input.householdId) {
      return { ...g, isRepresentative: false };
    }
    return g;
  });

  const nextHouseholds = store.households.map((h) =>
    h.id === input.householdId && input.isRepresentative
      ? { ...h, representativeGuestId: guestId, updatedAt: now }
      : h,
  );

  const next: GuestDataStore = { ...store, households: nextHouseholds, guests: nextGuests };
  saveGuestStore(next);
  return next;
}

export function deleteGuestRecord(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  guestId: string,
): GuestDataStore {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can remove guests.');
  }
  const existing = store.guests.find((g) => g.id === guestId && g.eventId === event.id);
  if (!existing) throw new Error('Guest record not found.');

  const next: GuestDataStore = {
    ...store,
    guests: store.guests.filter((g) => g.id !== guestId),
  };
  saveGuestStore(next);
  return next;
}

export function importGuestsFromCsvRows(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  rows: ParsedCsvGuestRow[],
  skipDuplicates = true,
): { store: GuestDataStore; importedCount: number; skippedCount: number } {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can import guests.');
  }
  const now = new Date().toISOString();
  const nextHouseholds = [...store.households];
  const nextGuests = [...store.guests];

  let importedCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    if (row.status === 'invalid') {
      skippedCount += 1;
      continue;
    }
    if (skipDuplicates && (row.status === 'duplicate_existing' || row.status === 'duplicate_in_file')) {
      skippedCount += 1;
      continue;
    }

    let hh = nextHouseholds.find(
      (h) => h.eventId === event.id && h.name.toLowerCase() === row.householdName.toLowerCase(),
    );
    if (!hh) {
      hh = {
        id: genId('hh'),
        eventId: event.id,
        organizerId: actor.id,
        name: row.householdName,
        maxAllowedGuests: 1,
        createdAt: now,
        updatedAt: now,
      };
      nextHouseholds.unshift(hh);
    }

    const existingInHh = nextGuests.filter((g) => g.householdId === hh!.id).length;
    const isRep = row.relationship === 'Representative' || existingInHh === 0;

    const newGuest: EventGuest = {
      id: genId('gst'),
      eventId: event.id,
      organizerId: actor.id,
      householdId: hh.id,
      fullName: row.fullName,
      email: row.email || undefined,
      phone: row.phone || undefined,
      relationship: row.relationship,
      category: row.category,
      isRepresentative: isRep,
      invitationStatus: 'draft',
      rsvpStatus: 'pending',
      preferences: {
        ...EMPTY_PREFS,
        sitWithFamily: true,
        preferWarmSheltered: row.preferWarmSheltered,
        preferNearStage: row.preferNearStage,
        preferQuieterArea: row.preferQuieterArea,
      },
      accessibility: {
        ...EMPTY_ACCESSIBILITY,
        wheelchairAccessible: row.wheelchairAccessible,
        limitedMobility: row.limitedMobility,
      },
      createdAt: now,
      updatedAt: now,
    };

    nextGuests.unshift(newGuest);
    hh.maxAllowedGuests = Math.max(hh.maxAllowedGuests, existingInHh + 1);
    if (isRep && !hh.representativeGuestId) {
      hh.representativeGuestId = newGuest.id;
    }
    importedCount += 1;
  }

  const next: GuestDataStore = { ...store, households: nextHouseholds, guests: nextGuests };
  saveGuestStore(next);
  return { store: next, importedCount, skippedCount };
}

export async function generateHouseholdInvitation(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  householdId: string,
): Promise<{ store: GuestDataStore; invitation: Invitation; rawToken: string }> {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can generate invitations.');
  }
  const hh = store.households.find((h) => h.id === householdId && h.eventId === event.id);
  if (!hh) throw new Error('Household not found for this event.');
  const members = store.guests.filter((g) => g.householdId === householdId && g.eventId === event.id);
  if (members.length === 0) throw new Error('Add at least one guest to the household before inviting.');

  const rawToken = generateInvitationToken();
  const tokenHash = await hashInvitationToken(rawToken);
  const now = new Date().toISOString();
  const expiresAt = event.rsvpDeadlineISO
    ? `${event.rsvpDeadlineISO}T23:59:59.000Z`
    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  // Revoke any previous active invitation for this household so only the newest link works.
  const updatedExisting = store.invitations.map((inv) =>
    inv.householdId === householdId && inv.eventId === event.id && inv.status !== 'revoked'
      ? { ...inv, status: 'revoked' as InvitationStatus, revokedAt: now, updatedAt: now, devRawToken: undefined }
      : inv,
  );

  const invitation: Invitation = {
    id: genId('inv'),
    eventId: event.id,
    organizerId: actor.id,
    householdId,
    tokenHash,
    devRawToken: rawToken,
    status: 'sent',
    maxAllowedGuests: members.length,
    expiresAt,
    sentAt: now,
    createdAt: now,
    updatedAt: now,
  };

  const nextGuests = store.guests.map((g) =>
    g.householdId === householdId && g.eventId === event.id && g.invitationStatus !== 'accepted'
      ? { ...g, invitationStatus: 'sent' as InvitationStatus, updatedAt: now }
      : g,
  );

  const notif = makeNotification(
    event.id,
    actor.id,
    'invitation_generated',
    `Invitation generated — ${hh.name}`,
    `Unique event-scoped link created for ${members.length} invited ${members.length === 1 ? 'guest' : 'guests'} (simulated dev delivery).`,
    hh.id,
  );

  const next: GuestDataStore = {
    ...store,
    invitations: [invitation, ...updatedExisting],
    guests: nextGuests,
    notifications: [notif, ...store.notifications],
  };
  saveGuestStore(next);
  return { store: next, invitation, rawToken };
}

export function revokeHouseholdInvitation(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  invitationId: string,
): GuestDataStore {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized: only the event organizer can revoke invitations.');
  }
  const inv = store.invitations.find((i) => i.id === invitationId && i.eventId === event.id);
  if (!inv) throw new Error('Invitation not found.');

  const hh = store.households.find((h) => h.id === inv.householdId);
  const now = new Date().toISOString();
  const notif = makeNotification(
    event.id,
    actor.id,
    'invitation_revoked',
    `Invitation revoked — ${hh?.name ?? 'Household'}`,
    'Previous invitation link is no longer valid.',
    inv.householdId,
  );

  const next: GuestDataStore = {
    ...store,
    invitations: store.invitations.map((i) =>
      i.id === invitationId
        ? { ...i, status: 'revoked', revokedAt: now, devRawToken: undefined, updatedAt: now }
        : i,
    ),
    guests: store.guests.map((g) =>
      g.householdId === inv.householdId && g.eventId === event.id && g.invitationStatus === 'sent'
        ? { ...g, invitationStatus: 'revoked', updatedAt: now }
        : g,
    ),
    notifications: [notif, ...store.notifications],
  };
  saveGuestStore(next);
  return next;
}

export function sendSimulatedReminder(
  actor: User,
  event: WeddingEvent,
  store: GuestDataStore,
  householdId: string,
  type: 'invitation_reminder' | 'deadline_approaching' = 'invitation_reminder',
): GuestDataStore {
  if (!canManageGuests(actor, event)) {
    throw new Error('Unauthorized.');
  }
  const hh = store.households.find((h) => h.id === householdId && h.eventId === event.id);
  if (!hh) throw new Error('Household not found.');
  const now = new Date().toISOString();
  const notif = makeNotification(
    event.id,
    actor.id,
    type,
    type === 'deadline_approaching'
      ? `Deadline approaching — ${hh.name}`
      : `Reminder logged — ${hh.name}`,
    type === 'deadline_approaching'
      ? `RSVP deadline (${event.rsvpDeadline}) approaching for ${hh.name} (simulated dev notification).`
      : `Pending RSVP reminder recorded for ${hh.name} (simulated dev notification — no email/SMS sent).`,
    hh.id,
  );
  const next: GuestDataStore = {
    ...store,
    invitations: store.invitations.map((i) =>
      i.householdId === householdId && i.eventId === event.id && i.status === 'sent'
        ? { ...i, lastReminderAt: now, updatedAt: now }
        : i,
    ),
    notifications: [notif, ...store.notifications],
  };
  saveGuestStore(next);
  return next;
}

export type InviteValidationResult =
  | {
      valid: true;
      invitation: Invitation;
      event: WeddingEvent;
      household: Household;
      members: EventGuest[]; // ONLY members belonging to this single household!
      deadlinePassed: boolean;
    }
  | {
      valid: false;
      reason: 'not_found' | 'revoked' | 'expired' | 'event_unavailable';
      message: string;
    };

export async function validateInvitationByToken(
  rawToken: string,
  store: GuestDataStore,
  events: WeddingEvent[],
): Promise<InviteValidationResult> {
  if (!rawToken || rawToken.trim().length < 6) {
    return { valid: false, reason: 'not_found', message: 'This invitation link is invalid or incomplete.' };
  }
  const digest = await hashInvitationToken(rawToken);
  const inv = store.invitations.find((i) => i.tokenHash === digest);
  if (!inv) {
    return { valid: false, reason: 'not_found', message: 'No matching invitation found for this link.' };
  }
  const effectiveStatus = getEffectiveInvitationStatus(inv);
  if (effectiveStatus === 'revoked') {
    return { valid: false, reason: 'revoked', message: 'This invitation link has been revoked by the organizer.' };
  }
  if (effectiveStatus === 'expired') {
    return { valid: false, reason: 'expired', message: 'This invitation link has expired. Please contact the organizer.' };
  }
  const event = events.find((e) => e.id === inv.eventId && e.status === 'active');
  if (!event) {
    return { valid: false, reason: 'event_unavailable', message: 'This event is no longer active or available.' };
  }
  const household = store.households.find((h) => h.id === inv.householdId && h.eventId === event.id);
  if (!household) {
    return { valid: false, reason: 'not_found', message: 'Household record for this invitation could not be found.' };
  }
  // Strict household isolation: NEVER return guests from any other household or event.
  const members = store.guests.filter((g) => g.householdId === household.id && g.eventId === event.id);
  return {
    valid: true,
    invitation: inv,
    event,
    household,
    members,
    deadlinePassed: isPastRsvpDeadline(event),
  };
}

export function submitHouseholdRsvp(
  store: GuestDataStore,
  event: WeddingEvent,
  householdId: string,
  submittedByName: string,
  responses: RsvpMemberResponse[],
  invitationId?: string,
): { store: GuestDataStore; submission: RsvpSubmission } {
  if (isPastRsvpDeadline(event)) {
    throw new Error(`The RSVP deadline (${event.rsvpDeadline}) has passed. Please contact the organizer.`);
  }
  const hh = store.households.find((h) => h.id === householdId && h.eventId === event.id);
  if (!hh) throw new Error('Household not found for this event.');

  if (invitationId) {
    const inv = store.invitations.find((i) => i.id === invitationId && i.householdId === householdId);
    if (!inv || getEffectiveInvitationStatus(inv) === 'revoked' || getEffectiveInvitationStatus(inv) === 'expired') {
      throw new Error('This invitation is no longer valid.');
    }
  }

  const allowedMemberIds = new Set(
    store.guests.filter((g) => g.householdId === householdId && g.eventId === event.id).map((g) => g.id),
  );
  if (responses.length === 0 || responses.length > hh.maxAllowedGuests) {
    throw new Error(`Response count must stay within your invited household allowance (${hh.maxAllowedGuests}).`);
  }
  for (const r of responses) {
    if (!allowedMemberIds.has(r.guestId)) {
      throw new Error('Unauthorized guest modification: cannot submit RSVP for guests outside your household.');
    }
    if (r.rsvpStatus === 'confirmed' && r.accessibility.requiresCaregiver && !(r.accessibility.caregiverName ?? '').trim()) {
      throw new Error(`Please provide a caregiver name for ${r.fullName}.`);
    }
  }

  const now = new Date().toISOString();
  const responseMap = new Map(responses.map((r) => [r.guestId, r]));

  const nextGuests = store.guests.map((g) => {
    const resp = responseMap.get(g.id);
    if (!resp) return g;
    return {
      ...g,
      fullName: resp.fullName.trim() || g.fullName,
      rsvpStatus: resp.rsvpStatus,
      invitationStatus: 'accepted' as InvitationStatus,
      preferences: { ...resp.preferences },
      accessibility: { ...resp.accessibility },
      rsvpUpdatedAt: now,
      updatedAt: now,
    };
  });

  const existingSub = store.rsvpSubmissions.find(
    (s) => s.eventId === event.id && s.householdId === householdId,
  );
  const submission: RsvpSubmission = existingSub
    ? { ...existingSub, submittedByName, memberResponses: responses, updatedAt: now }
    : {
        id: genId('rsvp-sub'),
        eventId: event.id,
        householdId,
        submittedByName,
        memberResponses: responses,
        submittedAt: now,
        updatedAt: now,
      };

  const nextSubs = existingSub
    ? store.rsvpSubmissions.map((s) => (s.id === existingSub.id ? submission : s))
    : [submission, ...store.rsvpSubmissions];

  const nextInvitations = store.invitations.map((inv) =>
    inv.householdId === householdId && inv.eventId === event.id && inv.status !== 'revoked'
      ? { ...inv, status: 'accepted' as InvitationStatus, acceptedAt: inv.acceptedAt ?? now, updatedAt: now }
      : inv,
  );

  const confirmedCount = responses.filter((r) => r.rsvpStatus === 'confirmed').length;
  const notif = makeNotification(
    event.id,
    event.organizerId,
    existingSub ? 'rsvp_updated' : 'rsvp_submitted',
    existingSub ? `RSVP updated — ${hh.name}` : `RSVP submitted — ${hh.name}`,
    `${submittedByName}: ${confirmedCount} attending, ${responses.length - confirmedCount} declined.`,
    householdId,
  );

  const next: GuestDataStore = {
    ...store,
    guests: nextGuests,
    invitations: nextInvitations,
    rsvpSubmissions: nextSubs,
    notifications: [notif, ...store.notifications],
  };
  saveGuestStore(next);
  return { store: next, submission };
}
