import * as Device from 'expo-device';
import * as Application from 'expo-application';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as WebBrowser from 'expo-web-browser';
import { useShareIntentContext } from 'expo-share-intent';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppWebView, type WebApi } from '../src/components/AppWebView';
import { LockScreen } from '../src/components/LockScreen';
import { SettingsPanel } from '../src/components/SettingsPanel';
import { ShareBanner, type ShareStatus } from '../src/components/ShareBanner';
import { TabBar, type NativeTab } from '../src/components/TabBar';
import type { BridgeMessage } from '../src/lib/bridge';
import { API_URL, APP_REDIRECT, BASE_URL, PATHS, SESSION_LOCK_MS } from '../src/lib/config';
import { notificationTargetPath, parseDeepLink } from '../src/lib/deeplink';
import { buildConnectUrl, buildLoginUrl, buildRedeemUrl, extractHandoffCode } from '../src/lib/handoff';
import { shouldLock } from '../src/lib/lock';
import { buildComposePath, buildSharePayload, type SharePayload } from '../src/lib/share';
import { isAuthPath, isMobileReturnPath, isSafeRelativePath, tabForPath, TAB_PATHS } from '../src/lib/urls';
import { canUseBiometrics, unlockWithBiometrics } from '../src/native/biometrics';
import {
  configureNotifications, getPermissionState, getPushToken, openSystemSettings, requestPermission,
} from '../src/native/push';
import { storage } from '../src/native/storage';
import { UploadError, uploadSharedFile } from '../src/native/upload';
import { usePalette } from '../src/theme';

configureNotifications();

export default function Main() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const webApi = useRef<WebApi>(null);

  const [currentPath, setCurrentPath] = useState<string | null>(null);
  const [webReady, setWebReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOn, setNotificationsOn] = useState(false);
  const [lockOn, setLockOn] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockLoaded, setLockLoaded] = useState(false);
  const [shareStatus, setShareStatus] = useState<ShareStatus>({ kind: 'idle' });

  const signedIn =
    currentPath !== null &&
    currentPath !== '/' &&
    !isAuthPath(currentPath) &&
    !isMobileReturnPath(currentPath);

  // ---- opening paths, with a queue until the page is ready and the user is signed in ----
  const pendingPath = useRef<string | null>(null);
  const openPath = useCallback(
    (path: string) => {
      if (!isSafeRelativePath(path)) return;
      if (webReady && signedIn) {
        setSettingsOpen(false);
        webApi.current?.navigate(path);
      } else {
        pendingPath.current = path;
      }
    },
    [webReady, signedIn]
  );
  useEffect(() => {
    if (webReady && signedIn && pendingPath.current) {
      const path = pendingPath.current;
      pendingPath.current = null;
      setSettingsOpen(false);
      webApi.current?.navigate(path);
    }
  }, [webReady, signedIn]);

  // ---- deep links ----
  const lastCode = useRef<string | null>(null);
  const handleDeepLink = useCallback(
    (url: string) => {
      const link = parseDeepLink(url, BASE_URL);
      if (!link) return;
      if (link.kind === 'auth') {
        if (lastCode.current === link.code) return; // a code is single use
        lastCode.current = link.code;
        webApi.current?.navigate(buildRedeemUrl(API_URL, link.code, '/launches'));
      } else if (link.kind === 'return') {
        setSettingsOpen(false);
        webApi.current?.navigate(link.path);
      } else {
        openPath(link.path);
      }
    },
    [openPath]
  );
  const deepLinkRef = useRef(handleDeepLink);
  deepLinkRef.current = handleDeepLink;
  useEffect(() => {
    void Linking.getInitialURL().then((url) => {
      if (url) deepLinkRef.current(url);
    });
    const sub = Linking.addEventListener('url', ({ url }) => deepLinkRef.current(url));
    return () => sub.remove();
  }, []);

  // ---- bridge messages from the web app ----
  const busy = useRef(false);
  const onBridgeMessage = useCallback(
    async (message: BridgeMessage) => {
      if (busy.current) return;
      if (message.type === 'oauth-login') {
        busy.current = true;
        try {
          const result = await WebBrowser.openAuthSessionAsync(buildLoginUrl(BASE_URL), APP_REDIRECT);
          if (result.type === 'success') handleDeepLink(result.url);
        } catch {
          Alert.alert('Could not open sign in', 'Check your connection and try again.');
        } finally {
          busy.current = false;
        }
      } else if (message.type === 'connect-channel') {
        busy.current = true;
        try {
          const handoff = await webApi.current?.fetchJson(`${API_URL}/user/mobile/handoff`, 'POST');
          const code = handoff?.ok ? extractHandoffCode(handoff.body) : null;
          const url = code ? buildConnectUrl(API_URL, code, message.path) : null;
          if (!url) {
            Alert.alert('Could not connect the channel', 'Please try again in a moment.');
            return;
          }
          const result = await WebBrowser.openAuthSessionAsync(url, APP_REDIRECT);
          if (result.type === 'success') handleDeepLink(result.url);
        } catch {
          Alert.alert('Could not connect the channel', 'Check your connection and try again.');
        } finally {
          busy.current = false;
        }
      }
    },
    [handleDeepLink]
  );

  // ---- push notifications ----
  const registerDevice = useCallback(async (): Promise<boolean> => {
    const token = await getPushToken();
    if (!token) return false;
    const response = await webApi.current?.fetchJson(`${API_URL}/user/devices`, 'POST', {
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      deviceName: Device.modelName ?? undefined,
      appVersion: Application.nativeApplicationVersion ?? undefined,
    });
    if (response?.ok) {
      await storage.setPushToken(token);
      return true;
    }
    return false;
  }, []);

  const unregisterDevice = useCallback(async () => {
    const token = await storage.getPushToken();
    if (!token) return;
    const response = await webApi.current?.fetchJson(`${API_URL}/user/devices/remove`, 'POST', { token });
    if (response?.ok) await storage.setPushToken(null);
  }, []);

  useEffect(() => {
    // permission is only requested once the user is signed in
    if (!signedIn || !webReady) return;
    let cancelled = false;
    void (async () => {
      if (await storage.getPushDisabled()) return;
      const state = await getPermissionState();
      let granted = state === 'granted';
      if (!granted && state === 'undetermined' && !(await storage.getPushAsked())) {
        await storage.setPushAsked(true);
        granted = await requestPermission();
      }
      if (cancelled) return;
      setNotificationsOn(granted);
      if (granted) await registerDevice();
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, webReady, registerDevice]);

  const response = Notifications.useLastNotificationResponse();
  const lastResponseId = useRef<string | null>(null);
  useEffect(() => {
    if (!response) return;
    const id = `${response.notification.request.identifier}:${response.notification.date}`;
    if (lastResponseId.current === id) return;
    lastResponseId.current = id;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const path = notificationTargetPath(response.notification.request.content.data);
    if (path) openPath(path);
  }, [response, openPath]);

  const toggleNotifications = useCallback(
    async (next: boolean) => {
      if (!next) {
        await storage.setPushDisabled(true);
        setNotificationsOn(false);
        await unregisterDevice();
        return;
      }
      await storage.setPushDisabled(false);
      const state = await getPermissionState();
      if (state === 'denied') {
        openSystemSettings();
        return;
      }
      const granted = state === 'granted' ? true : await requestPermission();
      setNotificationsOn(granted);
      if (granted) await registerDevice();
      else openSystemSettings();
    },
    [registerDevice, unregisterDevice]
  );

  // ---- share into the app ----
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const [heldShare, setHeldShare] = useState<SharePayload | null>(null);
  const uploadedIds = useRef(new Map<string, string>());
  const sharing = useRef(false);

  useEffect(() => {
    if (!hasShareIntent) return;
    const payload = buildSharePayload(shareIntent);
    resetShareIntent();
    if (payload) {
      uploadedIds.current.clear();
      setHeldShare(payload);
    }
  }, [hasShareIntent, shareIntent, resetShareIntent]);

  const runShare = useCallback(
    async (payload: SharePayload) => {
      if (sharing.current) return;
      sharing.current = true;
      try {
        const ids: string[] = [];
        for (let index = 0; index < payload.files.length; index += 1) {
          const file = payload.files[index];
          setShareStatus({ kind: 'uploading', done: index, total: payload.files.length });
          let id = uploadedIds.current.get(file.path);
          if (!id) {
            id = await uploadSharedFile(file);
            uploadedIds.current.set(file.path, id);
          }
          ids.push(id);
        }
        setHeldShare(null);
        setShareStatus({ kind: 'idle' });
        uploadedIds.current.clear();
        setSettingsOpen(false);
        webApi.current?.navigate(buildComposePath(payload.text, ids));
      } catch (error) {
        const message =
          error instanceof UploadError ? error.message : 'That file could not be uploaded. Try again.';
        setShareStatus({ kind: 'error', message });
      } finally {
        sharing.current = false;
      }
    },
    []
  );

  useEffect(() => {
    if (!heldShare) return;
    if (!signedIn || !webReady) {
      setShareStatus({ kind: 'held' });
      return;
    }
    if (shareStatus.kind === 'error') return; // wait for the person to retry or dismiss
    void runShare(heldShare);
    // shareStatus intentionally omitted: progress updates must not restart the upload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldShare, signedIn, webReady, runShare]);

  // ---- app lock ----
  const backgroundedAt = useRef<number | null>(null);
  const unlock = useCallback(async () => {
    if (await unlockWithBiometrics('Unlock ViralGenHub')) setLocked(false);
  }, []);

  useEffect(() => {
    void (async () => {
      const enabled = await storage.getLockEnabled();
      setLockOn(enabled);
      if (shouldLock({ enabled, backgroundedAt: null, coldStart: true }, Date.now(), SESSION_LOCK_MS)) {
        setLocked(true);
        void unlock();
      }
      setLockLoaded(true);
    })();
  }, [unlock]);

  const lockOnRef = useRef(lockOn);
  lockOnRef.current = lockOn;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAt.current = Date.now();
      } else if (state === 'active') {
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        if (
          shouldLock(
            { enabled: lockOnRef.current, backgroundedAt: since, coldStart: false },
            Date.now(),
            SESSION_LOCK_MS
          )
        ) {
          setLocked(true);
          void unlock();
        }
      }
    });
    return () => sub.remove();
  }, [unlock]);

  const toggleLock = useCallback(async (next: boolean) => {
    if (next && !(await canUseBiometrics())) {
      Alert.alert('Set up a screen lock first', 'Turn on Face ID, a fingerprint or a passcode in your phone settings, then try again.');
      return;
    }
    if (!(await unlockWithBiometrics(next ? 'Turn on app lock' : 'Turn off app lock'))) return;
    await storage.setLockEnabled(next);
    setLockOn(next);
  }, []);

  // ---- settings actions ----
  const signOut = useCallback(() => {
    Alert.alert('Sign out?', 'You will need to sign in again to see your calendar.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await unregisterDevice();
            await webApi.current?.fetchJson(`${API_URL}/user/logout`, 'POST');
            setSettingsOpen(false);
            webApi.current?.navigate(PATHS.login);
          })();
        },
      },
    ]);
  }, [unregisterDevice]);

  const deleteAccount = useCallback(() => {
    setSettingsOpen(false);
    webApi.current?.navigate(PATHS.accountSettings);
  }, []);

  // ---- tabs and Android back ----
  const activeTab: NativeTab | null = settingsOpen
    ? 'settings'
    : currentPath
      ? tabForPath(currentPath)
      : null;

  const selectTab = useCallback(
    (tab: NativeTab) => {
      if (tab === 'settings') {
        setSettingsOpen(true);
        return;
      }
      setSettingsOpen(false);
      if (currentPath && tabForPath(currentPath) === tab) return;
      webApi.current?.navigate(TAB_PATHS[tab]);
    },
    [currentPath]
  );

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      return webApi.current?.goBack() ?? false;
    });
    return () => sub.remove();
  }, [settingsOpen]);

  const showTabs = settingsOpen || (currentPath !== null && !isAuthPath(currentPath) && !isMobileReturnPath(currentPath));

  return (
    <View style={[styles.fill, { backgroundColor: palette.background }]}>
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        <View style={styles.fill}>
          <AppWebView
            ref={webApi}
            initialPath={PATHS.calendar}
            onBridgeMessage={onBridgeMessage}
            onPathChange={setCurrentPath}
            onDeepLink={handleDeepLink}
            onReady={() => setWebReady(true)}
          />
          {settingsOpen ? (
            <SettingsPanel
              notificationsOn={notificationsOn}
              lockOn={lockOn}
              signedIn={signedIn}
              onToggleNotifications={toggleNotifications}
              onToggleLock={toggleLock}
              onDeleteAccount={deleteAccount}
              onSignOut={signOut}
            />
          ) : null}
        </View>
        {showTabs ? <TabBar active={activeTab} onSelect={selectTab} /> : null}
      </View>
      <ShareBanner
        status={shareStatus}
        onRetry={() => {
          setShareStatus({ kind: 'idle' });
          if (heldShare) void runShare(heldShare);
        }}
        onDismiss={() => {
          setHeldShare(null);
          uploadedIds.current.clear();
          setShareStatus({ kind: 'idle' });
        }}
      />
      {!lockLoaded ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.background, zIndex: 100 }]} />
      ) : locked ? (
        <LockScreen onUnlock={() => void unlock()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
