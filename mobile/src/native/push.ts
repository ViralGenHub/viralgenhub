import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';

export const POSTS_CHANNEL = 'Posts';

export function configureNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    void Notifications.setNotificationChannelAsync(POSTS_CHANNEL, {
      name: 'Posts',
      description: 'Published posts, failed posts and channels that need reconnecting',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

export async function getPermissionState(): Promise<'granted' | 'denied' | 'undetermined'> {
  const settings = await Notifications.getPermissionsAsync();
  if (settings.granted) return 'granted';
  return settings.canAskAgain ? 'undetermined' : 'denied';
}

export async function requestPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const next = await Notifications.requestPermissionsAsync();
  return next.granted;
}

export type PushTokenResult =
  | { ok: true; token: string }
  | { ok: false; reason: 'simulator' | 'unavailable' | 'error' };

/**
 * Expo push token. On Android the token needs Firebase: app.config.ts sets `extra.androidPushConfigured`
 * only when a google-services.json was present at build time.
 */
export async function getPushToken(): Promise<PushTokenResult> {
  if (!Device.isDevice) return { ok: false, reason: 'simulator' };
  const extra = Constants.expoConfig?.extra as
    | { eas?: { projectId?: string }; androidPushConfigured?: boolean }
    | undefined;
  if (Platform.OS === 'android' && extra?.androidPushConfigured !== true) {
    return { ok: false, reason: 'unavailable' };
  }
  try {
    const projectId = extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const result = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    return { ok: true, token: result.data };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export function openSystemSettings(): void {
  void Linking.openSettings();
}
