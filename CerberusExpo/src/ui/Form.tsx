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

export function FieldRow({ placeholder, label, value, onChange, onBlur, keyboard, autoCapitalize }: P.FieldRowProps) {
  return (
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
      style={[styles.row, styles.field]}
    />
  );
}

export function ButtonRow({ title, icon, destructive, onPress }: P.ButtonRowProps) {
  const color = destructive ? Colors.red : Accent;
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

export function PickerRow({ title, value, options, onChange }: P.PickerRowProps) {
  return (
    <View style={styles.row}>
      <T style={styles.flex}>{title}</T>
      <View style={styles.picker}>
        <Segmented label={title} value={value} options={options} onChange={onChange} />
      </View>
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
  pressed: { opacity: 0.6 },
});
