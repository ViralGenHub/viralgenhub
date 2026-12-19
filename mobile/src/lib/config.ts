// Build-time configuration. EXPO_PUBLIC_* values are inlined by Expo at bundle time.
const DEFAULT_BASE_URL = 'https://app.viralgenhub.com';

const trimSlash = (value: string): string => value.replace(/\/+$/, '');

export const BASE_URL: string = trimSlash(
  process.env.EXPO_PUBLIC_BASE_URL || DEFAULT_BASE_URL
);

// On prod the backend is served from the same host under /api
// (NEXT_PUBLIC_BACKEND_URL is https://<host>/api, see docker-compose.yaml).
export const API_URL: string = trimSlash(
  process.env.EXPO_PUBLIC_API_URL || `${BASE_URL}/api`
);

export const APP_SCHEME = 'viralgenhub';
export const APP_REDIRECT = `${APP_SCHEME}://`;

// Real web paths, read from apps/frontend/src/app/(app)/(site) and auth.
export const PATHS = {
  calendar: '/launches',
  ideas: '/ideas',
  analytics: '/analytics',
  login: '/auth/login',
  // Account deletion lives in the Global Settings tab (settings/delete-account.component.tsx).
  accountSettings: '/settings?tab=global_settings',
} as const;

export const SESSION_LOCK_MS = 5 * 60 * 1000;
