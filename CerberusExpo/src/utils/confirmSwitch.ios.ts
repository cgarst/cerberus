import { ActionSheetIOS } from 'react-native';
import { HealthResponse } from '../api/models';
import { switchWarning } from './switchChoices';

/** confirmSwitch.ts as an action sheet. */
export function confirmSwitch(health: HealthResponse, profileId: string): Promise<string | null> {
  const warning = switchWarning(health, profileId);
  if (!warning) return Promise.resolve(profileId);

  const { title, message, keep } = warning;
  const choices = [
    ...(keep ? [{ label: `Use ${keep.name}`, id: keep.id }] : []),
    { label: 'Close and Switch', id: profileId },
  ];
  return new Promise((resolve) => {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...choices.map((c) => c.label), 'Cancel'],
        destructiveButtonIndex: choices.length - 1,
        cancelButtonIndex: choices.length,
        userInterfaceStyle: 'dark',
      },
      (index) => resolve(choices[index]?.id ?? null)
    );
  });
}
