import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GestureResponderEvent,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, Stack } from 'expo-router';
import { ConnectionStatus } from '../src/components/ConnectionStatus';
import { usePCRemote } from '../src/state/usePCRemote';
import { usePhysicalKeyboard } from '../src/state/usePhysicalKeyboard';
import { useRemoteInput } from '../src/state/useRemoteInput';
import { Colors } from '../src/theme';
import { Btn, Field, Icon, Row, Surface, T, Tile } from '../src/ui/kit';
import { Segmented } from '../src/ui/Segmented';
import { triggerHaptic } from '../src/utils/haptics';
import type { KeyboardCapture } from '../src/utils/physicalKeyboard';

type SensitivityLevel = 'slow' | 'med' | 'fast';

const SENSITIVITY_MULTIPLIERS: Record<SensitivityLevel, number> = {
  slow: 0.7,
  med: 1.25,
  fast: 2.0,
};

const SENSITIVITY_LABELS: Record<SensitivityLevel, string> = {
  slow: 'Slow',
  med: 'Med',
  fast: 'Fast',
};

const SENSITIVITY_ORDER: SensitivityLevel[] = ['slow', 'med', 'fast'];

interface QuickKeyDef {
  id: string;
  label: string;
  vk?: number;
  combo?: number[];
}

const QUICK_KEYS: QuickKeyDef[] = [
  { id: 'enter', label: 'Enter', vk: 0x0d },
  { id: 'esc', label: 'Esc', vk: 0x1b },
  { id: 'tab', label: 'Tab', vk: 0x09 },
  { id: 'shift-tab', label: 'Shift+Tab', combo: [0x10, 0x09] },
  { id: 'win-g', label: 'Win+G', combo: [0x5b, 0x47] },
  { id: 'win', label: 'Win', vk: 0x5b },
  { id: 'win-tab', label: 'Win+Tab', combo: [0x5b, 0x09] },
  { id: 'alt-f4', label: 'Alt+F4', combo: [0x12, 0x73] },
  { id: 'alt-enter', label: 'Alt+Enter', combo: [0x12, 0x0d] },
  { id: 'left', label: '←', vk: 0x25 },
  { id: 'up', label: '↑', vk: 0x26 },
  { id: 'down', label: '↓', vk: 0x28 },
  { id: 'right', label: '→', vk: 0x27 },
  { id: 'vol-down', label: 'Vol -', vk: 0xae },
  { id: 'vol-mute', label: 'Mute', vk: 0xad },
  { id: 'vol-up', label: 'Vol +', vk: 0xaf },
  { id: 'play-pause', label: 'Play/Pause', vk: 0xb3 },
];

export default function RemoteInputScreen() {
  const vm = usePCRemote();
  const insets = useSafeAreaInsets();
  const [sensitivity, setSensitivity] = useState<SensitivityLevel>('med');
  const [dragLock, setDragLock] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const textInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const sensitivityRef = useRef<SensitivityLevel>(sensitivity);
  const dragLockRef = useRef<boolean>(dragLock);
  const isDemoRef = useRef<boolean>(vm.isDemoMode);

  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);

  useEffect(() => {
    dragLockRef.current = dragLock;
  }, [dragLock]);

  useEffect(() => {
    isDemoRef.current = vm.isDemoMode;
  }, [vm.isDemoMode]);

  // Sub-pixel accumulators: whole units are sent, fractions carry to the next event
  const pendingDxRef = useRef(0);
  const pendingDyRef = useRef(0);
  const pendingScrollYRef = useRef(0);

  const gestureMetaRef = useRef({
    startTime: 0,
    maxTouches: 1,
    totalMoveDist: 0,
    lastX: 0,
    lastY: 0,
    lastTouchCount: 0,
  });

  const capture = useRef<KeyboardCapture | null>(null);
  const { clientRef, connState } = useRemoteInput((client) => {
    capture.current?.releaseAll();
    if (dragLockRef.current) {
      client.sendButton('left', 'up');
    }
  });

  // A real keyboard's keys go straight to the PC, not by way of the text box.
  usePhysicalKeyboard(clientRef, capture, vm.isDemoMode);

  const flushMotion = useCallback(() => {
    if (isDemoRef.current) {
      pendingDxRef.current = 0;
      pendingDyRef.current = 0;
      pendingScrollYRef.current = 0;
      return;
    }

    const client = clientRef.current;
    if (!client) return;

    const intDx = Math.trunc(pendingDxRef.current);
    const intDy = Math.trunc(pendingDyRef.current);
    if (intDx !== 0 || intDy !== 0) {
      pendingDxRef.current -= intDx;
      pendingDyRef.current -= intDy;
      client.sendMove(intDx, intDy);
    }

    const intScroll = Math.trunc(pendingScrollYRef.current);
    if (intScroll !== 0) {
      pendingScrollYRef.current -= intScroll;
      client.sendScroll(0, intScroll);
    }
  }, [clientRef]);

  const getTouchCentroid = (evt: GestureResponderEvent) => {
    const touches = evt.nativeEvent.touches;
    if (!touches || touches.length === 0) {
      return {
        x: evt.nativeEvent.locationX,
        y: evt.nativeEvent.locationY,
        count: 1,
      };
    }
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < touches.length; i++) {
      sumX += touches[i].pageX;
      sumY += touches[i].pageY;
    }
    return {
      x: sumX / touches.length,
      y: sumY / touches.length,
      count: touches.length,
    };
  };

  const handleTrackpadGrant = (evt: GestureResponderEvent) => {
    const c = getTouchCentroid(evt);
    gestureMetaRef.current = {
      startTime: Date.now(),
      maxTouches: c.count,
      totalMoveDist: 0,
      lastX: c.x,
      lastY: c.y,
      lastTouchCount: c.count,
    };
  };

  const handleTrackpadMove = (evt: GestureResponderEvent) => {
    const c = getTouchCentroid(evt);
    const meta = gestureMetaRef.current;
    if (c.count > meta.maxTouches) {
      meta.maxTouches = c.count;
    }
    if (c.count !== meta.lastTouchCount) {
      // Reset anchor when finger count changes to avoid jump
      meta.lastX = c.x;
      meta.lastY = c.y;
      meta.lastTouchCount = c.count;
      return;
    }

    const rawDx = c.x - meta.lastX;
    const rawDy = c.y - meta.lastY;
    meta.lastX = c.x;
    meta.lastY = c.y;
    meta.totalMoveDist += Math.hypot(rawDx, rawDy);

    if (c.count >= 2) {
      // 2-finger vertical scroll (natural scroll direction -> Windows WHEEL_DELTA)
      pendingScrollYRef.current += rawDy * 3.5;
    } else {
      const mult = SENSITIVITY_MULTIPLIERS[sensitivityRef.current];
      pendingDxRef.current += rawDx * mult;
      pendingDyRef.current += rawDy * mult;
    }
    // Send on every touch event: batching per frame delivers uneven steps
    flushMotion();
  };

  const handleTrackpadRelease = () => {
    const meta = gestureMetaRef.current;
    const elapsed = Date.now() - meta.startTime;
    if (elapsed < 280 && meta.totalMoveDist < 10) {
      triggerHaptic('light');
      if (!isDemoRef.current) {
        if (meta.maxTouches >= 2) {
          clientRef.current?.sendButton('right', 'click');
        } else if (dragLockRef.current) {
          clientRef.current?.sendButton('left', 'up');
          setDragLock(false);
        } else {
          clientRef.current?.sendButton('left', 'click');
        }
      } else if (meta.maxTouches === 1 && dragLockRef.current) {
        setDragLock(false);
      }
    }
  };

  const handleToggleDragLock = () => {
    const next = !dragLock;
    setDragLock(next);
    if (!vm.isDemoMode) {
      clientRef.current?.sendButton('left', next ? 'down' : 'up');
    }
  };

  const handleQuickKey = (def: QuickKeyDef) => {
    triggerHaptic('light');
    if (vm.isDemoMode) return;
    if (def.combo) {
      clientRef.current?.sendCombo(def.combo);
    } else if (def.vk) {
      clientRef.current?.sendKey(def.vk, 'press');
    }
  };

  const handleTextChange = (nextText: string) => {
    if (nextText.length > 0) {
      if (!vm.isDemoMode) {
        clientRef.current?.sendText(nextText);
      }
      setTextDraft('');
    } else {
      setTextDraft('');
    }
  };

  const handleKeyPress = (key: string) => {
    if (key === 'Backspace') {
      if (!vm.isDemoMode) {
        clientRef.current?.sendKey(0x08, 'press');
      }
    } else if (key === 'Enter') {
      if (!vm.isDemoMode) {
        clientRef.current?.sendKey(0x0d, 'press');
      }
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}
    >
      <View
        style={[
          styles.root,
          {
            paddingBottom: 14 + insets.bottom,
            paddingLeft: 14 + insets.left,
            paddingRight: 14 + insets.right,
          },
        ]}
      >
        <Stack.Screen options={{ title: 'Remote Input', gestureEnabled: false }} />

        <Row style={styles.between}>
          <ConnectionStatus state={connState} />
          <View style={styles.speed}>
            <Segmented
              label="Trackpad speed"
              options={SENSITIVITY_ORDER.map((id) => ({ id, label: SENSITIVITY_LABELS[id] }))}
              value={sensitivity}
              onChange={(id) => setSensitivity(id as SensitivityLevel)}
            />
          </View>
        </Row>

        <Surface radius={22} style={styles.flex}>
          <View
            style={styles.trackpad}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={handleTrackpadGrant}
            onResponderMove={handleTrackpadMove}
            onResponderRelease={handleTrackpadRelease}
          >
            {/* Touches on the hint would otherwise be measured from it. */}
            <View pointerEvents="none" style={styles.hint}>
              <Icon name="hand.draw" size={28} color={Colors.textMuted} />
              <T s="caption" color={Colors.textSecondary}>
                1-finger drag: Move  •  1-tap: Left Click
              </T>
              <T s="caption" color={Colors.textSecondary}>
                2-finger drag: Scroll  •  2-tap: Right Click
              </T>
            </View>
          </View>
        </Surface>

        <Row>
          <Tile
            title="Left Click"
            icon="cursorarrow.click"
            onPress={() => {
              if (!vm.isDemoMode) clientRef.current?.sendButton('left', 'click');
            }}
          />
          <Tile
            title="Drag Lock"
            icon={dragLock ? 'lock.fill' : 'lock.open'}
            color={dragLock ? Colors.orange : undefined}
            onPress={handleToggleDragLock}
          />
          <Tile
            title="Right Click"
            icon="cursorarrow.click.2"
            onPress={() => {
              if (!vm.isDemoMode) clientRef.current?.sendButton('right', 'click');
            }}
          />
        </Row>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.fixed}
          contentContainerStyle={styles.quickKeys}
        >
          {QUICK_KEYS.map((k) => (
            <Btn key={k.id} onPress={() => handleQuickKey(k)}>
              <T s="footnote">{k.label}</T>
            </Btn>
          ))}
        </ScrollView>

        <Row>
          <Field
            ref={textInputRef}
            value={textDraft}
            onChangeText={handleTextChange}
            onKeyPress={(e) => handleKeyPress(e.nativeEvent.key)}
            onSubmitEditing={() => handleKeyPress('Enter')}
            submitBehavior="submit"
            placeholder="Type on PC..."
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.flex}
          />
          <Btn label="Keyboard" onPress={() => router.push('/keyboard')}>
            <Icon name="keyboard" color="#0a84ff" />
          </Btn>
        </Row>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  root: { flex: 1, gap: 10, paddingTop: 14, width: '100%', maxWidth: 640, alignSelf: 'center' },
  between: { justifyContent: 'space-between' },
  speed: { width: 180 },
  flex: { flex: 1 },
  fixed: { flexGrow: 0 },
  trackpad: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hint: { alignItems: 'center', gap: 6 },
  quickKeys: { gap: 6 },
});
