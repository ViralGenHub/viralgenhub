import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MIN_TAP, usePalette } from '../theme';

export type ShareStatus =
  | { kind: 'idle' }
  | { kind: 'held' }
  | { kind: 'uploading'; done: number; total: number }
  | { kind: 'error'; message: string }
  | { kind: 'notice'; message: string };

type Props = { status: ShareStatus; onRetry: () => void; onDismiss: () => void };

export function ShareBanner({ status, onRetry, onDismiss }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  if (status.kind === 'idle') return null;

  let text = '';
  if (status.kind === 'held') text = 'Sign in to finish sharing. Your content is waiting.';
  if (status.kind === 'uploading') text = `Uploading ${Math.min(status.done + 1, status.total)} of ${status.total}`;
  if (status.kind === 'error' || status.kind === 'notice') text = status.message;

  return (
    <View
      style={[
        styles.wrap,
        { top: insets.top + 8, backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      {status.kind === 'uploading' ? <ActivityIndicator color={palette.accent} /> : null}
      <Text style={[styles.text, { color: palette.text }]}>{text}</Text>
      {status.kind === 'error' ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.action}>
          <Text style={{ color: palette.accent, fontWeight: '600' }}>Try again</Text>
        </Pressable>
      ) : null}
      {status.kind !== 'uploading' ? (
        <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.action}>
          <Text style={{ color: palette.muted, fontWeight: '600' }}>Dismiss</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    zIndex: 50,
  },
  text: { flex: 1, fontSize: 14, lineHeight: 20 },
  action: { minHeight: MIN_TAP, minWidth: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
});
