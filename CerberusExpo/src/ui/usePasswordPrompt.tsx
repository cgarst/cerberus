import React, { ReactNode, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { Colors } from '../theme';
import { Btn, Field, Row, Surface, T } from './kit';
import type { PasswordRequest } from './passwordTypes';

/**
 * Asks for a password. Render `element` somewhere on the screen; `ask` shows it.
 * Android and web have no system prompt that hides what is typed.
 */
export function usePasswordPrompt(): { ask: (request: PasswordRequest) => void; element: ReactNode } {
  const [request, setRequest] = useState<PasswordRequest | null>(null);
  const [password, setPassword] = useState('');

  const close = () => {
    setRequest(null);
    setPassword('');
  };
  const submit = () => {
    if (!password) return;
    request?.submit(password);
    close();
  };

  return {
    ask: setRequest,
    element: request ? (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        <View style={styles.shade}>
          <Surface style={styles.dialog}>
            <T s="headline" center>
              {request.title}
            </T>
            <T s="footnote" center color={Colors.textSecondary}>
              Enter the Cerberus password.
            </T>
            <Field
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={submit}
              placeholder="Password"
              secureTextEntry
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Row style={styles.buttons}>
              <Btn onPress={close}>Cancel</Btn>
              <Btn variant="prominent" disabled={!password} onPress={submit}>
                Sign In
              </Btn>
            </Row>
          </Surface>
        </View>
      </Modal>
    ) : null,
  };
}

const styles = StyleSheet.create({
  shade: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  dialog: { width: '100%', maxWidth: 320, padding: 16, gap: 12 },
  buttons: { justifyContent: 'flex-end' },
});
