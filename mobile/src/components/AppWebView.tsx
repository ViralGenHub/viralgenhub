import * as Application from 'expo-application';
import * as WebBrowser from 'expo-web-browser';
import React, {
  forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import { Animated, Linking, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type {
  ShouldStartLoadRequest, WebViewNavigation,
} from 'react-native-webview/lib/WebViewTypes';
import { parseBridgeMessage, type BridgeMessage } from '../lib/bridge';
import { BASE_URL, QA_BASIC_AUTH } from '../lib/config';
import { buildNativeFetchScript, buildNavigateScript, REPORT_LOCATION_SCRIPT } from '../lib/injected';
import { isInternalUrl, isSafeRelativePath, isTrustedOrigin, toAbsoluteUrl, toRelativePath } from '../lib/urls';
import { usePalette } from '../theme';
import { OfflineScreen } from './OfflineScreen';

// react-native-webview types it as a plain function component but it accepts a ref at runtime
type WebViewHandle = { injectJavaScript: (script: string) => void; reload: () => void; goBack: () => void };
const WebView = RNWebView as unknown as React.ForwardRefExoticComponent<
  WebViewProps & React.RefAttributes<WebViewHandle>
>;

export type NativeResult = { ok: boolean; status: number; body: unknown };

export type WebApi = {
  /** Load a relative path (or an absolute URL on the base host). */
  navigate: (pathOrUrl: string) => void;
  reload: () => void;
  goBack: () => boolean;
  /** fetch() run inside the page so the httpOnly auth cookie is used. */
  fetchJson: (
    url: string,
    method: 'GET' | 'POST',
    body?: unknown,
    headers?: Record<string, string>
  ) => Promise<NativeResult>;
};

type Props = {
  initialPath: string;
  onBridgeMessage: (message: BridgeMessage) => void;
  onPathChange: (path: string) => void;
  onReady: () => void;
};

const randomId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const appVersion = Application.nativeApplicationVersion ?? '1.0.0';
export const USER_AGENT_SUFFIX = `ViralGenHubApp/${appVersion} (${Platform.OS === 'ios' ? 'ios' : 'android'})`;

export const AppWebView = forwardRef<WebApi, Props>(function AppWebView(
  { initialPath, onBridgeMessage, onPathChange, onReady },
  ref
) {
  const palette = usePalette();
  const webRef = useRef<WebViewHandle>(null);
  const canGoBackRef = useRef(false);
  const readyRef = useRef(false);
  const pending = useRef(
    new Map<string, { resolve: (r: NativeResult) => void; timer: ReturnType<typeof setTimeout> }>()
  );
  const progress = useRef(new Animated.Value(0)).current;
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [atTop, setAtTop] = useState(true);

  const initialUri = useMemo(
    () => toAbsoluteUrl(initialPath, BASE_URL) ?? BASE_URL,
    // the source is only the first page; later moves use navigate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const navigate = useCallback((pathOrUrl: string) => {
    let url: string | null = null;
    if (/^https?:\/\//i.test(pathOrUrl)) {
      if (isInternalUrl(pathOrUrl, BASE_URL)) url = pathOrUrl;
    } else if (isSafeRelativePath(pathOrUrl)) {
      url = toAbsoluteUrl(pathOrUrl, BASE_URL);
    }
    if (!url) return;
    setFailed(false);
    webRef.current?.injectJavaScript(buildNavigateScript(url));
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      navigate,
      reload: () => {
        setFailed(false);
        webRef.current?.reload();
      },
      goBack: () => {
        if (!canGoBackRef.current) return false;
        webRef.current?.goBack();
        return true;
      },
      fetchJson: (url, method, body, headers) =>
        new Promise<NativeResult>((resolve) => {
          const id = randomId();
          const timer = setTimeout(() => {
            pending.current.delete(id);
            resolve({ ok: false, status: 0, body: null });
          }, 20000);
          pending.current.set(id, { resolve, timer });
          webRef.current?.injectJavaScript(buildNativeFetchScript({ id, url, method, body, headers }));
        }),
    }),
    [navigate]
  );

  useEffect(() => {
    const map = pending.current;
    return () => {
      map.forEach((entry) => clearTimeout(entry.timer));
      map.clear();
    };
  }, []);

  const openExternal = useCallback((url: string) => {
    if (/^https?:\/\//i.test(url)) {
      void WebBrowser.openBrowserAsync(url);
    } else if (/^(mailto|tel|sms):/i.test(url)) {
      void Linking.openURL(url);
    }
  }, []);

  const handleRequest = useCallback(
    (request: ShouldStartLoadRequest): boolean => {
      const { url } = request;
      // Top-frame check first. isTopFrame is only reported on iOS; Android reports top-level loads only.
      const topFrame = request.isTopFrame !== false;
      if (url === 'about:blank' || url.startsWith('blob:') || url.startsWith('data:')) return true;
      if (!topFrame) {
        // iframes (embedded players, payment frames) may load web pages, nothing else
        return /^https?:\/\//i.test(url);
      }
      if (isInternalUrl(url, BASE_URL)) return true;
      // A custom-scheme navigation (viralgenhub://...) from the page is never a deep link: it is dropped.
      openExternal(url);
      return false;
    },
    [openExternal]
  );

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      // Only pages on the base host (https) may talk to the app.
      if (!isTrustedOrigin(event.nativeEvent.url, BASE_URL)) return;
      const message = parseBridgeMessage(event.nativeEvent.data);
      if (!message) return;
      if (message.type === 'native-result') {
        const entry = pending.current.get(message.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.current.delete(message.id);
        entry.resolve({ ok: message.ok, status: message.status, body: message.body });
        return;
      }
      if (message.type === 'location') {
        onPathChange(message.path);
        return;
      }
      onBridgeMessage(message);
    },
    [onBridgeMessage, onPathChange]
  );

  const handleNavigationState = useCallback(
    (state: WebViewNavigation) => {
      canGoBackRef.current = state.canGoBack;
      const path = toRelativePath(state.url, BASE_URL);
      if (path) onPathChange(path);
    },
    [onPathChange]
  );

  const handleLoadProgress = useCallback(
    ({ nativeEvent }: { nativeEvent: { progress: number } }) => {
      Animated.timing(progress, { toValue: nativeEvent.progress, duration: 120, useNativeDriver: false }).start();
    },
    [progress]
  );

  const handleLoadEnd = useCallback(() => {
    setLoading(false);
    setRefreshing(false);
    progress.setValue(0);
    if (!readyRef.current) {
      readyRef.current = true;
      onReady();
    }
  }, [onReady, progress]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setFailed(false);
    webRef.current?.reload();
  }, []);

  const webView = (
    <WebView
      ref={webRef}
      basicAuthCredential={QA_BASIC_AUTH}
      source={{ uri: initialUri }}
      style={[styles.web, { backgroundColor: palette.background }]}
      // every URL goes through handleRequest; the library would otherwise hand non-listed schemes to Linking
      originWhitelist={['*']}
      applicationNameForUserAgent={USER_AGENT_SUFFIX}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      domStorageEnabled
      javaScriptEnabled
      allowsBackForwardNavigationGestures
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      mediaCapturePermissionGrantType="prompt"
      allowFileAccess={false}
      setSupportMultipleWindows
      pullToRefreshEnabled={Platform.OS === 'ios'}
      injectedJavaScriptBeforeContentLoaded={REPORT_LOCATION_SCRIPT}
      onMessage={handleMessage}
      onShouldStartLoadWithRequest={handleRequest}
      onNavigationStateChange={handleNavigationState}
      onOpenWindow={(event) => {
        const target = event.nativeEvent.targetUrl;
        if (isInternalUrl(target, BASE_URL)) navigate(target);
        else openExternal(target);
      }}
      onLoadStart={() => setLoading(true)}
      onLoadProgress={handleLoadProgress}
      onLoadEnd={handleLoadEnd}
      onError={(event) => {
        // logged so a failed load can be diagnosed from the device log
        console.warn('webview load failed', event.nativeEvent.code, event.nativeEvent.description, event.nativeEvent.url);
        setFailed(true);
      }}
      onHttpError={(event) => {
        // a 5xx on the page itself is shown as the offline screen, other codes are the site's own pages
        if (event.nativeEvent.statusCode >= 500 && isInternalUrl(event.nativeEvent.url, BASE_URL)) {
          const path = toRelativePath(event.nativeEvent.url, BASE_URL) ?? '';
          if (!path.startsWith('/api')) setFailed(true);
        }
      }}
      onContentProcessDidTerminate={() => webRef.current?.reload()}
      onRenderProcessGone={() => webRef.current?.reload()}
      onScroll={(event: { nativeEvent: { contentOffset: { y: number } } }) =>
        setAtTop(event.nativeEvent.contentOffset.y <= 0)
      }
      webviewDebuggingEnabled={__DEV__}
    />
  );

  return (
    <View style={[styles.fill, { backgroundColor: palette.background }]}>
      {Platform.OS === 'android' ? (
        <ScrollView
          style={styles.fill}
          contentContainerStyle={styles.fill}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} enabled={atTop} />}
          scrollEnabled={false}
          nestedScrollEnabled
        >
          {webView}
        </ScrollView>
      ) : (
        webView
      )}
      {loading && !failed ? (
        <View pointerEvents="none" style={styles.barTrack}>
          <Animated.View
            style={[
              styles.bar,
              {
                backgroundColor: palette.accent,
                width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
              },
            ]}
          />
        </View>
      ) : null}
      {failed ? <OfflineScreen onRetry={onRefresh} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  web: { flex: 1 },
  barTrack: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  bar: { height: 3 },
});
