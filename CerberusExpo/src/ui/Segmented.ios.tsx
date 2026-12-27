import React from 'react';
import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { triggerHaptic } from '../utils/haptics';
import type { SegmentedProps } from './segmentedTypes';

export function Segmented({ options, value, onChange, label, menu }: SegmentedProps) {
  return (
    <Host matchContents={{ vertical: true }} colorScheme="dark">
      <Picker
        label={label}
        selection={value}
        onSelectionChange={(next: string) => {
          if (next === value) return;
          triggerHaptic('light');
          onChange(next);
        }}
        modifiers={[pickerStyle(menu ? 'menu' : 'segmented')]}
      >
        {options.map((option) => (
          <Text key={option.id} modifiers={[tag(option.id)]}>
            {option.label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}
