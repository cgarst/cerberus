import { Alert, Platform } from 'react-native';
import { HealthResponse } from '../api/models';

/** Asks first if switching to the profile would close a running game. True to go ahead. */
export function confirmSwitch(health: HealthResponse, profileId: string): Promise<boolean> {
  const profile = health.profiles?.find((p) => p.id.toLowerCase() === profileId.toLowerCase());
  if (!profile?.closesGame) return Promise.resolve(true);

  const title = `Close ${profile.closesGame}?`;
  const message = `Switching to ${profile.name} closes it. Unsaved progress is lost.`;
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Close and Switch', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
