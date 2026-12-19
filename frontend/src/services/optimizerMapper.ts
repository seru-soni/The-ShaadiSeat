import type { EventGuest, SeatingRule, VenueTable } from '../types/domain';

export interface ApiOptimizerGuest {
  id: string;
  full_name: string;
  household_id: string;
  category: string;
  relationship: string;
  wheelchair_accessible: boolean;
  limited_mobility: boolean;
  requires_caregiver: boolean;
  caregiver_guest_id: string | null;
  sit_with_family: boolean;
  prefer_warm_sheltered: boolean;
  prefer_near_stage: boolean;
  prefer_quieter_area: boolean;
  preferred_friend_ids: string[];
  is_elder_priority: boolean;
  is_vip: boolean;
}

export interface ApiOptimizerTable {
  id: string;
  label: string;
  shape: VenueTable['shape'];
  capacity: number;
  accessible_seats: number;
  zones: VenueTable['zones'];
  is_vip_reserved: boolean;
  is_active: boolean;
}

export interface ApiOptimizerRule {
  id: string;
  type: SeatingRule['type'];
  guest_ids: string[];
  is_hard: boolean;
  reason?: string | null;
}

export interface MappedSolvePayload {
  event_id: string;
  guests: ApiOptimizerGuest[];
  tables: ApiOptimizerTable[];
  rules: ApiOptimizerRule[];
  warnings: string[];
  unresolvedNotes: string[];
}

function resolveNameToGuestId(
  rawName: string,
  sourceGuest: EventGuest,
  confirmed: EventGuest[],
): string | null {
  const target = rawName.trim().toLowerCase();
  if (!target) return null;
  // 1. Prefer match inside same household
  const sameHh = confirmed.find(
    (g) => g.id !== sourceGuest.id && g.householdId === sourceGuest.householdId && g.fullName.trim().toLowerCase() === target,
  );
  if (sameHh) return sameHh.id;
  // 2. Fallback to unique exact full-name match in same event
  const matches = confirmed.filter(
    (g) => g.id !== sourceGuest.id && g.fullName.trim().toLowerCase() === target,
  );
  if (matches.length === 1) return matches[0].id;
  return null;
}

/**
 * Pure mapper converting Phase 3 confirmed RSVP records + Phase 4 venue/rules
 * into the canonical Python OR-Tools CP-SAT request payload.
 * Deterministically resolves string names (caregiverName, preferredFriendNames)
 * and explicitly reports unresolved names instead of dropping them silently.
 */
export function buildOptimizerPayload(
  eventId: string,
  allEventGuests: EventGuest[],
  tables: VenueTable[],
  rules: SeatingRule[],
): MappedSolvePayload {
  const confirmed = allEventGuests.filter(
    (g) => g.eventId === eventId && g.rsvpStatus === 'confirmed',
  );
  const confirmedIds = new Set(confirmed.map((g) => g.id));
  const unresolvedNotes: string[] = [];

  const apiGuests: ApiOptimizerGuest[] = confirmed.map((g) => {
    let caregiverId: string | null = null;
    if (g.accessibility.requiresCaregiver && g.accessibility.caregiverName) {
      caregiverId = resolveNameToGuestId(g.accessibility.caregiverName, g, confirmed);
      if (!caregiverId) {
        unresolvedNotes.push(
          `Caregiver "${g.accessibility.caregiverName}" for ${g.fullName} is missing, declined, or ambiguous.`,
        );
      }
    }

    const friendIds: string[] = [];
    for (const rawFriend of g.preferences.preferredFriendNames) {
      const fid = resolveNameToGuestId(rawFriend, g, confirmed);
      if (fid) {
        friendIds.push(fid);
      } else {
        unresolvedNotes.push(
          `Preferred friend "${rawFriend}" for ${g.fullName} did not match a confirmed guest.`,
        );
      }
    }

    const isElder =
      g.relationship === 'Grandparent' ||
      g.accessibility.limitedMobility ||
      g.accessibility.wheelchairAccessible;

    return {
      id: g.id,
      full_name: g.fullName,
      household_id: g.householdId,
      category: g.category,
      relationship: g.relationship,
      wheelchair_accessible: g.accessibility.wheelchairAccessible,
      limited_mobility: g.accessibility.limitedMobility,
      requires_caregiver: g.accessibility.requiresCaregiver,
      caregiver_guest_id: caregiverId,
      sit_with_family: g.preferences.sitWithFamily,
      prefer_warm_sheltered: g.preferences.preferWarmSheltered,
      prefer_near_stage: g.preferences.preferNearStage,
      prefer_quieter_area: g.preferences.preferQuieterArea,
      preferred_friend_ids: friendIds,
      is_elder_priority: isElder,
      is_vip: g.category === 'VIP',
    };
  });

  const apiTables: ApiOptimizerTable[] = tables
    .filter((t) => t.eventId === eventId)
    .map((t) => ({
      id: t.id,
      label: t.label,
      shape: t.shape,
      capacity: t.capacity,
      accessible_seats: t.accessibleSeats,
      zones: t.zones,
      is_vip_reserved: t.isVipReserved,
      is_active: t.isActive,
    }));

  const apiRules: ApiOptimizerRule[] = rules
    .filter((r) => r.eventId === eventId && r.guestIds.some((id) => confirmedIds.has(id)))
    .map((r) => ({
      id: r.id,
      type: r.type,
      guest_ids: r.guestIds.filter((id) => confirmedIds.has(id)),
      is_hard: r.isHard,
      reason: r.reason ?? null,
    }));

  return {
    event_id: eventId,
    guests: apiGuests,
    tables: apiTables,
    rules: apiRules,
    warnings: unresolvedNotes,
    unresolvedNotes,
  };
}
