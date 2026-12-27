import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Radii } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { T } from './kit';
import type { SegmentedProps } from './segmentedTypes';

export function Segmented({ options, value, onChange, label }: SegmentedProps) {
  return (
    <View style={styles.track} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => {
              if (selected) return;
              triggerHaptic('light');
              onChange(option.id);
            }}
            style={[styles.segment, selected && styles.selected]}
          >
            <T s="footnote" bold={selected} numberOfLines={1}>
              {option.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 2,
    borderRadius: Radii.sm,
    backgroundColor: 'rgba(118, 118, 128, 0.24)',
  },
  segment: {
    flex: 1,
    minHeight: 28,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.xs,
  },
  selected: { backgroundColor: '#636366' },
});
