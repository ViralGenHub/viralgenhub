import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TAP, usePalette } from '../theme';

export function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.wrap, { backgroundColor: palette.background }]}>
      <Text style={[styles.title, { color: palette.text }]}>ViralGenHub is locked</Text>
      <Text style={[styles.body, { color: palette.muted }]}>Unlock to see your calendar and drafts.</Text>
      <Pressable
        accessibilityRole="button"
        onPress={onUnlock}
        style={[styles.button, { backgroundColor: palette.accent }]}
      >
        <Text style={[styles.buttonText, { color: palette.onAccent }]}>Unlock</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 32, zIndex: 100 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  body: { fontSize: 15, marginBottom: 24, textAlign: 'center' },
  button: { minHeight: MIN_TAP, minWidth: 140, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
