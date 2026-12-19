'use client';

import { useSyncExternalStore } from 'react';
import {
  isNativeAppUserAgent,
  MOBILE_MARKER_COOKIE,
  MobileMarker,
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

export const readMobileMarker = (): MobileMarker | null => {
  if (typeof document === 'undefined') {
    return null;
  }
  const hit = document.cookie
    .split('; ')
    .find((c) => c.startsWith(MOBILE_MARKER_COOKIE + '='));
  return parseMobileMarker(hit ? hit.split('=')[1] : null);
};

export const writeMobileMarker = (marker: MobileMarker) => {
  if (typeof document === 'undefined') {
    return;
  }
  const secure = window.location.protocol === 'https:' ? ';secure' : '';
  document.cookie = `${MOBILE_MARKER_COOKIE}=${marker};path=/;max-age=1800;samesite=lax${secure}`;
};

export const clearMobileMarker = () => {
  if (typeof document === 'undefined') {
    return;
  }
  document.cookie = `${MOBILE_MARKER_COOKIE}=;path=/;max-age=0;samesite=lax`;
};
