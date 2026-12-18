import React, { useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoomAgentClient } from '../src/api/roomAgentClient';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';

export default function BroadcastScreen() {
  const vm = usePCRemote();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const available =
    vm.pcOnline &&
    Boolean(vm.health?.broadcastSupported) &&
    !vm.health?.locked;
  const canSend = available && !sending && message.trim().length > 0;

  const send = async () => {
    if (!canSend) return;
    triggerHaptic('medium');
    setSending(true);
    setResult(null);
    try {
      if (!vm.isDemoMode) {
        await new RoomAgentClient({
          pcHost: vm.pcHost,
          pcPort: vm.pcPort,
          bearerToken: vm.bearerToken,
          pcMac: '',
          broadcastIp: '',
          wakeTimeoutSeconds: 0,
        }).broadcast(message.trim(), vm.broadcastSeconds);
      }
      setResult({ ok: true, text: 'Broadcast sent' });
    } catch (err) {
      setResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.content,
        { paddingLeft: 14 + insets.left, paddingRight: 14 + insets.right },
      ]}
    >
      <SteamSurface featured>
        <View style={styles.card}>
          <TextInput
            value={message}
            onChangeText={(text) => {
              setMessage(text);
              setResult(null);
            }}
            onSubmitEditing={() => void send()}
            placeholder="Message to show full screen"
            placeholderTextColor={Colors.textMuted}
            maxLength={200}
            autoFocus
            returnKeyType="send"
            keyboardAppearance="dark"
            accessibilityLabel="Broadcast message"
            style={styles.input}
          />
          <SteamPressable
            onPress={() => void send()}
            disabled={!canSend}
            accessibilityRole="button"
            style={[styles.button, !canSend && styles.disabled]}
          >
            <Text style={styles.buttonText}>
              {sending ? 'SENDING…' : 'SEND'}
            </Text>
          </SteamPressable>
          <Text style={styles.detail}>
            Shows for {vm.broadcastSeconds} seconds.
            {Platform.OS === 'web' ? '' : ' Change this in Settings.'}
          </Text>
          {!available ? (
            <Text style={styles.error}>This PC cannot show a message now.</Text>
          ) : null}
          {result ? (
            <Text style={result.ok ? styles.success : styles.error}>
              {result.text}
            </Text>
          ) : null}
        </View>
      </SteamSurface>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingVertical: 14,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  card: { padding: 16, gap: 10 },
  input: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: Radii.sm,
    backgroundColor: Colors.bgDeep,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.text,
    fontSize: 14,
  },
  button: {
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  buttonText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.steamBlue,
  },
  disabled: { opacity: 0.45 },
  detail: { fontSize: 12, color: Colors.textSecondary },
  success: { fontSize: 12, color: Colors.steamGreenBright },
  error: { fontSize: 12, color: Colors.red },
});
