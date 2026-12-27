import { ReactNode } from 'react';
import { Alert } from 'react-native';
import type { PasswordRequest } from './passwordTypes';

export function usePasswordPrompt(): { ask: (request: PasswordRequest) => void; element: ReactNode } {
  return {
    ask: ({ title, submit }) =>
      Alert.prompt(
        title,
        'Enter the Cerberus password.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: (password?: string) => password && submit(password) },
        ],
        'secure-text'
      ),
    element: null,
  };
}
