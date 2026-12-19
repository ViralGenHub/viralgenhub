import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TAP, usePalette } from '../theme';

export function OfflineScreen({ onRetry }: { onRetry: () => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.wrap, { backgroundColor: palette.background }]}>
      <Text style={[styles.title, { color: palette.text }]}>Can't reach ViralGenHub</Text>
      <Text style={[styles.body, { color: palette.muted }]}>
        Check your internet connection, then try again. Your scheduled posts are safe.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRetry}
        style={[styles.button, { backgroundColor: palette.accent }]}
      >
        <Text style={[styles.buttonText, { color: palette.onAccent }]}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 32 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 24 },
  button: { minHeight: MIN_TAP, minWidth: 140, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
