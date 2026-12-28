'use client';

import { postToApp } from '@gitroom/frontend/components/mobile/native.app';
import { buildConnectPath } from '@gitroom/frontend/components/mobile/connect.path';

// The one place every "connect / reconnect a channel" button asks first: inside
// the native app the provider's sign-in must open in the phone's own browser
// (Google and others refuse WebViews), so the app is told which web path starts
// the flow. Returns true when the app took over; the caller then stops.
export const connectInApp = (apiPath: string): boolean =>
  postToApp({ type: 'connect-channel', path: buildConnectPath(apiPath) });
