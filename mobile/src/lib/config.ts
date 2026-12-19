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

// QA builds only: the staging site sits behind HTTP basic auth. Set EXPO_PUBLIC_QA_BASIC_AUTH="user:password" in the
// shell for a local test build. Never set it for a store build (EXPO_PUBLIC_* values are readable in the app bundle).
const qaAuth = process.env.EXPO_PUBLIC_QA_BASIC_AUTH || '';
const qaSplit = qaAuth.indexOf(':');
export const QA_BASIC_AUTH: { username: string; password: string } | undefined =
  qaSplit > 0 ? { username: qaAuth.slice(0, qaSplit), password: qaAuth.slice(qaSplit + 1) } : undefined;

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
