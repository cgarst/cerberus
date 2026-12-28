import React from 'react';
import { Appearance, Platform, useWindowDimensions } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PCRemoteProvider } from '../src/state/usePCRemote';
import { SetupDraftProvider } from '../src/state/useSetupDraft';
import { Colors } from '../src/theme';
import { ensureLocalNetworkAccess } from '../modules/local-network';

const ios = Platform.OS === 'ios';

if (ios) {
  Appearance.setColorScheme('dark');
}

// Ask at launch, before the user has entered a PC to reach.
void ensureLocalNetworkAccess();

// On iOS the bar is the system's: clear, with its own Liquid Glass buttons over
// whatever scrolls beneath. Elsewhere it is the color of the screen.
const clearHeader = ios
  ? ({ headerTransparent: true, headerStyle: { backgroundColor: 'transparent' } } as const)
  : null;

// SwiftUI forms draw their own background.
const form = { contentStyle: { backgroundColor: '#000000' }, headerStyle: { backgroundColor: ios ? 'transparent' : '#000000' } };

// Android has no device idiom; 600dp on the short side is its line for a tablet.
const TABLET = 600;

// Phones stay portrait; tablets follow the way they are held.
function useScreenOrientation() {
  const { width, height } = useWindowDimensions();
  if (Platform.OS === 'web') return undefined;
  if (Platform.OS === 'ios') return Platform.isPad ? 'all' : 'portrait_up';
  // 'default' leaves an Android tablet's rotation lock in charge.
  return Math.min(width, height) >= TABLET ? 'default' : 'portrait_up';
}

export default function RootLayout() {
  const orientation = useScreenOrientation();

  return (
    <SafeAreaProvider>
      <PCRemoteProvider>
        <SetupDraftProvider>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: Colors.bg },
              ...clearHeader,
              headerUserInterfaceStyle: ios ? 'dark' : undefined,
              headerBackButtonDisplayMode: 'minimal',
              headerTintColor: Colors.textBright,
              headerTitleAlign: 'center',
              headerTitleStyle: { fontWeight: '600', fontSize: 17 },
              headerShadowVisible: false,
              // The full screen keyboard overrides this with landscape.
              orientation,
              contentStyle: { backgroundColor: Colors.bg },
            }}
          >
            <Stack.Screen name="index" options={{ title: 'Cerberus', headerTitle: () => null }} />
            <Stack.Screen name="games" options={{ title: 'Game Launcher' }} />
            <Stack.Screen name="shortcuts" options={{ title: 'Shortcuts' }} />
            <Stack.Screen name="windows" options={{ title: 'Windows' }} />
            <Stack.Screen name="updates" options={{ title: 'Windows Update' }} />
            <Stack.Screen name="group" options={{ title: 'Manage PCs' }} />
            <Stack.Screen name="tv" options={{ title: 'TV Remote' }} />
            <Stack.Screen name="setup" options={{ title: 'PC Setup', ...form }} />
            <Stack.Screen name="setup-profile" options={{ title: 'Profile', ...form }} />
            <Stack.Screen name="setup-display" options={{ title: 'Display', ...form }} />
            <Stack.Screen
              name="remote"
              // Not a scrolling screen, so its content stays below the bar.
              options={{
                title: 'Remote Input',
                gestureEnabled: false,
                headerTransparent: false,
                headerStyle: { backgroundColor: Colors.bg },
              }}
            />
            <Stack.Screen
              name="keyboard"
              options={{
                title: 'Keyboard',
                headerShown: false,
                orientation: Platform.OS === 'web' ? undefined : 'landscape',
                gestureEnabled: false,
              }}
            />
            <Stack.Screen name="settings" options={{ title: 'Settings', ...form }} />
            <Stack.Screen name="pc" options={{ title: 'PC', ...form }} />
          </Stack>
        </SetupDraftProvider>
      </PCRemoteProvider>
    </SafeAreaProvider>
  );
}
