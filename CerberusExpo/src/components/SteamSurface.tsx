// The setup and Windows Update screens' panels and buttons, on the shared surfaces.
import React from 'react';
import { Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import { Colors } from '../theme';
import { Surface } from '../ui/Surface';

export function SteamSurface({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Surface style={style}>{children}</Surface>;
}

export function SteamPressable({ style, children, ...rest }: PressableProps) {
  return (
    <Pressable
      android_ripple={{ color: Colors.ripple }}
      {...rest}
      style={(state) => [
        typeof style === 'function' ? style(state) : style,
        state.pressed && { opacity: 0.78 },
      ]}
    >
      {children}
    </Pressable>
  );
}
