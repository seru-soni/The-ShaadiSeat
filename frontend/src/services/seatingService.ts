import { DEMO_SEATING_RULES, DEMO_VENUES } from '../data/venueSeedData';
import type {
  SeatingDataStore,
  SeatingPlan,
  SeatingRule,
  VenueLandmark,
  VenueLayout,
  VenueTable,
} from '../types/domain';

/**
 * Development-only localStorage persistence adapter for Phase 4 venue layouts,
 * seating rules, and optimizer seating plans.
 * DynamoDB + S3 replace this in Phase 6.
 */
const SEATING_KEY = 'shaadi_phase4_dev_seating_v1';

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function loadSeatingStore(): SeatingDataStore {
  try {
    const raw = window.localStorage.getItem(SEATING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SeatingDataStore>;
      if (parsed && Array.isArray(parsed.venues)) {
        return {
          venues: parsed.venues,
          rules: Array.isArray(parsed.rules) ? parsed.rules : DEMO_SEATING_RULES,
          plans: Array.isArray(parsed.plans) ? parsed.plans : [],
        };
      }
    }
  } catch {
    // Fall back to clean defaults
  }
  return {
    venues: DEMO_VENUES,
    rules: DEMO_SEATING_RULES,
    plans: [],
  };
}

export function saveSeatingStore(store: SeatingDataStore): void {
  try {
    window.localStorage.setItem(SEATING_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
}

export function generateStarterVenue(
  eventId: string,
  organizerId: string,
  venueName: string,
  expectedCapacity: number,
): VenueLayout {
  const capPerTable = expectedCapacity > 80 ? 10 : 8;
  const tableCount = Math.max(2, Math.ceil(expectedCapacity / capPerTable));
  const cols = Math.min(6, Math.max(2, Math.ceil(Math.sqrt(tableCount * 1.4))));
  const rows = Math.ceil(tableCount / cols);

  const tables: VenueTable[] = [];
  for (let i = 0; i < tableCount; i += 1) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = Math.round(18 + (c / Math.max(1, cols - 1)) * 64);
    const y = Math.round(28 + (r / Math.max(1, rows - 1 || 1)) * 46);
    const zones: VenueTable['zones'] = [];
    let accessibleSeats = 0;
    const isVip = i < Math.max(1, Math.floor(tableCount * 0.15));

    if (r === 0) zones.push('near_stage');
    if (i < Math.max(1, Math.ceil(tableCount * 0.25))) {
      zones.push('warm_sheltered', 'wheelchair_accessible');
      accessibleSeats = 2;
    } else if (i === tableCount - 1 && tableCount >= 4) {
      zones.push('draught_prone');
    } else if (c === cols - 1) {
      zones.push('quiet_zone');
    }
    if (isVip) zones.push('vip');

    tables.push({
      id: genId('tbl'),
      eventId,
      label: `Table ${i + 1}`,
      shape: i % 3 === 0 ? 'rectangular' : 'round',
      capacity: capPerTable,
      x: cols === 1 ? 50 : x,
      y: rows === 1 ? 48 : y,
      zones,
      accessibleSeats,
      isVipReserved: isVip,
      isActive: true,
    });
  }

  const landmarks: VenueLandmark[] = [
    { id: genId('lm'), type: 'stage', label: 'Stage', x: 35, y: 4, width: 30, height: 10 },
    { id: genId('lm'), type: 'entrance', label: 'Entrance', x: 40, y: 89, width: 20, height: 8 },
  ];

  return {
    id: genId('ven'),
    eventId,
    organizerId,
    name: `${venueName} Layout`,
    tables,
    landmarks,
    updatedAt: new Date().toISOString(),
  };
}

export function upsertVenue(store: SeatingDataStore, venue: VenueLayout): SeatingDataStore {
  const exists = store.venues.some((v) => v.eventId === venue.eventId);
  const next: SeatingDataStore = {
    ...store,
    venues: exists
      ? store.venues.map((v) => (v.eventId === venue.eventId ? { ...venue, updatedAt: new Date().toISOString() } : v))
      : [{ ...venue, updatedAt: new Date().toISOString() }, ...store.venues],
  };
  saveSeatingStore(next);
  return next;
}

export function addSeatingRule(store: SeatingDataStore, rule: Omit<SeatingRule, 'id' | 'createdAt'>): SeatingDataStore {
  const next: SeatingDataStore = {
    ...store,
    rules: [
      { ...rule, id: genId('rule'), createdAt: new Date().toISOString() },
      ...store.rules,
    ],
  };
  saveSeatingStore(next);
  return next;
}

export function removeSeatingRule(store: SeatingDataStore, ruleId: string): SeatingDataStore {
  const next: SeatingDataStore = {
    ...store,
    rules: store.rules.filter((r) => r.id !== ruleId),
  };
  saveSeatingStore(next);
  return next;
}

export function savePlanToStore(store: SeatingDataStore, plan: SeatingPlan): SeatingDataStore {
  const next: SeatingDataStore = {
    ...store,
    plans: [plan, ...store.plans.filter((p) => p.id !== plan.id)],
  };
  saveSeatingStore(next);
  return next;
}

export function publishPlanInStore(store: SeatingDataStore, eventId: string, planId: string): SeatingDataStore {
  const now = new Date().toISOString();
  const next: SeatingDataStore = {
    ...store,
    plans: store.plans.map((p) => {
      if (p.eventId !== eventId) return p;
      if (p.id === planId) {
        return { ...p, status: 'published', publishedAt: now, updatedAt: now };
      }
      if (p.status === 'published') {
        return { ...p, status: 'draft', updatedAt: now };
      }
      return p;
    }),
  };
  saveSeatingStore(next);
  return next;
}

export type PublishedSeatLookup =
  | {
      status: 'assigned';
      eventId: string;
      eventName: string;
      guestId: string;
      tableId: string;
      tableLabel: string;
      zones: string[];
      publishedAt: string;
    }
  | {
      status: 'plan_not_published';
      eventId: string;
      eventName: string;
    }
  | {
      status: 'not_assigned';
      eventId: string;
      eventName: string;
      reason: 'rsvp_pending' | 'rsvp_declined' | 'no_matching_guest' | 'unassigned';
    };

export function getPublishedAssignmentForGuest(
  store: SeatingDataStore,
  eventId: string,
  eventName: string,
  guestEmail: string,
  allGuests: Array<{ id: string; eventId: string; email?: string; rsvpStatus?: string; householdId: string }>,
): PublishedSeatLookup {
  const plan = store.plans.find(
    (p) => p.eventId === eventId && p.status === 'published' && Boolean(p.publishedAt),
  );
  if (!plan || !plan.publishedAt) {
    return { status: 'plan_not_published', eventId, eventName };
  }

  const cleanEmail = guestEmail.trim().toLowerCase();
  if (!cleanEmail) {
    return { status: 'not_assigned', eventId, eventName, reason: 'no_matching_guest' };
  }

  // Strictly match guest record belonging to THIS event and THIS logged-in email.
  const guest = allGuests.find(
    (g) => g.eventId === eventId && g.email?.trim().toLowerCase() === cleanEmail,
  );
  if (!guest) {
    return { status: 'not_assigned', eventId, eventName, reason: 'no_matching_guest' };
  }
  if (guest.rsvpStatus === 'declined') {
    return { status: 'not_assigned', eventId, eventName, reason: 'rsvp_declined' };
  }

  const assignment = plan.assignments.find((a) => a.guestId === guest.id);
  if (!assignment) {
    return {
      status: 'not_assigned',
      eventId,
      eventName,
      reason: guest.rsvpStatus === 'pending' ? 'rsvp_pending' : 'unassigned',
    };
  }

  const venue = store.venues.find((v) => v.eventId === eventId);
  const table = venue?.tables.find((t) => t.id === assignment.tableId);
  if (!table) {
    return { status: 'not_assigned', eventId, eventName, reason: 'unassigned' };
  }

  return {
    status: 'assigned',
    eventId,
    eventName,
    guestId: guest.id,
    tableId: table.id,
    tableLabel: table.label,
    zones: table.zones,
    publishedAt: new Date(plan.publishedAt).toLocaleDateString(),
  };
}
