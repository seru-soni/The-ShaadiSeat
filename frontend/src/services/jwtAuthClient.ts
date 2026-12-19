import { APP_ENV } from '../config/env';
import type { User, UserRole } from '../types/domain';

export interface JwtSession {
  accessToken: string;
  refreshToken: string;
  sub: string;
  email: string;
  role: UserRole;
  expiresAt: number;
}

const JWT_STORAGE_KEY = 'shaadi_jwt_session_v1';
const EXPIRY_BUFFER_MS = 60_000;

type ExpiredListener = () => void;
const expiredListeners = new Set<ExpiredListener>();
let inFlightRefresh: Promise<JwtSession | null> | null = null;

export function subscribeJwtAuthExpired(listener: ExpiredListener): () => void {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

export function notifyJwtAuthExpired(): void {
  expiredListeners.forEach((l) => {
    try {
      l();
    } catch {
      // Never break cleanup
    }
  });
}

function decodeClaims(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new Error('Invalid JWT format.');
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

function loadRawJwtSession(): JwtSession | null {
  try {
    const raw = window.sessionStorage.getItem(JWT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<JwtSession>;
    if (!parsed || typeof parsed.accessToken !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return parsed as JwtSession;
  } catch {
    return null;
  }
}

export function isJwtSessionExpired(session: JwtSession): boolean {
  return Date.now() >= session.expiresAt - EXPIRY_BUFFER_MS;
}

export function hasStoredJwtSession(): boolean {
  const raw = loadRawJwtSession();
  if (!raw) return false;
  return !isJwtSessionExpired(raw) || Boolean(raw.refreshToken);
}

export function saveJwtSession(session: JwtSession | null): void {
  try {
    if (session) {
      window.sessionStorage.setItem(JWT_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(JWT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function toSession(data: {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}): JwtSession {
  const claims = decodeClaims(data.accessToken);
  const role: UserRole = String(claims.role).toLowerCase() === 'organizer' ? 'organizer' : 'guest';
  return {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    sub: String(claims.sub ?? ''),
    email: String(claims.email ?? '').toLowerCase(),
    role,
    expiresAt: Date.now() + Number(data.expiresIn || 1800) * 1000,
  };
}

export async function signInWithJwt(
  email: string,
  password: string,
): Promise<{ session: JwtSession; user: Partial<User> }> {
  const res = await fetch(`${APP_ENV.apiBaseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  const data = (await res.json()) as {
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
    user?: Partial<User>;
    detail?: string;
  };
  if (!res.ok || !data.accessToken || !data.refreshToken) {
    throw new Error(data.detail || 'Invalid email or password.');
  }
  const session = toSession({
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    expiresIn: data.expiresIn ?? 1800,
  });
  saveJwtSession(session);
  return { session, user: data.user ?? {} };
}

export async function refreshJwtSession(): Promise<JwtSession | null> {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    const current = loadRawJwtSession();
    if (!current?.refreshToken) {
      saveJwtSession(null);
      return null;
    }
    try {
      const res = await fetch(`${APP_ENV.apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (!res.ok) {
        saveJwtSession(null);
        return null;
      }
      const data = (await res.json()) as {
        accessToken?: string;
        refreshToken?: string;
        expiresIn?: number;
      };
      if (!data.accessToken || !data.refreshToken) {
        saveJwtSession(null);
        return null;
      }
      const next = toSession({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn ?? 1800,
      });
      saveJwtSession(next);
      return next;
    } catch {
      saveJwtSession(null);
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export async function ensureValidJwtSession(): Promise<JwtSession | null> {
  const raw = loadRawJwtSession();
  if (!raw) return null;
  if (!isJwtSessionExpired(raw)) return raw;
  return refreshJwtSession();
}

export async function ensureValidJwtAccessToken(): Promise<string | null> {
  const s = await ensureValidJwtSession();
  return s?.accessToken ?? null;
}

export function signOutJwt(): void {
  saveJwtSession(null);
}
