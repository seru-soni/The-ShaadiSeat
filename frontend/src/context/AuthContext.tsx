import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isAwsMode, isLocalBackendMode } from '../config/env';
import { DEMO_USERS } from '../data/sampleData';
import { apiRequest, setActiveDevUser } from '../services/apiClient';
import {
  ensureValidCognitoSession,
  hasStoredCognitoSession,
  requestCognitoPasswordReset,
  signInWithCognito,
  signOutCognito,
  subscribeAuthExpired,
} from '../services/cognitoClient';
import { hydrateUserProfile, saveProfileUpdate } from '../services/profileService';
import { validateProfileInput } from '../services/validation';
import type { ProfileUpdateInput, User, UserRole } from '../types/domain';
import { getInitials } from '../utils/countdown';

type AuthResult = { ok: boolean; error?: string };

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  isDemoMode: boolean;
  login: (email: string, password: string, preferredRole?: UserRole) => Promise<AuthResult>;
  loginAsDemo: (role: UserRole) => void;
  activateInvitation: (token: string, fullName: string, password: string) => AuthResult;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  updateProfile: (input: ProfileUpdateInput) => Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }>;
  switchDemoRole: (role: UserRole) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STORAGE_KEY = 'shaadi_phase1_demo_session';

function normalizeApiProfile(raw: Partial<User>, fallbackSub: string, fallbackEmail: string, fallbackRole: UserRole): User {
  const fullName = raw.fullName || fallbackEmail.split('@')[0] || 'User';
  return {
    id: raw.id || fallbackSub,
    fullName,
    username: raw.username || fallbackEmail.split('@')[0] || 'user',
    email: raw.email || fallbackEmail,
    phone: raw.phone,
    role: raw.role || fallbackRole,
    initials: raw.initials || getInitials(fullName),
    photoDataUrl: raw.photoDataUrl,
    organization: raw.organization,
    hostRoleTitle: raw.hostRoleTitle,
    hostBio: raw.hostBio,
    householdName: raw.householdName,
    familyGroupName: raw.familyGroupName,
    familyMembersNote: raw.familyMembersNote,
    settings: raw.settings ?? { emailNotifications: true, scheduleAlerts: true, language: 'en-IN' },
    updatedAt: raw.updatedAt,
  };
}

function readInitialLocalUser(): User | null {
  if (isAwsMode) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<User>;
    if (parsed && (parsed.role === 'organizer' || parsed.role === 'guest') && parsed.email) {
      const base = DEMO_USERS[parsed.role];
      return hydrateUserProfile({
        ...base,
        ...parsed,
        id: base.id,
        role: base.role,
        settings: { ...base.settings, ...(parsed.settings ?? {}) },
      });
    }
    return null;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const initial = readInitialLocalUser();
    if (isLocalBackendMode && initial) {
      setActiveDevUser({ sub: initial.id, email: initial.email, role: initial.role });
    }
    return initial;
  });
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(
    () => isAwsMode && hasStoredCognitoSession(),
  );

  // Immediately clear user state if any authenticated API call encounters an unrecoverable 401.
  useEffect(() => {
    if (!isAwsMode) return;
    return subscribeAuthExpired(() => {
      setUser(null);
      setIsAuthLoading(false);
    });
  }, []);

  // Restore or refresh active Cognito session on page load in AWS mode.
  useEffect(() => {
    if (!isAwsMode) return;
    if (!hasStoredCognitoSession()) return;
    let active = true;
    (async () => {
      const session = await ensureValidCognitoSession();
      if (!active) return;
      if (!session) {
        signOutCognito();
        setUser(null);
        setIsAuthLoading(false);
        return;
      }
      try {
        const profile = await apiRequest<Partial<User>>('/profile', { method: 'GET' });
        if (active) {
          setUser(normalizeApiProfile(profile, session.sub, session.email, session.role));
        }
      } catch {
        if (active) {
          signOutCognito();
          setUser(null);
        }
      } finally {
        if (active) setIsAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistLocalSession = useCallback((next: User | null) => {
    if (isLocalBackendMode) {
      setActiveDevUser(next ? { sub: next.id, email: next.email, role: next.role } : null);
    }
    setUser(next);
    if (isAwsMode) return;
    try {
      if (next) {
        // Store only non-sensitive session identity (never passwords).
        const { id, role, email } = next;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ id, role, email }));
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors.
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string, preferredRole: UserRole = 'organizer'): Promise<AuthResult> => {
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail || !trimmedEmail.includes('@')) {
        return { ok: false, error: 'Please enter a valid email address.' };
      }
      if (password.trim().length < 6) {
        return { ok: false, error: 'Password must be at least 6 characters.' };
      }

      if (isAwsMode) {
        try {
          const session = await signInWithCognito(trimmedEmail, password);
          const profile = await apiRequest<Partial<User>>('/profile', { method: 'GET' });
          setUser(normalizeApiProfile(profile, session.sub, session.email, session.role));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Sign-in failed.' };
        }
      }

      const resolvedRole: UserRole =
        trimmedEmail.includes('guest') || trimmedEmail.includes('sharma')
          ? 'guest'
          : preferredRole;
      const hydrated = hydrateUserProfile(DEMO_USERS[resolvedRole]);
      persistLocalSession({
        ...hydrated,
        email: hydrated.updatedAt ? hydrated.email : trimmedEmail,
      });
      return { ok: true };
    },
    [persistLocalSession],
  );

  const loginAsDemo = useCallback(
    (role: UserRole) => {
      if (isAwsMode) return; // Disabled in AWS mode.
      persistLocalSession(hydrateUserProfile(DEMO_USERS[role]));
    },
    [persistLocalSession],
  );

  const activateInvitation = useCallback(
    (token: string, fullName: string, password: string): AuthResult => {
      if (isAwsMode) {
        return {
          ok: false,
          error: 'In AWS mode, please open your unique invitation link (/invite/...) or sign in with your Cognito account.',
        };
      }
      if (token.trim().length < 6) {
        return { ok: false, error: 'Please enter a valid invitation code (at least 6 characters).' };
      }
      if (fullName.trim().length < 2) {
        return { ok: false, error: 'Please enter your full name.' };
      }
      if (password.trim().length < 8) {
        return { ok: false, error: 'Choose a password with at least 8 characters.' };
      }
      const cleanName = fullName.trim();
      const base = hydrateUserProfile(DEMO_USERS.guest);
      persistLocalSession({
        ...base,
        fullName: cleanName,
        initials: getInitials(cleanName),
      });
      return { ok: true };
    },
    [persistLocalSession],
  );

  const requestPasswordReset = useCallback(async (email: string): Promise<AuthResult> => {
    if (!email.trim() || !email.includes('@')) {
      return { ok: false, error: 'Enter the email address associated with your account.' };
    }
    if (isAwsMode) {
      try {
        await requestCognitoPasswordReset(email);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Password reset failed.' };
      }
    }
    return { ok: true };
  }, []);

  const updateProfile = useCallback(
    async (input: ProfileUpdateInput) => {
      if (!user) return { ok: false, error: 'You must be signed in to update your profile.' };
      const fieldErrors = validateProfileInput(input);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, error: 'Please review the highlighted fields.', fieldErrors };
      }
      try {
        if (isAwsMode) {
          const saved = await apiRequest<Partial<User>>('/profile', {
            method: 'PUT',
            body: JSON.stringify({
              ...input,
              initials: getInitials(input.fullName),
            }),
          });
          setUser(normalizeApiProfile(saved, user.id, user.email, user.role));
          return { ok: true };
        }
        const updated = await saveProfileUpdate(user, user.id, input);
        persistLocalSession(updated);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not save profile.' };
      }
    },
    [user, persistLocalSession],
  );

  const switchDemoRole = useCallback(
    (role: UserRole) => {
      if (isAwsMode) return; // Disabled in AWS mode.
      persistLocalSession(hydrateUserProfile(DEMO_USERS[role]));
    },
    [persistLocalSession],
  );

  const logout = useCallback(() => {
    if (isAwsMode) {
      signOutCognito();
      setUser(null);
      return;
    }
    persistLocalSession(null);
  }, [persistLocalSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isAuthLoading,
      isDemoMode: !isAwsMode,
      login,
      loginAsDemo,
      activateInvitation,
      requestPasswordReset,
      updateProfile,
      switchDemoRole,
      logout,
    }),
    [user, isAuthLoading, login, loginAsDemo, activateInvitation, requestPasswordReset, updateProfile, switchDemoRole, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
