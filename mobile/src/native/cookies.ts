import CookieManager from '@preeternal/react-native-cookie-manager';
import { BASE_URL } from '../lib/config';

export type SessionHeaders = { auth: string; showorg?: string };

/** Read the WebView's httpOnly `auth` cookie (and `showorg`) for native requests. */
export async function readSessionHeaders(): Promise<SessionHeaders | null> {
  try {
    const cookies = await CookieManager.get(BASE_URL, { iosCookieStore: 'webKit' });
    const auth = cookies.auth?.value;
    if (!auth) return null;
    const showorg = cookies.showorg?.value;
    return showorg ? { auth, showorg } : { auth };
  } catch {
    return null;
  }
}
