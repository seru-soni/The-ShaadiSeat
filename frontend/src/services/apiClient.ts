import { APP_ENV, isAwsMode, isLocalBackendMode } from '../config/env';
import type { UserRole } from '../types/domain';
import {
  ensureValidIdToken,
  notifyAuthExpired,
  refreshCognitoSession,
  signOutCognito,
} from './cognitoClient';

export interface DevBypassUser {
  sub: string;
  email: string;
  role: UserRole;
}

const DEFAULT_DEV_USER: DevBypassUser = {
  sub: 'usr-org-01',
  email: 'meera@shaadiseat.demo',
  role: 'organizer',
};

let activeDevUser: DevBypassUser = DEFAULT_DEV_USER;

/**
 * Updates the X-Dev-User-* identity headers used strictly in `local_backend` dev mode.
 * Ignored outside development builds or when AWS Cognito mode is active.
 */
export function setActiveDevUser(user: DevBypassUser | null): void {
  if (!isLocalBackendMode || isAwsMode) return;
  activeDevUser = user ?? DEFAULT_DEV_USER;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseErrorMessage(res: Response): Promise<string> {
  let message = `Request failed (HTTP ${res.status}).`;
  try {
    const errBody = (await res.json()) as { detail?: string; message?: string };
    if (errBody.detail) message = String(errBody.detail);
    else if (errBody.message) message = String(errBody.message);
  } catch {
    try {
      const txt = await res.text();
      if (txt) message = txt;
    } catch {
      // Keep default message
    }
  }
  return message;
}

async function performFetch(
  path: string,
  options: RequestInit,
  token: string | null,
  useDevHeaders: boolean,
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else if (useDevHeaders && isLocalBackendMode) {
    headers.set('X-Dev-User-Sub', activeDevUser.sub);
    headers.set('X-Dev-User-Email', activeDevUser.email);
    headers.set('X-Dev-User-Role', activeDevUser.role);
  }
  return fetch(`${APP_ENV.apiBaseUrl}${path}`, {
    ...options,
    headers,
  });
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  includeAuth = true,
): Promise<T> {
  // Development-only local backend mode (`AUTH_MODE=dev_bypass`). Never active in prod builds.
  if (isLocalBackendMode && !isAwsMode) {
    let res: Response;
    try {
      res = await performFetch(path, options, null, includeAuth);
    } catch {
      throw new ApiError(0, 'Unable to reach the local backend server. Verify FastAPI is running on port 8009.');
    }
    if (!res.ok) {
      throw new ApiError(res.status, await parseErrorMessage(res));
    }
    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  let token: string | null = null;

  if (includeAuth) {
    token = await ensureValidIdToken();
    if (!token) {
      signOutCognito();
      notifyAuthExpired();
      throw new ApiError(401, 'Your session has expired. Please sign in again.');
    }
  }

  let res: Response;
  try {
    res = await performFetch(path, options, token, false);
  } catch {
    throw new ApiError(0, 'Unable to reach the server. Please check your connection and try again.');
  }

  // If the backend rejects the token with 401, attempt one transparent refresh & retry.
  if (includeAuth && res.status === 401) {
    const refreshed = await refreshCognitoSession();
    if (refreshed?.idToken) {
      try {
        res = await performFetch(path, options, refreshed.idToken, false);
      } catch {
        throw new ApiError(0, 'Unable to reach the server after refreshing your session.');
      }
    }
    if (!refreshed?.idToken || res.status === 401) {
      signOutCognito();
      notifyAuthExpired();
      throw new ApiError(401, 'Your session has expired. Please sign in again.');
    }
  }

  if (!res.ok) {
    const message = await parseErrorMessage(res);
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}
