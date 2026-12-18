import { useCallback } from 'react';
import { Alert } from 'react-native';
import { pickTextFile, saveTextFile } from '../utils/backupFile';
import { ConfigBackup, parseBackup } from './backup';
import { usePCRemote } from './usePCRemote';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function count(servers: number): string {
  return servers === 1 ? '1 server' : `${servers} servers`;
}

/** Backup and restore actions for the native Settings screens. */
export function useConfigBackup(commitEdits: () => void) {
  const { createBackup, restoreBackup, servers } = usePCRemote();

  const backUp = useCallback(async () => {
    // Include a host or port that is still being typed.
    commitEdits();
    const name = `cerberus-backup-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      if (await saveTextFile(name, createBackup())) {
        Alert.alert('Backup Saved', 'Sign-ins are not included in the file.');
      }
    } catch (error) {
      Alert.alert('Backup Failed', errorMessage(error));
    }
  }, [commitEdits, createBackup]);

  const restore = useCallback(async () => {
    let backup: ConfigBackup;
    try {
      const contents = await pickTextFile();
      if (contents === null) return;
      backup = parseBackup(contents);
    } catch (error) {
      Alert.alert('Restore Failed', errorMessage(error));
      return;
    }
    Alert.alert(
      'Restore Backup',
      `Replace the ${count(servers.length)} on this device with ${count(backup.servers.length)} from the backup? Sign-ins are kept for servers at the same address.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () => restoreBackup(backup),
        },
      ]
    );
  }, [restoreBackup, servers.length]);

  return { backUp, restore };
}
