import type { ProfileUpdateInput, User } from '../types/domain';
import { getInitials } from '../utils/countdown';
import { canEditProfile } from './permissions';

/**
 * Development-only profile persistence adapter.
 * Stores permitted profile fields ONLY — never passwords or tokens.
 * Live Cognito + DynamoDB profile sync replaces this in Phase 6.
 */
const PROFILES_KEY = 'shaadi_phase2_dev_profiles_v1';

type ProfileMap = Record<string, Partial<User>>;

function readProfiles(): ProfileMap {
  try {
    const raw = window.localStorage.getItem(PROFILES_KEY);
    if (!raw) return {};
    return (JSON.parse(raw) as ProfileMap) ?? {};
  } catch {
    return {};
  }
}

function writeProfiles(map: ProfileMap): void {
  try {
    window.localStorage.setItem(PROFILES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues.
  }
}

export function hydrateUserProfile(base: User): User {
  const stored = readProfiles()[base.id];
  if (!stored) return base;
  return {
    ...base,
    ...stored,
    // Always preserve server-controlled fields (id & role).
    id: base.id,
    role: base.role,
    settings: {
      ...base.settings,
      ...(stored.settings ?? {}),
    },
  };
}

export async function saveProfileUpdate(
  actor: User,
  targetUserId: string,
  input: ProfileUpdateInput,
): Promise<User> {
  if (!canEditProfile(actor, targetUserId)) {
    throw new Error('Unauthorized: you can only edit your own profile.');
  }
  await new Promise((resolve) => setTimeout(resolve, 140));

  const updated: User = {
    ...actor,
    fullName: input.fullName.trim(),
    username: input.username.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim() || undefined,
    initials: getInitials(input.fullName),
    photoDataUrl: input.photoDataUrl,
    settings: { ...input.settings },
    updatedAt: new Date().toISOString(),
    ...(actor.role === 'organizer'
      ? {
          organization: input.organization?.trim() || undefined,
          hostRoleTitle: input.hostRoleTitle?.trim() || undefined,
          hostBio: input.hostBio?.trim() || undefined,
        }
      : {
          familyGroupName: input.familyGroupName?.trim() || undefined,
          familyMembersNote: input.familyMembersNote?.trim() || undefined,
          householdName: input.familyGroupName?.trim() || actor.householdName,
        }),
  };

  const map = readProfiles();
  map[actor.id] = {
    fullName: updated.fullName,
    username: updated.username,
    email: updated.email,
    phone: updated.phone,
    initials: updated.initials,
    photoDataUrl: updated.photoDataUrl,
    organization: updated.organization,
    hostRoleTitle: updated.hostRoleTitle,
    hostBio: updated.hostBio,
    householdName: updated.householdName,
    familyGroupName: updated.familyGroupName,
    familyMembersNote: updated.familyMembersNote,
    settings: updated.settings,
    updatedAt: updated.updatedAt,
  };
  writeProfiles(map);

  return updated;
}
