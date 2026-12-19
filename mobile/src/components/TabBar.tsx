import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MIN_TAP, usePalette } from '../theme';

export type NativeTab = 'calendar' | 'ideas' | 'analytics' | 'settings';

const TABS: { key: NativeTab; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'calendar', label: 'Calendar', icon: 'calendar-outline' },
  { key: 'ideas', label: 'Ideas', icon: 'bulb-outline' },
  { key: 'analytics', label: 'Analytics', icon: 'bar-chart-outline' },
  { key: 'settings', label: 'Settings', icon: 'settings-outline' },
];

export function TabBar({ active, onSelect }: { active: NativeTab | null; onSelect: (tab: NativeTab) => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: palette.surface, borderTopColor: palette.border, paddingBottom: insets.bottom },
      ]}
    >
      {TABS.map((tab) => {
        const selected = tab.key === active;
        const color = selected ? palette.accent : palette.muted;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => onSelect(tab.key)}
            style={styles.tab}
          >
            <Ionicons name={tab.icon} size={22} color={color} />
            <Text style={[styles.label, { color }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: MIN_TAP + 8, alignItems: 'center', justifyContent: 'center', gap: 2, paddingTop: 6 },
  label: { fontSize: 11, fontWeight: '600' },
});
