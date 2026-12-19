export type UserRole = 'organizer' | 'guest';

export interface AccountSettings {
  emailNotifications: boolean;
  scheduleAlerts: boolean;
  language: 'en-IN' | 'en-US';
}

export interface User {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phone?: string;
  role: UserRole;
  initials: string;
  photoDataUrl?: string;
  // Organizer-specific profile info
  organization?: string;
  hostRoleTitle?: string;
  hostBio?: string;
  // Guest-specific profile info
  householdName?: string;
  familyGroupName?: string;
  familyMembersNote?: string;
  settings: AccountSettings;
  updatedAt?: string;
}

export interface ProfileUpdateInput {
  fullName: string;
  username: string;
  email: string;
  phone: string;
  photoDataUrl?: string;
  organization?: string;
  hostRoleTitle?: string;
  hostBio?: string;
  familyGroupName?: string;
  familyMembersNote?: string;
  settings: AccountSettings;
}

export type SeatingPlanStatus =
  | 'not_generated'
  | 'draft'
  | 'review_required'
  | 'published';

export type RsvpStatus = 'confirmed' | 'pending' | 'declined';

export type EventType =
  | 'Wedding Ceremony'
  | 'Reception'
  | 'Engagement'
  | 'Sangeet & Dinner'
  | 'Dinner'
  | 'Mehendi'
  | 'Haldi';

export type EventStatus = 'active' | 'archived';

export interface WeddingGroup {
  id: string;
  organizerId: string;
  name: string;
  couplePrimary: string;
  coupleSecondary: string;
  createdAt: string;
}

export interface ScheduleItem {
  id: string;
  dateISO: string;          // YYYY-MM-DD
  startTime: string;        // HH:mm
  endTime: string;          // HH:mm
  timeRange: string;        // Derived display string e.g. "4:30 PM – 5:15 PM"
  title: string;
  location: string;
  description?: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  priority: 'normal' | 'important';
}

export interface RecentRsvpItem {
  id: string;
  householdName: string;
  guestsCount: number;
  status: RsvpStatus;
  updatedAt: string;
  note?: string;
}

export interface GuestEventView {
  invitationStatus: 'sent' | 'opened' | 'accepted' | 'declined';
  rsvpStatus: RsvpStatus;
  attendingCount: number;
  maxAllowedGuests: number;
  householdMembers: string[];
  accessibilityNote?: string;
  assignedTable: {
    label: string;
    zone: string;
    publishedAt: string;
  } | null;
}

export interface EventStats {
  totalInvited: number;
  confirmed: number;
  pending: number;
  declined: number;
  totalTables: number;
  totalCapacity: number;
  accessibleRequired: number;
  accessibleAvailable: number;
  warmTablesAvailable: number;
  unassignedConfirmed: number;
  seatingStatus: SeatingPlanStatus;
}

/** Public-facing organizer contact safe to expose to invited guests. */
export interface OrganizerContact {
  name: string;
  role: string;
  organization?: string;
  email: string;
  phone: string;
}

export interface WeddingEvent {
  id: string;
  weddingId: string;
  organizerId: string;
  invitedGuestIds: string[];
  status: EventStatus;
  title: string;
  functionType: EventType;
  couplePrimary: string;
  coupleSecondary: string;
  dateISO: string;          // YYYY-MM-DD
  displayDate: string;      // e.g. 24 January 2027
  startTime: string;        // HH:mm
  endTime: string;          // HH:mm
  timeRange: string;        // Derived display string e.g. "4:30 PM – 11:00 PM"
  venueName: string;
  venueAddress: string;
  expectedCapacity: number;
  rsvpDeadlineISO: string;  // YYYY-MM-DD
  rsvpDeadline: string;     // Display string e.g. 5 January 2027
  description: string;
  organizerContact: OrganizerContact;
  schedule: ScheduleItem[];
  announcements: AnnouncementItem[];
  stats?: EventStats;
  recentActivity?: RecentRsvpItem[];
  guestView?: GuestEventView;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventFormInput {
  weddingId?: string;
  title: string;
  functionType: EventType;
  couplePrimary: string;
  coupleSecondary: string;
  dateISO: string;
  startTime: string;
  endTime: string;
  venueName: string;
  venueAddress: string;
  expectedCapacity: number;
  rsvpDeadlineISO: string;
  description: string;
}

export interface ScheduleFormInput {
  title: string;
  dateISO: string;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
}

export interface HistoryRecord {
  id: string;
  eventTitle: string;
  coupleLabel: string;
  date: string;
  venue: string;
  roleContext: UserRole;
  summary: string;
  badge: string;
  badgeTone: 'success' | 'gold' | 'neutral';
  detail: string;
}

export interface ChatMessage {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
  timestamp: string;
  sourceNote?: string;
}

/* ==========================================================================
   Phase 3: Guests, Households, Invitations, RSVPs & Notifications
   ========================================================================== */

export type GuestCategory = 'Family' | 'Friends' | 'Relatives' | 'Colleagues' | 'VIP';

export type HouseholdRelationship =
  | 'Representative'
  | 'Spouse'
  | 'Parent'
  | 'Child'
  | 'Sibling'
  | 'Grandparent'
  | 'Relative'
  | 'Friend'
  | 'Colleague';

export type InvitationStatus = 'draft' | 'sent' | 'accepted' | 'revoked' | 'expired';

export interface GuestAccessibility {
  wheelchairAccessible: boolean;
  limitedMobility: boolean;
  requiresCaregiver: boolean;
  caregiverName?: string;
  specialRequests?: string;
}

export interface GuestSeatingPreferences {
  sitWithFamily: boolean;
  preferredFriendNames: string[];
  preferWarmSheltered: boolean;
  preferNearStage: boolean;
  preferQuieterArea: boolean;
}

export interface Household {
  id: string;
  eventId: string;
  organizerId: string;
  name: string;
  representativeGuestId?: string;
  maxAllowedGuests: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventGuest {
  id: string;
  eventId: string;
  organizerId: string;
  householdId: string;
  fullName: string;
  email?: string;
  phone?: string;
  relationship: HouseholdRelationship;
  category: GuestCategory;
  isRepresentative: boolean;
  invitationStatus: InvitationStatus;
  rsvpStatus: RsvpStatus;
  preferences: GuestSeatingPreferences;
  accessibility: GuestAccessibility;
  rsvpUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Invitation {
  id: string;
  eventId: string;
  organizerId: string;
  householdId: string;
  /** SHA-256 hex digest of the unpredictable invitation token. */
  tokenHash: string;
  /**
   * Development-only copy-link token for local testing without SES email delivery.
   * Production backend returns the raw token ONCE on creation and stores only tokenHash.
   */
  devRawToken?: string;
  status: InvitationStatus;
  maxAllowedGuests: number;
  expiresAt: string;
  sentAt?: string;
  acceptedAt?: string;
  revokedAt?: string;
  lastReminderAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RsvpMemberResponse {
  guestId: string;
  fullName: string;
  rsvpStatus: Exclude<RsvpStatus, 'pending'>;
  preferences: GuestSeatingPreferences;
  accessibility: GuestAccessibility;
}

export interface RsvpSubmission {
  id: string;
  eventId: string;
  householdId: string;
  submittedByName: string;
  memberResponses: RsvpMemberResponse[];
  submittedAt: string;
  updatedAt: string;
}

export type NotificationType =
  | 'invitation_generated'
  | 'rsvp_submitted'
  | 'rsvp_updated'
  | 'invitation_reminder'
  | 'deadline_approaching'
  | 'invitation_revoked';

export interface NotificationRecord {
  id: string;
  eventId: string;
  organizerId: string;
  householdId?: string;
  type: NotificationType;
  title: string;
  message: string;
  deliveryChannel: 'simulated_dev';
  createdAt: string;
}

export interface GuestFormInput {
  fullName: string;
  email: string;
  phone: string;
  householdId: string;
  newHouseholdName?: string;
  relationship: HouseholdRelationship;
  category: GuestCategory;
  isRepresentative: boolean;
  preferences: GuestSeatingPreferences;
  accessibility: GuestAccessibility;
}

export interface HouseholdFormInput {
  name: string;
  maxAllowedGuests: number;
  notes: string;
}

export interface ComputedRsvpStats {
  totalInvited: number;
  confirmed: number;
  pending: number;
  declined: number;
  totalHouseholds: number;
  pendingHouseholds: number;
  respondedHouseholds: number;
  wheelchairCount: number;
  limitedMobilityCount: number;
  caregiverCount: number;
  warmPreferredCount: number;
  nearStageCount: number;
  quietPreferredCount: number;
  familyTogetherCount: number;
  recentSubmissions: RsvpSubmission[];
}

export interface GuestDataStore {
  households: Household[];
  guests: EventGuest[];
  invitations: Invitation[];
  rsvpSubmissions: RsvpSubmission[];
  notifications: NotificationRecord[];
}

/* ==========================================================================
   Phase 4: Venue Configuration, Seating Rules & OR-Tools Seating Plans
   ========================================================================== */

export type TableShape = 'round' | 'rectangular';

export type ZoneTag =
  | 'warm_sheltered'
  | 'draught_prone'
  | 'wheelchair_accessible'
  | 'vip'
  | 'near_stage'
  | 'quiet_zone';

export type LandmarkType = 'stage' | 'entrance' | 'exit' | 'buffet' | 'ramp';

export interface VenueLandmark {
  id: string;
  type: LandmarkType;
  label: string;
  x: number; // % 0..100
  y: number;
  width: number;
  height: number;
}

export interface VenueTable {
  id: string;
  eventId: string;
  label: string;
  shape: TableShape;
  capacity: number;
  x: number; // Center X % 0..100
  y: number; // Center Y % 0..100
  zones: ZoneTag[];
  accessibleSeats: number;
  isVipReserved: boolean;
  isActive: boolean;
}

export interface VenueLayout {
  id: string;
  eventId: string;
  organizerId: string;
  name: string;
  tables: VenueTable[];
  landmarks: VenueLandmark[];
  updatedAt: string;
}

export type SeatingRuleType =
  | 'must_separate'
  | 'must_sit_together'
  | 'prefer_together'
  | 'avoid_draught'
  | 'require_warm';

export interface SeatingRule {
  id: string;
  eventId: string;
  organizerId: string;
  type: SeatingRuleType;
  guestIds: string[];
  isHard: boolean;
  reason?: string;
  createdAt: string;
}

export interface SeatingAssignment {
  guestId: string;
  tableId: string;
  reasons: string[];
}

export interface SeatingConflict {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  guestIds: string[];
  tableIds?: string[];
  suggestion?: string;
}

export interface SeatingPlanSummary {
  confirmedCount: number;
  assignedCount: number;
  unassignedCount: number;
  tablesUsed: number;
  familyCohesionPct: number;
  preferencesSatisfied: number;
  preferencesTotal: number;
  accessibilitySatisfied: number;
  accessibilityRequired: number;
}

export interface SeatingPlan {
  id: string;
  eventId: string;
  organizerId: string;
  version: number;
  status: 'draft' | 'published' | 'infeasible';
  solverStatus: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'MODEL_INVALID' | 'UNKNOWN';
  objectiveScore?: number;
  solveTimeMs: number;
  assignments: SeatingAssignment[];
  unassignedGuestIds: string[];
  conflicts: SeatingConflict[];
  summary: SeatingPlanSummary;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SeatingDataStore {
  venues: VenueLayout[];
  rules: SeatingRule[];
  plans: SeatingPlan[];
}
