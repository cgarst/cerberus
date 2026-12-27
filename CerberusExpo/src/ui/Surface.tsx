import React from 'react';
import { Platform, View, ViewStyle } from 'react-native';
import { Radii } from '../theme';
import type { SurfaceProps } from './types';

// Android and web have no Liquid Glass: a translucent fill with a hairline edge
// stands in for it, blurring what is behind where the browser can.
const blur = (radius: number) =>
  Platform.OS === 'web'
    ? ({ backdropFilter: `blur(${radius}px) saturate(160%)` } as unknown as ViewStyle)
    : null;

export function Surface({ kind = 'material', radius = Radii.card, tint, style, children }: SurfaceProps) {
  const fill: ViewStyle =
    kind === 'material'
      ? { backgroundColor: Platform.OS === 'web' ? 'rgba(48, 54, 66, 0.72)' : '#2a303b' }
      : {
          backgroundColor:
            kind === 'tinted' && tint
              ? tint
              : Platform.OS === 'web'
              ? 'rgba(68, 76, 92, 0.6)'
              : 'rgba(56, 63, 76, 0.95)',
          borderWidth: 1,
          borderColor: 'rgba(255, 255, 255, 0.18)',
          elevation: Platform.OS === 'android' ? 4 : 0,
        };
  return (
    <View style={[{ borderRadius: radius, overflow: 'hidden' }, fill, blur(24), style]}>
      {children}
    </View>
  );
}
