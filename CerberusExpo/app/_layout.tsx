import React from 'react';
import { Appearance, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PCRemoteProvider } from '../src/state/usePCRemote';
import { AuthPromptModal } from '../src/components/AuthPromptModal';
import { ShellHeader } from '../src/components/ShellHeader';
import { shellMode } from '../src/shell';
import { Colors } from '../src/theme';
import { ensureLocalNetworkAccess } from '../modules/local-network';

if (Platform.OS === 'ios') {
  Appearance.setColorScheme('dark');
}

// Ask at launch, before the user has entered a PC to reach.
void ensureLocalNetworkAccess();

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PCRemoteProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            ...(shellMode
              ? { header: (props) => <ShellHeader {...props} /> }
              : null),
            headerStyle: {
              backgroundColor:
                Platform.OS === 'ios' ? 'rgba(23, 26, 33, 0.85)' : Colors.chrome,
            },
            headerBlurEffect:
              Platform.OS === 'ios' ? 'systemChromeMaterialDark' : undefined,
            headerUserInterfaceStyle:
              Platform.OS === 'ios' ? 'dark' : undefined,
            headerBackButtonDisplayMode:
              Platform.OS === 'ios' ? 'minimal' : undefined,
            headerTintColor: Colors.textBright,
            headerTitleStyle: {
              fontWeight: '700',
              fontSize: 16,
            },
            headerShadowVisible: false,
            // Every screen is portrait except the full screen keyboard.
            orientation: Platform.OS === 'web' ? undefined : 'portrait_up',
            contentStyle: { backgroundColor: Colors.bg },
          }}
        >
          <Stack.Screen
            name="index"
            options={{
              title: Platform.OS === 'ios' ? '' : 'Cerberus',
              ...(Platform.OS !== 'ios'
                ? {
                    headerTitle: () => (
                      <View style={styles.headerTitleRow}>
                        <Image
                          source={require('../assets/icon.png')}
                          style={styles.headerIcon}
                          resizeMode="contain"
                        />
                        <Text style={styles.headerTitleText}>Cerberus</Text>
                      </View>
                    ),
                  }
                : null),
            }}
          />
          <Stack.Screen name="games" options={{ title: 'Game Library' }} />
          <Stack.Screen
            name="shortcuts"
            options={{ title: 'Desktop Shortcuts' }}
          />
          <Stack.Screen name="windows" options={{ title: 'Open Windows' }} />
          <Stack.Screen name="updates" options={{ title: 'Windows Update' }} />
          <Stack.Screen name="group" options={{ title: 'Manage PCs' }} />
          <Stack.Screen name="tv" options={{ title: 'TV Remote' }} />
          <Stack.Screen
            name="remote"
            options={{ title: 'Remote Input', gestureEnabled: false }}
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
          <Stack.Screen
            name="settings"
            options={{
              title: 'Settings',
              presentation: 'modal',
              ...(Platform.OS === 'ios'
                ? {
                    headerStyle: { backgroundColor: '#1c1c1e' },
                    headerBlurEffect: undefined,
                    contentStyle: { backgroundColor: '#1c1c1e' },
                  }
                : null),
            }}
          />
        </Stack>
        <AuthPromptModal />
      </PCRemoteProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIcon: {
    width: 24,
    height: 24,
    borderRadius: 5,
  },
  headerTitleText: {
    color: Colors.textBright,
    fontWeight: '700',
    fontSize: 16,
  },
});
