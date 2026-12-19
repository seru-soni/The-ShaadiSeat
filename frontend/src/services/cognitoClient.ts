import { APP_ENV } from '../config/env';
import type { UserRole } from '../types/domain';

export interface CognitoSession {
  idToken: string;
  accessToken: string;
  refreshToken?: string;
  sub: string;
  email: string;
  role: UserRole;
  expiresAt: number;
}

const TOKEN_STORAGE_KEY = 'shaadi_aws_cognito_tokens_v1';
const EXPIRY_BUFFER_MS = 60_000;

type AuthExpiredListener = () => void;
const authExpiredListeners = new Set<AuthExpiredListener>();
let inFlightRefresh: Promise<CognitoSession | null> | null = null;

export function subscribeAuthExpired(listener: AuthExpiredListener): () => void {
  authExpiredListeners.add(listener);
  return () => {
    authExpiredListeners.delete(listener);
  };
}

export function notifyAuthExpired(): void {
  authExpiredListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never allow listener errors to break auth cleanup.
    }
  });
}

function cognitoEndpoint(): string {
  return `https://cognito-idp.${APP_ENV.cognitoRegion}.amazonaws.com/`;
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new Error('Invalid JWT format.');
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function cognitoRequest(target: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(cognitoEndpoint(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`,
    },
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response body
  }
  if (!res.ok) {
    const msg = String(data.message || data.__type || 'Authentication request failed.');
    throw new Error(msg);
  }
  return data;
}

function buildSessionFromResult(authResult: Record<string, unknown>, existingRefresh?: string): CognitoSession {
  const idToken = String(authResult.IdToken ?? '');
  const accessToken = String(authResult.AccessToken ?? '');
  if (!idToken) {
    throw new Error('Authentication response did not include an ID token.');
  }
  const refreshToken = authResult.RefreshToken ? String(authResult.RefreshToken) : existingRefresh;
  const expiresIn = Number(authResult.ExpiresIn ?? 3600);
  const claims = decodeJwtPayload(idToken);
  const rawGroups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'] : [];
  const role: UserRole = rawGroups.some((g) => String(g).toLowerCase() === 'organizer') ? 'organizer' : 'guest';

  return {
    idToken,
    accessToken,
    refreshToken,
    sub: String(claims.sub ?? ''),
    email: String(claims.email ?? '').toLowerCase(),
    role,
    expiresAt: Date.now() + expiresIn * 1000,
  };
}

function loadRawCognitoSession(): CognitoSession | null {
  try {
    const raw = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CognitoSession>;
    if (!parsed || typeof parsed.idToken !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return parsed as CognitoSession;
  } catch {
    return null;
  }
}

export function isSessionExpired(session: CognitoSession): boolean {
  return Date.now() >= session.expiresAt - EXPIRY_BUFFER_MS;
}

export function hasStoredCognitoSession(): boolean {
  const raw = loadRawCognitoSession();
  if (!raw) return false;
  return !isSessionExpired(raw) || Boolean(raw.refreshToken);
}

export function loadStoredCognitoSession(): CognitoSession | null {
  const raw = loadRawCognitoSession();
  if (!raw || !raw.idToken || isSessionExpired(raw)) return null;
  return raw;
}

export function saveCognitoSession(session: CognitoSession | null): void {
  try {
    if (session) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getActiveIdToken(): string | null {
  return loadStoredCognitoSession()?.idToken ?? null;
}

/**
 * Refreshes the active Cognito session using REFRESH_TOKEN_AUTH.
 * Deduplicates concurrent refresh calls so parallel API requests issue a single refresh.
 * Clears stored tokens and returns null if the refresh token is missing, invalid, or expired.
 */
export async function refreshCognitoSession(): Promise<CognitoSession | null> {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    const current = loadRawCognitoSession();
    if (!current?.refreshToken || !APP_ENV.cognitoClientId) {
      signOutCognito();
      return null;
    }
    try {
      const data = await cognitoRequest('InitiateAuth', {
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        ClientId: APP_ENV.cognitoClientId,
        AuthParameters: {
          REFRESH_TOKEN: current.refreshToken,
        },
      });
      const authResult = data.AuthenticationResult as Record<string, unknown> | undefined;
      if (!authResult) {
        signOutCognito();
        return null;
      }
      const next = buildSessionFromResult(authResult, current.refreshToken);
      saveCognitoSession(next);
      return next;
    } catch {
      signOutCognito();
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

/**
 * Restores a valid Cognito session, automatically refreshing an expired ID token
 * if a refresh token is present. Returns null if no valid session can be recovered.
 */
export async function ensureValidCognitoSession(): Promise<CognitoSession | null> {
  const raw = loadRawCognitoSession();
  if (!raw) return null;
  if (!isSessionExpired(raw)) return raw;
  return refreshCognitoSession();
}

export async function ensureValidIdToken(): Promise<string | null> {
  const session = await ensureValidCognitoSession();
  return session?.idToken ?? null;
}

export async function signInWithCognito(email: string, password: string): Promise<CognitoSession> {
  const data = await cognitoRequest('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: APP_ENV.cognitoClientId,
    AuthParameters: {
      USERNAME: email.trim().toLowerCase(),
      PASSWORD: password,
    },
  });
  const authResult = data.AuthenticationResult as Record<string, unknown> | undefined;
  if (!authResult) {
    throw new Error('Additional authentication challenge required (e.g. NEW_PASSWORD_REQUIRED).');
  }
  const session = buildSessionFromResult(authResult);
  saveCognitoSession(session);
  return session;
}

export async function requestCognitoPasswordReset(email: string): Promise<void> {
  await cognitoRequest('ForgotPassword', {
    ClientId: APP_ENV.cognitoClientId,
    Username: email.trim().toLowerCase(),
  });
}

export function signOutCognito(): void {
  saveCognitoSession(null);
}
