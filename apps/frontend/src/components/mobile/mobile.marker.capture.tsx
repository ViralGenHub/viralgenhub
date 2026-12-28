'use client';

import { FC, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import {
  isNativeAppRuntime,
  writeMobileMarker,
} from '@gitroom/frontend/components/mobile/native.app';
import {
  isValidChallenge,
  MobileViaProvider,
  parseMobileMarker,
  parseVia,
} from '@gitroom/helpers/utils/mobile.app';

const VIA_DONE = 'vgh_mobile_via_done';

// The app opens `/auth?mobile=login&challenge=<C>[&via=<PROVIDER>]` in the
// phone's browser. Remember the marker and the challenge in cookies (10
// minutes) so the web app knows to go to /mobile/return after login, and start
// the provider the person already picked in the app, once.
// Ignored inside the app itself (it has no use for the marker).
export const MobileMarkerCapture: FC = () => {
  const params = useSearchParams();
  const fetch = useFetch();
  const { isGeneral, genericOauth, googleLogin, appleClientId } = useVariables();
  const marker = parseMobileMarker(params.get('mobile'));
  const challenge = params.get('challenge');
  const via = parseVia(params.get('via'));

  useEffect(() => {
    if (marker !== 'login' || isNativeAppRuntime()) {
      return;
    }
    writeMobileMarker('login', isValidChallenge(challenge) ? challenge : null);

    // only providers this page shows, same conditions as the sign-in form
    const shown: Record<MobileViaProvider, boolean> = {
      GENERIC: !!isGeneral && !!genericOauth,
      GITHUB: !isGeneral,
      GOOGLE: !!isGeneral && !genericOauth && !!googleLogin,
      APPLE: !!isGeneral && !genericOauth && !!appleClientId,
    };
    if (!via || !shown[via] || !isValidChallenge(challenge)) {
      return;
    }
    // once: remember in this tab and take `via` out of the address
    try {
      if (sessionStorage.getItem(VIA_DONE)) {
        return;
      }
      sessionStorage.setItem(VIA_DONE, '1');
    } catch {
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('via');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    (async () => {
      try {
        const res = await fetch(`/auth/oauth/${via}`);
        if (!res.ok) {
          return;
        }
        const link = await res.text();
        if (/^https:\/\//.test(link)) {
          window.location.href = link;
        }
      } catch {
        // the person can still tap the provider button
      }
    })();
  }, [marker, challenge, via]);
  return null;
};
