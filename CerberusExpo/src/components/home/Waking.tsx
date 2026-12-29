import React from 'react';
import { StyleSheet } from 'react-native';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors } from '../../theme';
import { Btn, Card, T } from '../../ui/kit';

export function Waking() {
  const vm = usePCRemote();
  const target = vm.profiles.find((p) => p.id.toLowerCase() === vm.wakeTargetMode?.toLowerCase());
  return (
    <Card>
      <T s="headline" color={Colors.orange}>
        {target ? `WAKING FOR ${target.name.toUpperCase()}…` : 'WAKING PC…'}
      </T>
      <T s="footnote" color={Colors.textSecondary}>
        {vm.wakeGameName
          ? `${vm.wakeGameName} starts when the PC is ready`
          : 'Magic packet sent · waiting for CerberusService'}
      </T>
      <Btn tint={Colors.red} feel="warning" onPress={vm.cancelWake} contentStyle={styles.button}>
        <T s="subheadline" bold color={Colors.red}>
          Cancel Wake
        </T>
      </Btn>
    </Card>
  );
}

const styles = StyleSheet.create({ button: { minHeight: 54 } });
