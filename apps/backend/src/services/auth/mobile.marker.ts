import { Response } from 'express';
import {
  MOBILE_MARKER_COOKIE,
  MOBILE_MARKER_MAX_AGE_S,
  MOBILE_MARKER_PATH,
  MobileMarker,
  mobileMarkerCookieDomain,
} from '@gitroom/helpers/utils/mobile.app';

// Same name, domain, path and lifetime as the web side uses (see
// mobile.app.ts), so a cookie set here can be cleared there and the other way.
const attrs = () => ({
  domain: mobileMarkerCookieDomain(process.env.FRONTEND_URL),
  path: MOBILE_MARKER_PATH,
  sameSite: 'lax' as const,
  secure: !process.env.NOT_SECURED,
  // readable by the web app on purpose; holds no secret
  httpOnly: false,
});

export const setMobileMarker = (res: Response, marker: MobileMarker) =>
  res.cookie(MOBILE_MARKER_COOKIE, marker, {
    ...attrs(),
    maxAge: MOBILE_MARKER_MAX_AGE_S * 1000,
  });

export const clearMobileMarker = (res: Response) =>
  res.clearCookie(MOBILE_MARKER_COOKIE, attrs());
