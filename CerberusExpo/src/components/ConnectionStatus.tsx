import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RemoteInputConnectionState } from '../api/remoteInputClient';
import { Colors } from '../theme';

export function ConnectionStatus({ state }: { state: RemoteInputConnectionState }) {
  const color =
    state === 'connected'
      ? Colors.steamGreenBright
      : state === 'connecting'
        ? Colors.orange
        : Colors.red;
  const label =
    state === 'connected'
      ? 'Connected'
      : state === 'connecting'
        ? 'Connecting'
        : 'Disconnected';

  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
});
