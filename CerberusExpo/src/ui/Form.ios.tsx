import React, { useEffect, useRef } from 'react';
import {
  Button,
  Form as SwiftForm,
  Host,
  LabeledContent,
  Picker,
  SecureField,
  Section as SwiftSection,
  SwipeActions,
  Text,
  TextField,
  Toggle,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  autocorrectionDisabled,
  disabled as disable,
  foregroundStyle,
  keyboardType,
  multilineTextAlignment,
  onSubmit as submitted,
  pickerStyle,
  tag,
  textInputAutocapitalization,
} from '@expo/ui/swift-ui/modifiers';
import { Colors } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import type * as P from './formTypes';

export function Form({ children }: P.FormProps) {
  return (
    <Host style={{ flex: 1 }} colorScheme="dark">
      <SwiftForm>{children}</SwiftForm>
    </Host>
  );
}

export function Section({ title, footer, children }: P.SectionProps) {
  return (
    <SwiftSection title={title} footer={footer ? <Text>{footer}</Text> : undefined}>
      {children}
    </SwiftSection>
  );
}

const KEYBOARDS = {
  default: 'default',
  url: 'url',
  'number-pad': 'ascii-capable-number-pad',
  'decimal-pad': 'decimal-pad',
} as const;

export function FieldRow(props: P.FieldRowProps) {
  const { placeholder, label, value, onChange, onBlur, keyboard, autoCapitalize, labeled, secure, onSubmit } = props;
  const text = useNativeState(value);
  const typed = useRef(value);
  // Follows changes made elsewhere, such as a tidied-up address or a restored backup.
  useEffect(() => {
    if (value === typed.current) return;
    typed.current = value;
    text.set(value);
  }, [text, value]);
  const Field = secure ? SecureField : TextField;
  const field = (
    <Field
      text={text}
      placeholder={placeholder}
      onTextChange={(next) => {
        typed.current = next;
        onChange(next);
      }}
      onFocusChange={(focused) => {
        if (!focused) onBlur?.();
      }}
      modifiers={[
        accessibilityLabel(label),
        keyboardType(KEYBOARDS[keyboard ?? 'default']),
        textInputAutocapitalization(autoCapitalize === 'none' || !autoCapitalize ? 'never' : autoCapitalize),
        autocorrectionDisabled(true),
        ...(labeled ? [multilineTextAlignment('trailing')] : []),
        ...(onSubmit ? [submitted(onSubmit)] : []),
      ]}
    />
  );
  return labeled ? <LabeledContent label={label}>{field}</LabeledContent> : field;
}

export function ButtonRow({ title, icon, destructive, disabled, onPress }: P.ButtonRowProps) {
  return (
    <Button
      label={title}
      systemImage={icon as never}
      role={destructive ? 'destructive' : undefined}
      // The role reddens only the title, and tint() leaves the icon blue.
      modifiers={[
        ...(destructive ? [foregroundStyle(disabled ? Colors.textMuted : 'red')] : []),
        disable(Boolean(disabled)),
      ]}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
    />
  );
}

export function NavRow({ title, onPress, onRemove }: P.NavRowProps) {
  const row = (
    <Button
      label={title}
      modifiers={[foregroundStyle('white')]}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
    />
  );
  if (!onRemove) return row;
  return (
    <SwipeActions>
      {row}
      <SwipeActions.Actions allowsFullSwipe={false}>
        <Button label="Remove" role="destructive" onPress={onRemove} />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}

export function ItemRow({ title, onRemove }: P.ItemRowProps) {
  return (
    <SwipeActions>
      <Text>{title}</Text>
      <SwipeActions.Actions>
        <Button label="Remove" role="destructive" onPress={onRemove} />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}

export function ToggleRow({ title, value, onChange }: P.ToggleRowProps) {
  return (
    <Toggle
      label={title}
      isOn={value}
      onIsOnChange={(next) => {
        triggerHaptic('light');
        onChange(next);
      }}
    />
  );
}

export function PickerRow({ title, value, options, onChange }: P.PickerRowProps) {
  return (
    <Picker
      label={title}
      selection={value}
      onSelectionChange={(next: string) => {
        if (next === value) return;
        triggerHaptic('light');
        onChange(next);
      }}
      modifiers={[pickerStyle('menu')]}
    >
      {options.map((option) => (
        <Text key={option.id} modifiers={[tag(option.id)]}>
          {option.label}
        </Text>
      ))}
    </Picker>
  );
}

export function NoteRow({ text, color = Colors.textSecondary }: P.NoteRowProps) {
  return <Text modifiers={[foregroundStyle(color)]}>{text}</Text>;
}
