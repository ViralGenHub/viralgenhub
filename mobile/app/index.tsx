import * as Device from 'expo-device';
import * as Application from 'expo-application';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as ScreenCapture from 'expo-screen-capture';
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
import { createActionQueue, createDedupe } from '../src/lib/actionQueue';
import { API_URL, APP_REDIRECT, BASE_URL, PATHS, SESSION_LOCK_MS } from '../src/lib/config';
import { notificationTargetPath, parseDeepLink } from '../src/lib/deeplink';
import {
  buildConnectUrl, buildLoginUrl, buildRedeemBody, buildRedeemEndpoint, CONNECT_HANDOFF_BODY, extractHandoffCode,
  MOBILE_HEADERS, redeemSucceeded, SIGN_IN_FAILED_MESSAGE,
} from '../src/lib/handoff';
import { shouldLock } from '../src/lib/lock';
import { createLoginTracker } from '../src/lib/loginSession';
import { createPkcePair } from '../src/lib/pkce';
import { pushStatusHint, type PushStatus } from '../src/lib/pushStatus';
import {
  buildComposePath, buildSharePayload, isShareExpired, SHARE_HOLD_MS, type SharePayload,
} from '../src/lib/share';
import { isAuthPath, isMobileReturnPath, isSafeExternalPath, tabForPath, TAB_PATHS } from '../src/lib/urls';
import { canUseBiometrics, unlockWithBiometrics } from '../src/native/biometrics';
import {
  configureNotifications, getPermissionState, getPushToken, openSystemSettings, requestPermission,
} from '../src/native/push';
import { pkceDeps } from '../src/native/crypto';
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
  const [pushStatus, setPushStatus] = useState<PushStatus>('off');
  const notificationsOn = pushStatus === 'on';
  const [lockOn, setLockOn] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockLoaded, setLockLoaded] = useState(false);
  const [covered, setCovered] = useState(false);
  const [shareStatus, setShareStatus] = useState<ShareStatus>({ kind: 'idle' });

  const signedIn =
    currentPath !== null &&
    currentPath !== '/' &&
    !isAuthPath(currentPath) &&
    !isMobileReturnPath(currentPath);

  // ---- actions that must wait while the app is locked ----
  // Until the lock setting is read the app counts as locked, so nothing can run behind the cover.
  const blocked = !lockLoaded || locked;
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const lockQueue = useRef(createActionQueue()).current;
  const whenUnlocked = useCallback(
    (action: () => void) => lockQueue.dispatch(action, blockedRef.current),
    [lockQueue]
  );
  useEffect(() => {
    if (!blocked) lockQueue.drain();
  }, [blocked, lockQueue]);

  // ---- opening paths, with a queue until the page is ready and the user is signed in ----
  const pendingPath = useRef<string | null>(null);
  const openPath = useCallback(
    (path: string) => {
      if (!isSafeExternalPath(path)) return;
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

  const openPathRef = useRef(openPath);
  openPathRef.current = openPath;

  // ---- links from outside: only viralgenhub://return is handled; sign-in codes never arrive this way ----
  const firstReturn = useRef(createDedupe(5000)).current;
  const handleReturn = useCallback(
    (url: string) => {
      const link = parseDeepLink(url);
      if (!link || !firstReturn(url, Date.now())) return; // the same return can arrive twice
      whenUnlocked(() => {
        setSettingsOpen(false);
        webApi.current?.navigate(link.path);
      });
    },
    [firstReturn, whenUnlocked]
  );
  const handleReturnRef = useRef(handleReturn);
  handleReturnRef.current = handleReturn;
  useEffect(() => {
    void Linking.getInitialURL().then((url) => {
      if (url) handleReturnRef.current(url);
    });
    const sub = Linking.addEventListener('url', ({ url }) => handleReturnRef.current(url));
    return () => sub.remove();
  }, []);

  // ---- bridge messages from the web app ----
  const loginTracker = useRef(createLoginTracker()).current;
  const connecting = useRef(false);
  const onBridgeMessage = useCallback(
    async (message: BridgeMessage) => {
      if (message.type === 'oauth-login') {
        // One pending login at a time: a new one replaces the old verifier.
        let session: number | null = null;
        try {
          const { verifier, challenge } = await createPkcePair(pkceDeps);
          session = loginTracker.begin(verifier);
          const result = await WebBrowser.openAuthSessionAsync(
            buildLoginUrl(BASE_URL, challenge, message.provider),
            APP_REDIRECT
          );
          if (result.type !== 'success') {
            loginTracker.cancel(session);
            return;
          }
          const done = loginTracker.complete(session, result.url);
          if (!done) return; // replaced by a newer login, or no valid code
          whenUnlocked(() => {
            void (async () => {
              // runs inside the page so the session cookies land in the WebView
              const redeemed = await webApi.current?.fetchJson(
                buildRedeemEndpoint(API_URL),
                'POST',
                buildRedeemBody(done.code, done.verifier),
                MOBILE_HEADERS
              );
              if (redeemSucceeded(redeemed)) {
                webApi.current?.navigate(PATHS.calendar);
              } else {
                Alert.alert('Sign in', SIGN_IN_FAILED_MESSAGE);
              }
            })();
          });
        } catch {
          if (session !== null) loginTracker.cancel(session);
          Alert.alert('Could not open sign in', 'Check your connection and try again.');
        }
      } else if (message.type === 'connect-channel') {
        if (connecting.current) return;
        connecting.current = true;
        try {
          const handoff = await webApi.current?.fetchJson(`${API_URL}/user/mobile/handoff`, 'POST', CONNECT_HANDOFF_BODY);
          const code = handoff?.ok ? extractHandoffCode(handoff.body) : null;
          const url = code ? buildConnectUrl(BASE_URL, code, message.path) : null;
          if (!url) {
            Alert.alert('Could not connect the channel', 'Please try again in a moment.');
            return;
          }
          const result = await WebBrowser.openAuthSessionAsync(url, APP_REDIRECT);
          if (result.type === 'success') handleReturn(result.url);
        } catch {
          Alert.alert('Could not connect the channel', 'Check your connection and try again.');
        } finally {
          connecting.current = false;
        }
      }
    },
    [handleReturn, loginTracker, whenUnlocked]
  );

  // ---- push notifications ----
  const registerDevice = useCallback(async (): Promise<PushStatus> => {
    const result = await getPushToken();
    if (!result.ok) return result.reason === 'error' ? 'error' : 'unavailable';
    const { token } = result;
    const response = await webApi.current?.fetchJson(`${API_URL}/user/devices`, 'POST', {
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      deviceName: Device.modelName ?? undefined,
      appVersion: Application.nativeApplicationVersion ?? undefined,
    });
    if (response?.ok) {
      await storage.setPushToken(token);
      return 'on';
    }
    return 'error';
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
      if (!granted) {
        setPushStatus(state === 'denied' ? 'denied' : 'off');
        return;
      }
      const status = await registerDevice();
      if (!cancelled) setPushStatus(status);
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
    if (path) whenUnlocked(() => openPathRef.current(path));
  }, [response, whenUnlocked]);

  const toggleNotifications = useCallback(
    async (next: boolean) => {
      if (!next) {
        await storage.setPushDisabled(true);
        setPushStatus('off');
        await unregisterDevice();
        return;
      }
      await storage.setPushDisabled(false);
      const state = await getPermissionState();
      if (state === 'denied') {
        setPushStatus('denied');
        openSystemSettings();
        return;
      }
      const granted = state === 'granted' ? true : await requestPermission();
      if (granted) setPushStatus(await registerDevice());
      else {
        setPushStatus('denied');
        openSystemSettings();
      }
    },
    [registerDevice, unregisterDevice]
  );

  // ---- share into the app ----
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const [heldShare, setHeldShare] = useState<SharePayload | null>(null);
  const heldAt = useRef(0);
  const uploadedIds = useRef(new Map<string, string>());
  const sharing = useRef(false);

  useEffect(() => {
    if (!hasShareIntent) return;
    const payload = buildSharePayload(shareIntent);
    resetShareIntent();
    if (payload) {
      uploadedIds.current.clear();
      heldAt.current = Date.now();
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

  const dropExpiredShare = useCallback(() => {
    setHeldShare(null);
    uploadedIds.current.clear();
    setShareStatus({
      kind: 'notice',
      message: 'Your shared content waited too long for sign in and was removed. Share it again.',
    });
  }, []);

  // A share received while signed out is held and resumed after sign in, or dropped after 10 minutes.
  const waitingForSignIn = heldShare !== null && !(signedIn && webReady);
  useEffect(() => {
    if (!waitingForSignIn) return;
    const remaining = Math.max(0, SHARE_HOLD_MS - (Date.now() - heldAt.current));
    const timer = setTimeout(dropExpiredShare, remaining);
    return () => clearTimeout(timer);
  }, [waitingForSignIn, heldShare, dropExpiredShare]);

  useEffect(() => {
    if (!heldShare) return;
    if (!signedIn || !webReady) {
      setShareStatus({ kind: 'held' });
      return;
    }
    // timers can be suspended in the background, so check the age again here
    if (isShareExpired(heldAt.current, Date.now()) && shareStatus.kind === 'held') {
      dropExpiredShare();
      return;
    }
    if (blocked) return; // no upload while the app is locked; this effect reruns after unlock
    if (shareStatus.kind === 'error') return; // wait for the person to retry or dismiss
    void runShare(heldShare);
    // shareStatus intentionally omitted: progress updates must not restart the upload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldShare, signedIn, webReady, blocked, runShare, dropExpiredShare]);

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
      // blank cover for the app switcher / recents snapshot while the lock is on
      setCovered(lockOnRef.current && state !== 'active');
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

  // Keep the content out of recents and screenshots while the lock is on. Android: FLAG_SECURE, which
  // also blanks the recents preview. iOS: expo-screen-capture's app switcher protection (the cover above
  // is the fallback for the moment the app goes inactive).
  useEffect(() => {
    const key = 'vgh-app-lock';
    void (async () => {
      try {
        if (Platform.OS === 'android') {
          if (lockOn) await ScreenCapture.preventScreenCaptureAsync(key);
          else await ScreenCapture.allowScreenCaptureAsync(key);
        } else if (lockOn) {
          await ScreenCapture.enableAppSwitcherProtectionAsync(1);
        } else {
          await ScreenCapture.disableAppSwitcherProtectionAsync();
        }
      } catch {
        // the cover view still hides the content on iOS
      }
    })();
  }, [lockOn]);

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
            initialPath={PATHS.login}
            onBridgeMessage={onBridgeMessage}
            onPathChange={setCurrentPath}
            onReady={() => setWebReady(true)}
          />
          {settingsOpen ? (
            <SettingsPanel
              notificationsOn={notificationsOn}
              notificationsHint={pushStatusHint(pushStatus)}
              notificationsDisabled={pushStatus === 'unavailable'}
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
      {!lockLoaded || covered ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.background, zIndex: 100 }]} />
      ) : locked ? (
        <LockScreen onUnlock={() => void unlock()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
