import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Radii } from '../theme';
import { SteamPressable } from './SteamSurface';

/** Height of the row holding Scriptable's close and share buttons. */
export const NATIVE_BAR = 54;

type HeaderProps = Parameters<
  Extract<
    NonNullable<React.ComponentProps<typeof Stack>['screenOptions']>,
    { header?: unknown }
  >['header'] & {}
>[0];

/**
 * The header inside Scriptable. Its buttons take every touch across their row,
 * so only the brand goes there, and everything tappable goes below it.
 */
export function ShellHeader({ navigation, options, route, back }: HeaderProps) {
  const insets = useSafeAreaInsets();
  // Home has no title, so its buttons take the whole row.
  const isHome = route.name === 'index';
  return (
    <View style={[styles.header, { paddingTop: Math.max(0, insets.top - NATIVE_BAR) }]}>
      <View style={styles.brand}>
        <Image source={require('../../assets/icon.png')} style={styles.icon} />
        <Text style={styles.name}>Cerberus</Text>
      </View>
      <View style={[styles.tools, isHome && styles.homeTools]}>
        {back ? (
          <SteamPressable
            onPress={() => navigation.goBack()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={isHome && styles.homeBack}
          >
            <Ionicons name="arrow-back" size={22} color={Colors.textBright} />
          </SteamPressable>
        ) : null}
        {isHome ? null : (
          <Text style={styles.title} numberOfLines={1}>
            {options.title}
          </Text>
        )}
        {options.headerRight?.({ tintColor: Colors.textBright, canGoBack: Boolean(back) })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: Colors.chrome },
  brand: {
    height: NATIVE_BAR,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  icon: { width: 32, height: 32, borderRadius: Radii.md },
  name: { color: Colors.textBright, fontSize: 20, fontWeight: '700' },
  tools: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
  },
  homeTools: { height: 64, gap: 8 },
  homeBack: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  title: { flex: 1, color: Colors.textBright, fontSize: 17, fontWeight: '700' },
});
