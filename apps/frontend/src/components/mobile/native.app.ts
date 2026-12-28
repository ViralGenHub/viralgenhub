'use client';

import { useSyncExternalStore } from 'react';
import {
  isNativeAppUserAgent,
  isValidChallenge,
  MOBILE_CHALLENGE_COOKIE,
  MOBILE_MARKER_COOKIE,
  MOBILE_MARKER_MAX_AGE_S,
  MOBILE_MARKER_PATH,
  MobileMarker,
  mobileMarkerCookieDomain,
  parseMobileMarker,
} from '@gitroom/helpers/utils/mobile.app';

// Non-hook check for event handlers. Always false on the server.
export const isNativeAppRuntime = (): boolean =>
  typeof navigator !== 'undefined' && isNativeAppUserAgent(navigator.userAgent);

const subscribe = (): (() => void) => () => undefined;

// True inside the ViralGenHub native app (user agent contains
// `ViralGenHubApp/`). SSR-safe: the server and the first client render say
// false, then the client re-renders with the real answer without a hydration
// mismatch.
export const useIsNativeApp = (): boolean =>
  useSyncExternalStore(subscribe, isNativeAppRuntime, () => false);

export type NativeAppMessage =
  | { type: 'oauth-login'; provider: string }
  | { type: 'connect-channel'; path: string };

// Sends a message to the app shell. Returns false when there is no app.
export const postToApp = (message: NativeAppMessage): boolean => {
  if (!isNativeAppRuntime()) {
    return false;
  }
  const rn = (typeof window !== 'undefined' ? (window as any) : {})
    .ReactNativeWebView;
  if (rn && typeof rn.postMessage === 'function') {
    rn.postMessage(JSON.stringify(message));
    return true;
  }
  return false;
};

// ---- the vgh_mobile marker (phone's ordinary browser, mid hand-off) -----------------

const readCookie = (name: string): string | null => {
  if (typeof document === 'undefined') {
    return null;
  }
  const hit = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return hit ? hit.slice(name.length + 1) : null;
};

// Same name, domain, path and lifetime the backend and the proxy use (one
// definition in mobile.app.ts), so what any of them sets, any of them can clear.
const writeCookie = (name: string, value: string, maxAge: number) => {
  const domain = mobileMarkerCookieDomain(window.location.hostname);
  const secure = window.location.protocol === 'https:' ? ';secure' : '';
  document.cookie =
    `${name}=${value};path=${MOBILE_MARKER_PATH};max-age=${maxAge};samesite=lax` +
    `${domain ? `;domain=${domain}` : ''}${secure}`;
};

export const readMobileMarker = (): MobileMarker | null =>
  parseMobileMarker(readCookie(MOBILE_MARKER_COOKIE));

export const readMobileChallenge = (): string | null => {
  const c = readCookie(MOBILE_CHALLENGE_COOKIE);
  return isValidChallenge(c) ? c : null;
};

// `challenge` (the app's PKCE challenge) is kept next to the marker
export const writeMobileMarker = (marker: MobileMarker, challenge?: string | null) => {
  if (typeof document === 'undefined') {
    return;
  }
  writeCookie(MOBILE_MARKER_COOKIE, marker, MOBILE_MARKER_MAX_AGE_S);
  if (isValidChallenge(challenge)) {
    writeCookie(MOBILE_CHALLENGE_COOKIE, challenge, MOBILE_MARKER_MAX_AGE_S);
  }
};

export const clearMobileMarker = () => {
  if (typeof document === 'undefined') {
    return;
  }
  writeCookie(MOBILE_MARKER_COOKIE, '', 0);
  writeCookie(MOBILE_CHALLENGE_COOKIE, '', 0);
};
