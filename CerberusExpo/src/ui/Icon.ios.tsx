import React from 'react';
import { SymbolView, SymbolViewProps } from 'expo-symbols';
import type { IconProps } from './types';

export function Icon({ name, size = 17, color, style }: IconProps) {
  return (
    <SymbolView
      name={name as SymbolViewProps['name']}
      size={size}
      tintColor={color}
      resizeMode="scaleAspectFit"
      style={[{ width: size * 1.25, height: size * 1.25 }, style]}
    />
  );
}
