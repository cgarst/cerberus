import React from 'react';
import { usePCRemote } from '../../state/usePCRemote';
import { Colors } from '../../theme';
import { BigButton, Card, T } from '../../ui/kit';
import { usePasswordPrompt } from '../../ui/usePasswordPrompt';

export function SignInCard() {
  const vm = usePCRemote();
  const prompt = usePasswordPrompt();
  if (vm.passwordNotSet) {
    return (
      <Card>
        <T s="headline">Set a password on your PC</T>
        <T s="footnote" color={Colors.textSecondary}>
          Nothing works until your PC has a password. Open CerberusService Setup on the PC and set one, then sign in here.
        </T>
      </Card>
    );
  }
  if (!vm.authRequired) return null;
  return (
    <Card>
      <T s="footnote" color={Colors.textSecondary}>
        Enter the Cerberus password configured on {vm.pcLabel} to sign in.
      </T>
      {vm.authError ? (
        <T s="footnote" color={Colors.red}>
          {vm.authError}
        </T>
      ) : null}
      <BigButton
        title="SIGN IN"
        icon="key.fill"
        color="#1283d6"
        disabled={vm.authSubmitting}
        onPress={() =>
          prompt.ask({ title: `Sign in to ${vm.pcLabel}`, submit: (password) => void vm.login(password) })
        }
      />
      {prompt.element}
    </Card>
  );
}
