import type { User, WeddingEvent } from '../types/domain';

/**
 * Centralized role-based & ownership authorization checks.
 * Phase 6 mirrors these exact predicates server-side inside AWS Lambda handlers.
 */
export function canCreateEvent(user: User | null): boolean {
  return user?.role === 'organizer';
}

export function canManageEvent(user: User | null, event: WeddingEvent | null): boolean {
  if (!user || !event) return false;
  return user.role === 'organizer' && event.organizerId === user.id;
}

export function canViewEvent(user: User | null, event: WeddingEvent): boolean {
  if (!user) return false;
  if (user.role === 'organizer') {
    return event.organizerId === user.id;
  }
  return event.status === 'active' && event.invitedGuestIds.includes(user.id);
}

export function canEditProfile(actor: User | null, targetUserId: string): boolean {
  if (!actor) return false;
  return actor.id === targetUserId;
}

export function sanitizeOrganizerContactForGuest(event: WeddingEvent) {
  // Never expose internal organizer IDs, bio drafts, or account settings to guests.
  const { name, role, organization, email, phone } = event.organizerContact;
  return { name, role, organization, email, phone };
}

export function canManageGuests(user: User | null, event: WeddingEvent | null): boolean {
  return canManageEvent(user, event);
}

export function isPastRsvpDeadline(event: WeddingEvent | null, nowDate: Date = new Date()): boolean {
  if (!event || !event.rsvpDeadlineISO) return false;
  const [y, m, d] = event.rsvpDeadlineISO.split('-').map(Number);
  if (!y || !m || !d) return false;
  // Deadline inclusive through end of day in local timezone.
  const endOfDeadline = new Date(y, m - 1, d, 23, 59, 59, 999);
  return nowDate.getTime() > endOfDeadline.getTime();
}
