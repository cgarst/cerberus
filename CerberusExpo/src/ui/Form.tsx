/** SwiftUI's grouped form, for Android and web. */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Accent, Colors, Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { Icon, T } from './kit';
import { Segmented } from './Segmented';
import type * as P from './formTypes';

export function Form({ children }: P.FormProps) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.form}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
    >
      <View style={styles.column}>{children}</View>
    </ScrollView>
  );
}

export function Section({ title, footer, children }: P.SectionProps) {
  const rows = React.Children.toArray(children);
  return (
    <View style={styles.section}>
      {title ? (
        <T s="footnote" color={Colors.textSecondary} style={styles.inset} accessibilityRole="header">
          {title}
        </T>
      ) : null}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <View key={i} style={i > 0 && styles.divider}>
            {row}
          </View>
        ))}
      </View>
      {footer ? (
        <T s="footnote" color={Colors.textSecondary} style={styles.inset}>
          {footer}
        </T>
      ) : null}
    </View>
  );
}

export function FieldRow(props: P.FieldRowProps) {
  const { placeholder, label, value, onChange, onBlur, keyboard, autoCapitalize, labeled, secure, onSubmit } = props;
  const field = (
    <TextInput
      value={value}
      onChangeText={onChange}
      onBlur={onBlur}
      accessibilityLabel={label}
      placeholder={placeholder}
      placeholderTextColor={Colors.textMuted}
      keyboardType={keyboard}
      keyboardAppearance="dark"
      autoCapitalize={autoCapitalize ?? 'none'}
      autoCorrect={false}
      secureTextEntry={secure}
      onSubmitEditing={onSubmit}
      style={labeled ? [styles.field, styles.flex, styles.trailing] : [styles.row, styles.field]}
    />
  );
  if (!labeled) return field;
  return (
    <View style={styles.row}>
      <T>{label}</T>
      {field}
    </View>
  );
}

export function ButtonRow({ title, icon, destructive, disabled, onPress }: P.ButtonRowProps) {
  const color = destructive ? Colors.red : Accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
      android_ripple={{ color: Colors.ripple }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {icon ? <Icon name={icon} color={color} /> : null}
      <T color={color} style={styles.flex}>
        {title}
      </T>
    </Pressable>
  );
}

export function NavRow({ title, onPress }: P.NavRowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
      android_ripple={{ color: Colors.ripple }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <T style={styles.flex} numberOfLines={1}>
        {title}
      </T>
      <Icon name="chevron.right" color={Colors.textMuted} />
    </Pressable>
  );
}

export function ItemRow({ title, onRemove }: P.ItemRowProps) {
  return (
    <View style={styles.row}>
      <T style={styles.flex}>{title}</T>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${title}`} hitSlop={10} onPress={onRemove}>
        <Icon name="xmark" color={Colors.red} />
      </Pressable>
    </View>
  );
}

export function ToggleRow({ title, value, onChange }: P.ToggleRowProps) {
  return (
    <View style={styles.row}>
      <T style={styles.flex}>{title}</T>
      <Switch
        value={value}
        accessibilityLabel={title}
        trackColor={{ false: '#39393d', true: '#30d158' }}
        thumbColor="#ffffff"
        {...({ activeThumbColor: '#ffffff' } as object)}
        onValueChange={(next) => {
          triggerHaptic('light');
          onChange(next);
        }}
      />
    </View>
  );
}

export function PickerRow({ title, value, options, onChange, menu }: P.PickerRowProps) {
  if (menu) return <Choices title={title} value={value} options={options} onChange={onChange} />;
  return (
    <View style={styles.row}>
      <T style={styles.flex}>{title}</T>
      <View style={styles.picker}>
        <Segmented label={title} value={value} options={options} onChange={onChange} />
      </View>
    </View>
  );
}

/** A value that opens into its choices. */
function Choices({ title, value, options, onChange }: P.PickerRowProps) {
  const [open, setOpen] = React.useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        android_ripple={{ color: Colors.ripple }}
        style={styles.row}
      >
        <T style={styles.flex}>{title}</T>
        <T color={Colors.textSecondary} style={styles.chosen} numberOfLines={1}>
          {options.find((o) => o.id === value)?.label ?? value}
        </T>
        <Icon name={open ? 'chevron.up' : 'chevron.down'} color={Colors.textMuted} />
      </Pressable>
      {open
        ? options.map((option) => (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: option.id === value }}
              onPress={() => {
                setOpen(false);
                if (option.id === value) return;
                triggerHaptic('light');
                onChange(option.id);
              }}
              android_ripple={{ color: Colors.ripple }}
              style={[styles.row, styles.choice]}
            >
              <T style={styles.flex}>{option.label}</T>
              {option.id === value ? <Icon name="checkmark" color={Accent} /> : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}

export function NoteRow({ text, color = Colors.textSecondary }: P.NoteRowProps) {
  return (
    <View style={styles.row}>
      <T s="footnote" color={color} style={styles.flex}>
        {text}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { flex: 1, backgroundColor: '#000000' },
  content: { alignItems: 'center', padding: 16 },
  column: { width: '100%', maxWidth: 640, gap: 26 },
  section: { gap: 7 },
  inset: { paddingHorizontal: 16 },
  group: { borderRadius: Radii.lg, overflow: 'hidden', backgroundColor: '#1c1c1e' },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255, 255, 255, 0.18)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingHorizontal: 16, paddingVertical: 8 },
  field: { color: Colors.textBright, fontSize: 17 },
  picker: { width: 210 },
  flex: { flex: 1 },
  trailing: { textAlign: 'right', minWidth: 0, padding: 0 },
  chosen: { maxWidth: '55%' },
  choice: { paddingLeft: 32 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
});
