export type DataMode = 'local' | 'local_backend' | 'api' | 'aws';

export const APP_ENV = {
  dataMode: ((import.meta.env.VITE_DATA_MODE as string | undefined) || 'local') as DataMode,
  apiBaseUrl:
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    (import.meta.env.VITE_OPTIMIZER_API_URL as string | undefined) ||
    '/api/optimizer',
  cognitoRegion: (import.meta.env.VITE_COGNITO_REGION as string | undefined) || 'ap-south-1',
  cognitoUserPoolId: (import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined) || '',
  cognitoClientId: (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined) || '',
};

/**
 * Self-hosted JWT production mode (password-hash + signed HS256 JWT on FastAPI,
 * works with MongoDB Atlas or DynamoDB with zero AWS Cognito requirement).
 */
export const isJwtApiMode = APP_ENV.dataMode === 'api';

/**
 * Production AWS mode (Cognito JWT + DynamoDB-backed FastAPI).
 */
export const isAwsMode =
  APP_ENV.dataMode === 'aws' &&
  Boolean(APP_ENV.cognitoUserPoolId && APP_ENV.cognitoClientId);

/**
 * Development-only local backend mode (FastAPI AUTH_MODE=dev_bypass + DynamoDB Local).
 * Hard-guarded by `import.meta.env.DEV` so it can NEVER be enabled in production builds.
 */
export const isLocalBackendMode =
  import.meta.env.DEV && APP_ENV.dataMode === 'local_backend';

/**
 * True when domain contexts (Event, Guest, Seating, History, Assistant) talk to FastAPI.
 */
export const isRemoteApiMode = isJwtApiMode || isAwsMode || isLocalBackendMode;
