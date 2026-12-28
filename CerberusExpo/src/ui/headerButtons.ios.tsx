import React from 'react';
import { Stack } from 'expo-router';
import { triggerHaptic } from '../utils/haptics';
import type { HeaderItem } from './headerTypes';

export function HeaderButtons({ items }: { items: HeaderItem[] }) {
  return (
    <Stack.Toolbar placement="right">
      {items.map((item) =>
        item.menu ? (
          <Stack.Toolbar.Menu
            key={item.label}
            icon={item.icon as never}
            accessibilityLabel={item.label}
            title={item.label}
          >
            {item.menu.map((choice) => (
              <Stack.Toolbar.MenuAction key={choice.key} onPress={choice.onPress}>
                {choice.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        ) : (
          <Stack.Toolbar.Button
            key={item.label}
            icon={item.icon as never}
            accessibilityLabel={item.label}
            disabled={item.disabled}
            onPress={() => {
              triggerHaptic('light');
              item.onPress?.();
            }}
          />
        )
      )}
    </Stack.Toolbar>
  );
}
