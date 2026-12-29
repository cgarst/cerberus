/** The pieces every screen is built from, after iOSScriptingApp/ui.tsx. */
import React, { ComponentRef, ReactNode, Ref, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Accent, Colors, Radii, Type } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { Icon } from './Icon';
import { Surface } from './Surface';

export { Icon, Surface };

export type Feel = 'light' | 'medium' | 'success' | 'warning';

export function T({
  s = 'body',
  bold,
  color = Colors.textBright,
  center,
  style,
  ...rest
}: TextProps & { s?: keyof typeof Type; bold?: boolean; color?: string; center?: boolean }) {
  return (
    <Text
      {...rest}
      style={[
        Type[s] as TextStyle,
        { color },
        bold && styles.bold,
        center && styles.center,
        style,
      ]}
    />
  );
}

export const Row = ({
  gap = 8,
  style,
  children,
}: {
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) => <View style={[styles.row, { gap }, style]}>{children}</View>;

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Surface style={[styles.card, style]}>{children}</Surface>;
}

export function Header({ text }: { text: string }) {
  return (
    <T s="caption2" bold color={Colors.textSecondary} accessibilityRole="header">
      {text}
    </T>
  );
}

export type ButtonVariant = 'bordered' | 'prominent' | 'glass' | 'glassProminent' | 'plain';

/** SwiftUI's button styles. A button with no haptic of its own taps lightly. */
export function Btn({
  variant = 'bordered',
  tint = Accent,
  radius = variant === 'bordered' || variant === 'prominent' ? Radii.sm : Radii.pill,
  feel = 'light',
  disabled,
  selected,
  onPress,
  label,
  style,
  contentStyle,
  children,
}: {
  variant?: ButtonVariant;
  tint?: string;
  radius?: number;
  feel?: Feel;
  disabled?: boolean;
  selected?: boolean;
  onPress: () => void;
  /** Read by screen readers, for a button with no words. */
  label?: string;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const content =
    typeof children === 'string' ? (
      <T
        s="body"
        color={variant === 'prominent' || variant === 'glassProminent' ? Colors.textBright : tint}
        numberOfLines={1}
      >
        {children}
      </T>
    ) : (
      children
    );
  const inner = [styles.button, contentStyle];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), selected }}
      disabled={disabled}
      onPress={() => {
        triggerHaptic(feel);
        onPress();
      }}
      hitSlop={variant === 'plain' ? 8 : 0}
      android_ripple={variant === 'plain' ? undefined : { color: Colors.ripple }}
      style={({ pressed }) => [
        { borderRadius: radius, overflow: Platform.OS === 'android' ? 'hidden' : 'visible' },
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {variant === 'plain' ? (
        content
      ) : variant === 'glass' || variant === 'glassProminent' ? (
        <Surface
          kind={variant === 'glass' ? 'glass' : 'tinted'}
          tint={variant === 'glass' ? undefined : tint}
          radius={radius}
          interactive
          style={inner}
        >
          {content}
        </Surface>
      ) : (
        <View
          style={[
            inner,
            { borderRadius: radius, backgroundColor: variant === 'prominent' ? tint : `${tint}2e` },
          ]}
        >
          {content}
        </View>
      )}
    </Pressable>
  );
}

export function BigButton({
  title,
  icon,
  color,
  disabled,
  floating,
  onPress,
}: {
  title: string;
  icon: string;
  color: string;
  disabled?: boolean;
  /** Liquid Glass is only for controls that sit above the scrolling content. */
  floating?: boolean;
  onPress: () => void;
}) {
  return (
    <Btn
      variant={floating ? 'glassProminent' : 'prominent'}
      tint={color}
      radius={Radii.lg}
      feel="medium"
      disabled={disabled}
      onPress={onPress}
      contentStyle={styles.big}
    >
      <Icon name={icon} color={Colors.textBright} />
      <T s="headline" numberOfLines={1} adjustsFontSizeToFit style={styles.shrink}>
        {title}
      </T>
    </Btn>
  );
}

/** A button with an icon over its name. */
export function Tile({
  title,
  icon,
  color = Colors.steamBlue,
  textColor = Colors.textBright,
  tint,
  feel,
  disabled,
  onPress,
}: {
  title: string;
  icon: string;
  color?: string;
  textColor?: string;
  tint?: string;
  feel?: Feel;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Btn
      tint={tint}
      radius={Radii.lg}
      feel={feel}
      disabled={disabled}
      onPress={onPress}
      style={styles.flex}
      contentStyle={styles.tile}
    >
      <Icon name={icon} color={color} />
      <T s="caption2" bold color={textColor} numberOfLines={1} adjustsFontSizeToFit>
        {title}
      </T>
    </Btn>
  );
}

/** A rounded-border text field. */
export function Field({ style, ...props }: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) {
  return (
    <TextInput
      placeholderTextColor={Colors.textMuted}
      keyboardAppearance="dark"
      {...props}
      style={[styles.field, style]}
    />
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <T color={Colors.textSecondary} center style={styles.empty}>
      {text}
    </T>
  );
}

/** Cerberus sends icons as data: URLs. */
export function DataIcon({ data, fallback }: { data?: string | null; fallback: string }) {
  const [failed, setFailed] = useState(false);
  if (data && !failed) {
    const uri = data.startsWith('data:') ? data : `data:image/png;base64,${data}`;
    return <Image source={{ uri }} style={styles.icon} resizeMode="contain" onError={() => setFailed(true)} />;
  }
  return (
    <View style={[styles.icon, styles.iconFallback]}>
      <Icon name={fallback} color={Colors.steamBlue} size={18} />
    </View>
  );
}

/** A scrolling screen, with pull to refresh and controls floating at the bottom. */
export function Screen({
  children,
  onRefresh,
  footer,
  gap = 14,
  width = 640,
}: {
  children: ReactNode;
  onRefresh?: () => Promise<unknown>;
  footer?: ReactNode;
  gap?: number;
  width?: number;
}) {
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [footerHeight, setFooterHeight] = useState(0);
  const sides = { paddingLeft: 14 + insets.left, paddingRight: 14 + insets.right };
  return (
    <View style={styles.screen}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[
          styles.content,
          sides,
          { paddingBottom: 14 + (footer ? footerHeight : insets.bottom) },
        ]}
        refreshControl={
          onRefresh && Platform.OS !== 'web' ? (
            <RefreshControl
              refreshing={refreshing}
              tintColor={Colors.textSecondary}
              onRefresh={async () => {
                setRefreshing(true);
                await onRefresh();
                setRefreshing(false);
              }}
            />
          ) : undefined
        }
      >
        <View style={{ width: '100%', maxWidth: width, gap }}>{children}</View>
      </ScrollView>
      {footer ? (
        <View
          pointerEvents="box-none"
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
          style={[styles.footer, sides, { paddingBottom: 8 + insets.bottom }]}
        >
          <View style={{ width: '100%', maxWidth: width - 28, gap: 8 }}>{footer}</View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { alignItems: 'center', paddingTop: 14 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 8, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  card: { padding: 14, gap: 10 },
  bold: { fontWeight: '700' },
  center: { textAlign: 'center' },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  big: { minHeight: 48 },
  tile: { flexDirection: 'column', gap: 5, minHeight: 58 },
  field: {
    minHeight: 36,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: Radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: '#000000',
    color: Colors.textBright,
    fontSize: 17,
  },
  empty: { padding: 30 },
  icon: { width: 24, height: 24 },
  iconFallback: { alignItems: 'center', justifyContent: 'center' },
});
