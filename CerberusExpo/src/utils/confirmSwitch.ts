import { Alert } from 'react-native';
import { HealthResponse } from '../api/models';
import { switchWarning } from './switchChoices';

/**
 * Asks first if switching to the profile would close a running game. Returns the profile to
 * switch to, which can be one that keeps the game, or null to stay.
 */
export function confirmSwitch(health: HealthResponse, profileId: string): Promise<string | null> {
  const warning = switchWarning(health, profileId);
  if (!warning) return Promise.resolve(profileId);

  const { title, message, keep } = warning;
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        ...(keep ? [{ text: `Use ${keep.name}`, onPress: () => resolve(keep.id) }] : []),
        { text: 'Close and Switch', style: 'destructive' as const, onPress: () => resolve(profileId) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) }
    );
  });
}
