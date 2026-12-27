import React from 'react';
import { Appearance, Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PCRemoteProvider } from '../src/state/usePCRemote';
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

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PCRemoteProvider>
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
            // Every screen is portrait except the full screen keyboard.
            orientation: Platform.OS === 'web' ? undefined : 'portrait_up',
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
          <Stack.Screen name="setup" options={{ title: 'PC Setup' }} />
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
      </PCRemoteProvider>
    </SafeAreaProvider>
  );
}
