import { DEMO_EVENTS, DEMO_WEDDINGS } from '../data/sampleData';
import type {
  EventFormInput,
  ScheduleFormInput,
  ScheduleItem,
  User,
  WeddingEvent,
  WeddingGroup,
} from '../types/domain';
import { formatDisplayDate, formatTimeRange } from '../utils/countdown';
import { canCreateEvent, canManageEvent } from './permissions';

/**
 * Development-only localStorage persistence adapter for Phase 2.
 * NOT connected to AWS / DynamoDB. Replaced by API Gateway + Lambda in Phase 6.
 */
const WEDDINGS_KEY = 'shaadi_phase2_dev_weddings_v1';
const EVENTS_KEY = 'shaadi_phase2_dev_events_v1';

interface StoredState {
  weddings: WeddingGroup[];
  events: WeddingEvent[];
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Gracefully ignore storage quota issues in dev browser mode.
  }
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function sortSchedule(items: ScheduleItem[]): ScheduleItem[] {
  return [...items].sort((a, b) => {
    const dateCmp = a.dateISO.localeCompare(b.dateISO);
    if (dateCmp !== 0) return dateCmp;
    return a.startTime.localeCompare(b.startTime);
  });
}

function delay(ms = 140): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadEventStore(): StoredState {
  const weddings = readJson<WeddingGroup[]>(WEDDINGS_KEY, DEMO_WEDDINGS);
  const events = readJson<WeddingEvent[]>(EVENTS_KEY, DEMO_EVENTS);
  return {
    weddings: weddings.length > 0 ? weddings : DEMO_WEDDINGS,
    events: events.length > 0 ? events : DEMO_EVENTS,
  };
}

export function saveEventStore(state: StoredState): void {
  writeJson(WEDDINGS_KEY, state.weddings);
  writeJson(EVENTS_KEY, state.events);
}

export async function resetDemoEventStore(): Promise<StoredState> {
  await delay(100);
  const fresh: StoredState = { weddings: DEMO_WEDDINGS, events: DEMO_EVENTS };
  saveEventStore(fresh);
  return fresh;
}

export async function createEventRecord(
  actor: User,
  state: StoredState,
  input: EventFormInput,
): Promise<{ state: StoredState; createdEvent: WeddingEvent }> {
  if (!canCreateEvent(actor)) {
    throw new Error('Only organizer accounts can create wedding events.');
  }
  await delay();

  const now = new Date().toISOString();
  let weddingId = input.weddingId?.trim();
  let nextWeddings = state.weddings;

  if (weddingId) {
    const targetWedding = state.weddings.find((w) => w.id === weddingId);
    if (!targetWedding || targetWedding.organizerId !== actor.id) {
      throw new Error('You do not have permission to add functions to this wedding.');
    }
  } else {
    weddingId = generateId('wed');
    const newWedding: WeddingGroup = {
      id: weddingId,
      organizerId: actor.id,
      name: `${input.couplePrimary.trim()} & ${input.coupleSecondary.trim()} Wedding`,
      couplePrimary: input.couplePrimary.trim(),
      coupleSecondary: input.coupleSecondary.trim(),
      createdAt: now,
    };
    nextWeddings = [newWedding, ...state.weddings];
  }

  const createdEvent: WeddingEvent = {
    id: generateId('evt'),
    weddingId,
    organizerId: actor.id,
    invitedGuestIds: [],
    status: 'active',
    title: input.title.trim(),
    functionType: input.functionType,
    couplePrimary: input.couplePrimary.trim(),
    coupleSecondary: input.coupleSecondary.trim(),
    dateISO: input.dateISO,
    displayDate: formatDisplayDate(input.dateISO),
    startTime: input.startTime,
    endTime: input.endTime,
    timeRange: formatTimeRange(input.startTime, input.endTime),
    venueName: input.venueName.trim(),
    venueAddress: input.venueAddress.trim(),
    expectedCapacity: input.expectedCapacity,
    rsvpDeadlineISO: input.rsvpDeadlineISO,
    rsvpDeadline: formatDisplayDate(input.rsvpDeadlineISO),
    description: input.description.trim(),
    organizerContact: {
      name: actor.fullName,
      role: actor.hostRoleTitle || 'Wedding Organizer',
      organization: actor.organization,
      email: actor.email,
      phone: actor.phone || 'Not provided',
    },
    schedule: [],
    announcements: [],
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
    createdAt: now,
    updatedAt: now,
  };

  const nextState: StoredState = {
    weddings: nextWeddings,
    events: [createdEvent, ...state.events],
  };
  saveEventStore(nextState);
  return { state: nextState, createdEvent };
}

export async function updateEventRecord(
  actor: User,
  state: StoredState,
  eventId: string,
  input: EventFormInput,
): Promise<{ state: StoredState; updatedEvent: WeddingEvent }> {
  const existing = state.events.find((e) => e.id === eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canManageEvent(actor, existing)) {
    throw new Error('Unauthorized: you can only edit events you manage.');
  }
  await delay();

  const now = new Date().toISOString();
  const updatedEvent: WeddingEvent = {
    ...existing,
    title: input.title.trim(),
    functionType: input.functionType,
    couplePrimary: input.couplePrimary.trim(),
    coupleSecondary: input.coupleSecondary.trim(),
    dateISO: input.dateISO,
    displayDate: formatDisplayDate(input.dateISO),
    startTime: input.startTime,
    endTime: input.endTime,
    timeRange: formatTimeRange(input.startTime, input.endTime),
    venueName: input.venueName.trim(),
    venueAddress: input.venueAddress.trim(),
    expectedCapacity: input.expectedCapacity,
    rsvpDeadlineISO: input.rsvpDeadlineISO,
    rsvpDeadline: formatDisplayDate(input.rsvpDeadlineISO),
    description: input.description.trim(),
    updatedAt: now,
  };

  // Sync parent wedding couple label if organizer updates couple names.
  const nextWeddings = state.weddings.map((w) =>
    w.id === existing.weddingId && w.organizerId === actor.id
      ? {
          ...w,
          couplePrimary: updatedEvent.couplePrimary,
          coupleSecondary: updatedEvent.coupleSecondary,
          name: `${updatedEvent.couplePrimary} & ${updatedEvent.coupleSecondary} Wedding`,
        }
      : w,
  );

  // Keep sibling functions' couple names aligned to the parent wedding.
  const nextEvents = state.events.map((e) => {
    if (e.id === eventId) return updatedEvent;
    if (e.weddingId === existing.weddingId && e.organizerId === actor.id) {
      return {
        ...e,
        couplePrimary: updatedEvent.couplePrimary,
        coupleSecondary: updatedEvent.coupleSecondary,
        updatedAt: now,
      };
    }
    return e;
  });

  const nextState: StoredState = { weddings: nextWeddings, events: nextEvents };
  saveEventStore(nextState);
  return { state: nextState, updatedEvent };
}

export async function setEventStatusRecord(
  actor: User,
  state: StoredState,
  eventId: string,
  status: 'active' | 'archived',
): Promise<StoredState> {
  const existing = state.events.find((e) => e.id === eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canManageEvent(actor, existing)) {
    throw new Error('Unauthorized: you can only archive or restore your own events.');
  }
  await delay(110);

  const now = new Date().toISOString();
  const nextState: StoredState = {
    ...state,
    events: state.events.map((e) =>
      e.id === eventId
        ? {
            ...e,
            status,
            archivedAt: status === 'archived' ? now : undefined,
            updatedAt: now,
          }
        : e,
    ),
  };
  saveEventStore(nextState);
  return nextState;
}

export async function upsertScheduleItemRecord(
  actor: User,
  state: StoredState,
  eventId: string,
  input: ScheduleFormInput,
  itemId?: string,
): Promise<StoredState> {
  const existing = state.events.find((e) => e.id === eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canManageEvent(actor, existing)) {
    throw new Error('Unauthorized: you can only modify schedules for events you manage.');
  }
  await delay(110);

  const scheduleItem: ScheduleItem = {
    id: itemId ?? generateId('sch'),
    dateISO: input.dateISO,
    startTime: input.startTime,
    endTime: input.endTime,
    timeRange: formatTimeRange(input.startTime, input.endTime),
    title: input.title.trim(),
    location: input.location.trim(),
    description: input.description.trim() || undefined,
  };

  const nextSchedule = itemId
    ? existing.schedule.map((s) => (s.id === itemId ? scheduleItem : s))
    : [...existing.schedule, scheduleItem];

  const nextState: StoredState = {
    ...state,
    events: state.events.map((e) =>
      e.id === eventId
        ? { ...e, schedule: sortSchedule(nextSchedule), updatedAt: new Date().toISOString() }
        : e,
    ),
  };
  saveEventStore(nextState);
  return nextState;
}

export async function deleteScheduleItemRecord(
  actor: User,
  state: StoredState,
  eventId: string,
  itemId: string,
): Promise<StoredState> {
  const existing = state.events.find((e) => e.id === eventId);
  if (!existing) throw new Error('Event not found.');
  if (!canManageEvent(actor, existing)) {
    throw new Error('Unauthorized: you can only remove schedule items for events you manage.');
  }
  await delay(90);

  const nextState: StoredState = {
    ...state,
    events: state.events.map((e) =>
      e.id === eventId
        ? {
            ...e,
            schedule: e.schedule.filter((s) => s.id !== itemId),
            updatedAt: new Date().toISOString(),
          }
        : e,
    ),
  };
  saveEventStore(nextState);
  return nextState;
}
