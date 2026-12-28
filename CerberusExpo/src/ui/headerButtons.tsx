import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { Colors } from '../theme';
import { triggerHaptic } from '../utils/haptics';
import { Btn, Icon, Surface, T } from './kit';
import type { HeaderItem } from './headerTypes';

/** The buttons at the trailing end of the navigation bar. */
export function HeaderButtons({ items }: { items: HeaderItem[] }) {
  const [menu, setMenu] = React.useState<HeaderItem | null>(null);
  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.bar}>
              {items.map((item) => (
                <Btn
                  key={item.label}
                  variant="plain"
                  label={item.label}
                  disabled={item.disabled}
                  onPress={() => (item.menu ? setMenu(item) : item.onPress?.())}
                  style={styles.button}
                >
                  <Icon name={item.icon} color={Colors.textBright} size={19} />
                </Btn>
              ))}
            </View>
          ),
        }}
      />
      <Modal visible={Boolean(menu)} transparent animationType="fade" onRequestClose={() => setMenu(null)}>
        <Pressable style={styles.shade} onPress={() => setMenu(null)}>
          <Surface style={styles.menu}>
            {menu?.menu?.map((choice) => (
              <Pressable
                key={choice.key}
                accessibilityRole="button"
                style={styles.choice}
                onPress={() => {
                  triggerHaptic('light');
                  setMenu(null);
                  choice.onPress();
                }}
              >
                <T>{choice.label}</T>
              </Pressable>
            ))}
          </Surface>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 8 },
  button: { padding: 7 },
  shade: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  menu: { width: '100%', maxWidth: 320, alignSelf: 'center' },
  choice: { padding: 14 },
});
