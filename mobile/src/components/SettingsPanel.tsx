import * as Application from 'expo-application';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { LICENSES } from '../licenses';
import { MIN_TAP, usePalette } from '../theme';

type Props = {
  notificationsOn: boolean;
  /** honest state line under the row, e.g. not available on this build */
  notificationsHint: string | null;
  notificationsDisabled: boolean;
  lockOn: boolean;
  signedIn: boolean;
  onToggleNotifications: (next: boolean) => void;
  onToggleLock: (next: boolean) => void;
  onDeleteAccount: () => void;
  onSignOut: () => void;
};

export function SettingsPanel(props: Props) {
  const palette = usePalette();
  const [showLicences, setShowLicences] = useState(false);
  const version = Application.nativeApplicationVersion ?? '1.0.0';
  const build = Application.nativeBuildVersion ?? '1';

  const row = (
    label: string,
    hint: string | null,
    right: React.ReactNode,
    onPress?: () => void,
    danger = false
  ) => (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      disabled={!onPress}
      style={[styles.row, { borderBottomColor: palette.border }]}
    >
      <View style={styles.rowText}>
        <Text style={[styles.label, { color: danger ? palette.danger : palette.text }]}>{label}</Text>
        {hint ? <Text style={[styles.hint, { color: palette.muted }]}>{hint}</Text> : null}
      </View>
      {right}
    </Pressable>
  );

  return (
    <ScrollView
      style={[styles.wrap, { backgroundColor: palette.background }]}
      contentContainerStyle={{ paddingTop: 12, paddingBottom: 24 }}
    >
      <Text style={[styles.title, { color: palette.text }]}>Settings</Text>

      {row(
        'Notifications',
        props.notificationsHint ?? 'Get told when a post goes out, fails, or a channel needs reconnecting.',
        <Switch
          value={props.notificationsOn}
          onValueChange={props.onToggleNotifications}
          disabled={props.notificationsDisabled}
        />
      )}
      {row(
        'App lock',
        'Ask for Face ID, fingerprint or your passcode when you open the app.',
        <Switch value={props.lockOn} onValueChange={props.onToggleLock} />
      )}
      {row('Delete account', 'Opens your account settings on the web.', null, props.onDeleteAccount)}
      {props.signedIn ? row('Sign out', null, null, props.onSignOut, true) : null}
      {row('Open-source licences', null, <Text style={{ color: palette.muted }}>{showLicences ? 'Hide' : 'Show'}</Text>, () =>
        setShowLicences((v) => !v)
      )}
      {showLicences
        ? LICENSES.map((item) => (
            <View key={item.name} style={[styles.licence, { borderBottomColor: palette.border }]}>
              <Text style={{ color: palette.text }}>{item.name}</Text>
              <Text style={{ color: palette.muted }}>{item.license}</Text>
            </View>
          ))
        : null}
      {row('Version', null, <Text style={{ color: palette.muted }}>{`${version} (${build})`}</Text>)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  title: { fontSize: 28, fontWeight: '700', paddingHorizontal: 20, marginBottom: 12 },
  row: {
    minHeight: MIN_TAP + 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowText: { flex: 1 },
  label: { fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  licence: {
    minHeight: MIN_TAP,
    paddingHorizontal: 32,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
