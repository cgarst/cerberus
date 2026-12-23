import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ConnectionStatus } from '../src/components/ConnectionStatus';
import { NATIVE_BAR } from '../src/components/ShellHeader';
import { SteamPressable } from '../src/components/SteamSurface';
import { inShell } from '../src/shell';
import { useRemoteInput } from '../src/state/useRemoteInput';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';

const VK_SHIFT = 0x10;
const VK_CONTROL = 0x11;
const VK_ALT = 0x12;
const VK_WIN = 0x5b;

const REPEAT_DELAY_MS = 400;
const REPEAT_INTERVAL_MS = 60;

interface KeyDef {
  label: string;
  vk: number;
  /** Shown above the label; typed with Shift. */
  shifted?: string;
  /** Width in key units. Every row adds up to 16. */
  width?: number;
  modifier?: boolean;
  /** Sends again while held. */
  repeat?: boolean;
}

const letters = (chars: string): KeyDef[] =>
  [...chars].map((c) => ({ label: c, vk: c.charCodeAt(0) }));

const fKeys: KeyDef[] = Array.from({ length: 12 }, (_, i) => ({
  label: `F${i + 1}`,
  vk: 0x70 + i,
}));

const digits: KeyDef[] = [...'1234567890'].map((d, i) => ({
  label: d,
  shifted: '!@#$%^&*()'[i],
  vk: d.charCodeAt(0),
}));

// US layout virtual-key codes, arranged as a 70% keyboard.
const ROWS: KeyDef[][] = [
  [
    { label: 'Esc', vk: 0x1b },
    ...fKeys,
    { label: 'PrtSc', vk: 0x2c },
    { label: 'Ins', vk: 0x2d },
    { label: 'Del', vk: 0x2e, repeat: true },
  ],
  [
    { label: '`', shifted: '~', vk: 0xc0 },
    ...digits,
    { label: '-', shifted: '_', vk: 0xbd },
    { label: '=', shifted: '+', vk: 0xbb },
    { label: '⌫', vk: 0x08, width: 2, repeat: true },
    { label: 'Home', vk: 0x24 },
  ],
  [
    { label: 'Tab', vk: 0x09, width: 1.5 },
    ...letters('QWERTYUIOP'),
    { label: '[', shifted: '{', vk: 0xdb },
    { label: ']', shifted: '}', vk: 0xdd },
    { label: '\\', shifted: '|', vk: 0xdc, width: 1.5 },
    { label: 'PgUp', vk: 0x21, repeat: true },
  ],
  [
    { label: 'Caps', vk: 0x14, width: 1.75 },
    ...letters('ASDFGHJKL'),
    { label: ';', shifted: ':', vk: 0xba },
    { label: "'", shifted: '"', vk: 0xde },
    { label: 'Enter', vk: 0x0d, width: 2.25 },
    { label: 'PgDn', vk: 0x22, repeat: true },
  ],
  [
    { label: 'Shift', vk: VK_SHIFT, width: 2.25, modifier: true },
    ...letters('ZXCVBNM'),
    { label: ',', shifted: '<', vk: 0xbc },
    { label: '.', shifted: '>', vk: 0xbe },
    { label: '/', shifted: '?', vk: 0xbf },
    { label: 'Shift', vk: VK_SHIFT, width: 1.75, modifier: true },
    { label: '↑', vk: 0x26, repeat: true },
    { label: 'End', vk: 0x23 },
  ],
  [
    { label: 'Ctrl', vk: VK_CONTROL, width: 1.25, modifier: true },
    { label: 'Win', vk: VK_WIN, width: 1.25, modifier: true },
    { label: 'Alt', vk: VK_ALT, width: 1.25, modifier: true },
    { label: 'Space', vk: 0x20, width: 6.25, repeat: true },
    { label: 'Alt', vk: VK_ALT, modifier: true },
    { label: 'Menu', vk: 0x5d },
    { label: 'Ctrl', vk: VK_CONTROL, modifier: true },
    { label: '←', vk: 0x25, repeat: true },
    { label: '↓', vk: 0x28, repeat: true },
    { label: '→', vk: 0x27, repeat: true },
  ],
];

export default function KeyboardScreen() {
  const insets = useSafeAreaInsets();
  // Measured after layout: the static web render has no window size.
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Scriptable can't lock the orientation, so in portrait the keyboard is drawn
  // on its side: turn the phone and it reads as landscape.
  const rotated = inShell && size.height > size.width;
  const width = rotated ? size.height : size.width;
  // Scriptable's buttons take every touch across the top of the iPhone.
  const top = inShell ? Math.max(insets.top, NATIVE_BAR) : insets.top;
  // The safe area as the keyboard sees it, which turns with it.
  const edges = rotated
    ? { top: insets.right, right: insets.bottom, bottom: insets.left, left: top }
    : { ...insets, top };
  const { clientRef, connState } = useRemoteInput();
  // Modifiers stay armed until the next key, so one finger can type a shortcut.
  const [modifiers, setModifiers] = useState<number[]>([]);
  const modifiersRef = useRef<number[]>([]);
  const repeatTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateModifiers = (next: number[]) => {
    modifiersRef.current = next;
    setModifiers(next);
  };

  const stopRepeat = useCallback(() => {
    if (repeatTimer.current) {
      clearTimeout(repeatTimer.current);
      repeatTimer.current = null;
    }
  }, []);

  useEffect(() => stopRepeat, [stopRepeat]);

  const send = (vks: number[]) => {
    if (vks.length > 1) {
      clientRef.current?.sendCombo(vks);
    } else {
      clientRef.current?.sendKey(vks[0], 'press');
    }
  };

  const handlePressIn = (key: KeyDef) => {
    stopRepeat();
    if (!key.repeat) return;

    // Repeating keys act on touch down; the rest act on release.
    triggerHaptic('light');
    const vks = [...modifiersRef.current, key.vk];
    updateModifiers([]);
    send(vks);
    const again = (delay: number) => {
      repeatTimer.current = setTimeout(() => {
        send(vks);
        again(REPEAT_INTERVAL_MS);
      }, delay);
    };
    again(REPEAT_DELAY_MS);
  };

  const handlePress = (key: KeyDef) => {
    if (key.repeat) return;
    triggerHaptic('light');
    const armed = modifiersRef.current;
    if (key.modifier) {
      const wasArmed = armed.includes(key.vk);
      // A second tap on Win opens Start; on the others it just releases.
      if (wasArmed && key.vk === VK_WIN) send([...armed]);
      updateModifiers(
        wasArmed
          ? key.vk === VK_WIN
            ? []
            : armed.filter((vk) => vk !== key.vk)
          : [...armed, key.vk]
      );
      return;
    }
    send([...armed, key.vk]);
    updateModifiers([]);
  };

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/remote');
  };

  const shiftArmed = modifiers.includes(VK_SHIFT);

  return (
    <View
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize({ width: w, height: h });
      }}
      style={styles.root}
    >
      <StatusBar hidden />

      <View
        style={[
          styles.page,
          {
            paddingTop: 6 + edges.top,
            paddingBottom: 6 + edges.bottom,
            paddingLeft: 6 + edges.left,
            paddingRight: 6 + edges.right,
          },
          rotated && {
            position: 'absolute',
            width: size.height,
            height: size.width,
            left: (size.width - size.height) / 2,
            top: (size.height - size.width) / 2,
            transform: [{ rotate: '90deg' }],
          },
        ]}
      >

        <View style={styles.topBar}>
          <ConnectionStatus state={connState} />
          <SteamPressable
            style={styles.closeBtn}
            onPress={close}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close keyboard"
          >
            <Ionicons name="close" size={20} color={Colors.text} />
          </SteamPressable>
        </View>

        {/* The height cap keeps keys from stretching tall in a portrait browser. */}
        <View style={[styles.keyboard, width > 0 && { maxHeight: width * 0.6 }]}>
          {ROWS.map((row, rowIndex) => (
            <View key={rowIndex} style={[styles.row, rowIndex === 0 && styles.functionRow]}>
              {row.map((key, keyIndex) => {
                const armed = !!key.modifier && modifiers.includes(key.vk);
                return (
                  <View key={keyIndex} style={[styles.cell, { flexGrow: key.width ?? 1 }]}>
                    <SteamPressable
                      style={[styles.key, armed && styles.keyArmed]}
                      onPressIn={() => handlePressIn(key)}
                      onPressOut={stopRepeat}
                      onPress={() => handlePress(key)}
                      accessibilityRole="button"
                      accessibilityLabel={key.label}
                      accessibilityState={key.modifier ? { selected: armed } : undefined}
                    >
                      {key.shifted ? (
                        <Text
                          style={[styles.shiftedText, shiftArmed && styles.shiftedTextActive]}
                          numberOfLines={1}
                        >
                          {key.shifted}
                        </Text>
                      ) : null}
                      <Text style={styles.keyText} numberOfLines={1} adjustsFontSizeToFit>
                        {key.label}
                      </Text>
                    </SteamPressable>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.bg,
    overflow: 'hidden',
  },
  page: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingBottom: 4,
  },
  closeBtn: {
    width: 44,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  keyboard: {
    flex: 1,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  functionRow: {
    flex: 0.75,
    marginBottom: 4,
  },
  // Zero basis makes widths proportional to key units, padding included.
  cell: {
    flexBasis: 0,
    padding: 2,
  },
  key: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.sm,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    overflow: 'hidden',
  },
  keyArmed: {
    backgroundColor: Colors.steamBlueDeep,
    borderColor: Colors.steamBlueBright,
  },
  keyText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  shiftedText: {
    fontSize: 10,
    color: Colors.textMuted,
  },
  shiftedTextActive: {
    color: Colors.textBright,
  },
});
