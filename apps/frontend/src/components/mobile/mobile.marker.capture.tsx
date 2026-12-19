'use client';

import { FC, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { writeMobileMarker } from '@gitroom/frontend/components/mobile/native.app';
import { parseMobileMarker } from '@gitroom/helpers/utils/mobile.app';

// The app opens `/auth?mobile=login` in the phone's browser. Remember that in
// the marker cookie so the web app knows to go to /mobile/return after login.
// Ignored inside the app itself (it has no use for the marker).
export const MobileMarkerCapture: FC = () => {
  const params = useSearchParams();
  const marker = parseMobileMarker(params.get('mobile'));
  useEffect(() => {
    if (marker === 'login') {
      writeMobileMarker('login');
    }
  }, [marker]);
  return null;
};
