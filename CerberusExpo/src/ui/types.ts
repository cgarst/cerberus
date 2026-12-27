import type { ReactNode } from 'react';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';

export interface IconProps {
  /** An SF Symbol name. */
  name: string;
  size?: number;
  color: string;
  style?: StyleProp<TextStyle & ViewStyle>;
}

/**
 * `material` is a card, `glass` a control floating over content, and `tinted` the
 * floating call to action.
 */
export interface SurfaceProps {
  kind?: 'material' | 'glass' | 'tinted';
  radius?: number;
  tint?: string;
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}
