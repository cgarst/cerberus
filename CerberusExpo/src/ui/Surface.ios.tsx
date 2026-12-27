import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Radii } from '../theme';
import type { SurfaceProps } from './types';

function useReduceTransparency() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then((value) => {
      if (mounted) setReduced(value);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

export function Surface({ kind = 'material', radius = Radii.card, tint, interactive, style, children }: SurfaceProps) {
  const reduced = useReduceTransparency();
  const shape = { borderRadius: radius, overflow: 'hidden' as const };
  if (reduced) {
    const fill = kind === 'tinted' && tint ? tint : '#2a303b';
    return <View style={[shape, { backgroundColor: fill }, style]}>{children}</View>;
  }
  if (kind !== 'material' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable()) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme="dark"
        tintColor={tint}
        isInteractive={interactive}
        style={[{ borderRadius: radius }, style]}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <BlurView
      intensity={100}
      tint="systemMaterialDark"
      style={[shape, kind === 'tinted' && tint ? { backgroundColor: tint } : null, style]}
    >
      {children}
    </BlurView>
  );
}
