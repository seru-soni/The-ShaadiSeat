import type {
  EventFormInput,
  ProfileUpdateInput,
  ScheduleFormInput,
} from '../types/domain';

export type FieldErrors<T extends string = string> = Partial<Record<T, string>>;

export function validateEventInput(input: EventFormInput): FieldErrors<keyof EventFormInput> {
  const errors: FieldErrors<keyof EventFormInput> = {};

  if (input.title.trim().length < 2) {
    errors.title = 'Enter an event or function name (at least 2 characters).';
  }
  if (input.couplePrimary.trim().length < 1) {
    errors.couplePrimary = 'Enter the first partner’s name.';
  }
  if (input.coupleSecondary.trim().length < 1) {
    errors.coupleSecondary = 'Enter the second partner’s name.';
  }
  if (!input.dateISO) {
    errors.dateISO = 'Select the event date.';
  }
  if (!input.startTime) {
    errors.startTime = 'Select a start time.';
  }
  if (!input.endTime) {
    errors.endTime = 'Select an end time.';
  } else if (input.startTime && input.endTime <= input.startTime) {
    errors.endTime = 'End time must be after start time.';
  }
  if (input.venueName.trim().length < 2) {
    errors.venueName = 'Enter the venue name.';
  }
  if (input.venueAddress.trim().length < 5) {
    errors.venueAddress = 'Enter a complete venue address.';
  }
  if (!Number.isFinite(input.expectedCapacity) || input.expectedCapacity < 1 || input.expectedCapacity > 400) {
    errors.expectedCapacity = 'Expected capacity must be between 1 and 400 guests.';
  }
  if (!input.rsvpDeadlineISO) {
    errors.rsvpDeadlineISO = 'Select an RSVP deadline.';
  } else if (input.dateISO && input.rsvpDeadlineISO > input.dateISO) {
    errors.rsvpDeadlineISO = 'RSVP deadline should be on or before the event date.';
  }

  return errors;
}

export function validateScheduleInput(input: ScheduleFormInput): FieldErrors<keyof ScheduleFormInput> {
  const errors: FieldErrors<keyof ScheduleFormInput> = {};

  if (input.title.trim().length < 2) {
    errors.title = 'Enter an activity name.';
  }
  if (!input.dateISO) {
    errors.dateISO = 'Select a date.';
  }
  if (!input.startTime) {
    errors.startTime = 'Select a start time.';
  }
  if (!input.endTime) {
    errors.endTime = 'Select an end time.';
  } else if (input.startTime && input.endTime <= input.startTime) {
    errors.endTime = 'End time must be after start time.';
  }
  if (input.location.trim().length < 2) {
    errors.location = 'Enter the location or hall.';
  }

  return errors;
}

export function validateProfileInput(input: ProfileUpdateInput): FieldErrors<keyof ProfileUpdateInput> {
  const errors: FieldErrors<keyof ProfileUpdateInput> = {};

  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Enter your full name.';
  }
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(input.username.trim())) {
    errors.username = 'Username must be 3–32 characters (letters, numbers, ., _, -).';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (input.phone.trim() && input.phone.trim().length < 7) {
    errors.phone = 'Enter a valid phone number or leave blank.';
  }

  return errors;
}
import type { GuestFormInput, HouseholdFormInput } from '../types/domain';

export function validateGuestInput(
  input: GuestFormInput,
  requireHouseholdName = false,
): FieldErrors<keyof GuestFormInput> {
  const errors: FieldErrors<keyof GuestFormInput> = {};

  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Enter the guest’s full name.';
  }
  if (input.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address or leave blank.';
  }
  if (input.phone.trim() && input.phone.trim().length < 7) {
    errors.phone = 'Enter a valid phone number or leave blank.';
  }
  if (requireHouseholdName) {
    if (!input.newHouseholdName || input.newHouseholdName.trim().length < 2) {
      errors.newHouseholdName = 'Enter a household / family name.';
    }
  } else if (!input.householdId) {
    errors.householdId = 'Select a household or create a new one.';
  }
  if (input.accessibility.requiresCaregiver && !(input.accessibility.caregiverName ?? '').trim()) {
    errors.accessibility = 'Please specify the caregiver or companion name.';
  }

  return errors;
}

export function validateHouseholdInput(input: HouseholdFormInput): FieldErrors<keyof HouseholdFormInput> {
  const errors: FieldErrors<keyof HouseholdFormInput> = {};

  if (input.name.trim().length < 2) {
    errors.name = 'Enter a household or family name.';
  }
  if (!Number.isFinite(input.maxAllowedGuests) || input.maxAllowedGuests < 1 || input.maxAllowedGuests > 20) {
    errors.maxAllowedGuests = 'Allowed guests must be between 1 and 20.';
  }

  return errors;
}
