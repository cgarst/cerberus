// Trackpad and keys, as CerberusExpo/app/remote.tsx and keyboard.tsx.

import {
  Button, GeometryReader, HStack, Image, Navigation, Picker, ScrollView, Spacer, Text, TextField,
  useEffect, useRef, useState, VStack, ZStack,
} from "scripting"
import { useInput } from "./input"
import { Colors, Tile, backdrop, haptic, useArrival } from "./ui"

const SPEEDS: Record<string, number> = { slow: 0.7, med: 1.25, fast: 2.0 }

/** Finger travel, in points, between the ticks felt on the trackpad. */
const MOVE_TICK = 22
const SCROLL_TICK = 14
/** A fast swipe would otherwise run the ticks together into a buzz. */
const TICK_GAP_MS = 45

const SHIFT = 0x10
const CONTROL = 0x11
const ALT = 0x12
const WIN = 0x5b
const BACKSPACE = 0x08
const ENTER = 0x0d

const QUICK_KEYS: [string, number[]][] = [
  ["Enter", [ENTER]], ["⌫", [BACKSPACE]], ["Esc", [0x1b]], ["Tab", [0x09]], ["Shift+Tab", [SHIFT, 0x09]],
  ["Win+G", [WIN, 0x47]], ["Win", [WIN]], ["Win+Tab", [WIN, 0x09]], ["Alt+F4", [ALT, 0x73]],
  ["Alt+Enter", [ALT, ENTER]], ["←", [0x25]], ["↑", [0x26]], ["↓", [0x28]], ["→", [0x27]],
  ["Vol −", [0xae]], ["Mute", [0xad]], ["Vol +", [0xaf]], ["Play/Pause", [0xb3]],
]

const STATE = {
  connecting: { label: "Connecting", color: Colors.orange },
  connected: { label: "Connected", color: Colors.green },
  disconnected: { label: "Disconnected", color: Colors.red },
}

export function RemoteScreen() {
  const arrive = useArrival()
  const [speed, setSpeed] = useState("med")
  const [dragLock, setDragLock] = useState(false)
  const [draft, setDraft] = useState("")
  const sent = useRef("")
  const locked = useRef(false)
  const input = useInput((i) => {
    if (locked.current) i.send({ t: "btn", b: "left", a: "up" })
  })

  const fingers = useRef(new Map<string, { x: number; y: number }>())
  const gesture = useRef({ start: 0, most: 0, distance: 0 })
  const texture = useRef({ travel: 0, last: 0 })
  // Whole units are sent; fractions carry to the next event.
  const rest = useRef({ x: 0, y: 0, scroll: 0 })

  const click = (button: string) => input.send({ t: "btn", b: button, a: "click" })
  function lock(next: boolean) {
    locked.current = next
    setDragLock(next)
    input.send({ t: "btn", b: "left", a: next ? "down" : "up" })
  }

  function touch(event: any) {
    const { touchId, phase, location, timestamp } = event
    const down = fingers.current
    if (phase === "began") {
      if (!down.size) {
        gesture.current = { start: timestamp, most: 0, distance: 0 }
        texture.current.travel = 0
      }
      down.set(touchId, location)
      gesture.current.most = Math.max(gesture.current.most, down.size)
      return
    }
    const last = down.get(touchId)
    if (!last) return
    if (phase === "moved") {
      down.set(touchId, location)
      const dx = location.x - last.x
      const dy = location.y - last.y
      gesture.current.distance += Math.hypot(dx, dy) / down.size
      // Ticks as the finger travels, closer together for scrolling, like a wheel.
      const felt = texture.current
      felt.travel += down.size >= 2 ? Math.abs(dy) / down.size : Math.hypot(dx, dy)
      if (felt.travel >= (down.size >= 2 ? SCROLL_TICK : MOVE_TICK) && timestamp - felt.last >= TICK_GAP_MS) {
        HapticFeedback.selection()
        felt.travel = 0
        felt.last = timestamp
      }
      const pending = rest.current
      if (down.size >= 2) {
        // Each finger reports its own movement, so the pair is averaged.
        pending.scroll += (dy * 3.5) / down.size
        const scroll = Math.trunc(pending.scroll)
        if (scroll) input.send({ t: "scroll", dx: 0, dy: scroll })
        pending.scroll -= scroll
      } else {
        pending.x += dx * SPEEDS[speed]
        pending.y += dy * SPEEDS[speed]
        const x = Math.trunc(pending.x)
        const y = Math.trunc(pending.y)
        if (x || y) input.send({ t: "move", dx: x, dy: y })
        pending.x -= x
        pending.y -= y
      }
      return
    }
    down.delete(touchId)
    if (down.size || phase !== "ended") return
    const { start, most, distance } = gesture.current
    if (timestamp - start >= 280 || distance >= 10) return
    haptic()
    if (most >= 2) click("right")
    else if (locked.current) lock(false)
    else click("left")
  }

  // The field keeps what was typed, so that deleting from it can be passed on.
  function type(text: string) {
    let same = 0
    while (same < text.length && same < sent.current.length && text[same] === sent.current[same]) same++
    for (let i = same; i < sent.current.length; i++) input.key([BACKSPACE])
    if (text.length > same) input.send({ t: "text", s: text.slice(same) })
    sent.current = text
    setDraft(text)
  }

  const keyboard = () => Navigation.present({ element: <KeyboardScreen />, modalPresentationStyle: "fullScreen" })

  return (
    <VStack onAppear={arrive} spacing={10} padding={14} navigationTitle="Remote Input" navigationBarTitleDisplayMode="inline"
      background={backdrop()}>
      <HStack>
        <Text font="caption" foregroundStyle={STATE[input.state].color}>● {STATE[input.state].label}</Text>
        <Spacer />
        <Picker title="Trackpad speed" pickerStyle="segmented" value={speed} onChanged={(next: string) => {
          if (next !== speed) haptic()
          setSpeed(next)
        }}
          frame={{ width: 180 }}>
          <Text tag="slow">Slow</Text>
          <Text tag="med">Med</Text>
          <Text tag="fast">Fast</Text>
        </Picker>
      </HStack>

      <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }} background="regularMaterial"
        clipShape={{ type: "rect", cornerRadius: 22 }} contentShape="rect" onTouchGesture={{ onEvent: touch }}>
        <VStack spacing={6}>
          <Image systemName="hand.draw" font="title" foregroundStyle={Colors.muted} />
          <Text font="caption" foregroundStyle={Colors.secondary}>1-finger drag: Move  •  1-tap: Left Click</Text>
          <Text font="caption" foregroundStyle={Colors.secondary}>2-finger drag: Scroll  •  2-tap: Right Click</Text>
        </VStack>
      </ZStack>

      <HStack spacing={8}>
        <Tile title="Left Click" icon="cursorarrow.click" action={() => click("left")} />
        <Tile title="Drag Lock" icon={dragLock ? "lock.fill" : "lock.open"} color={dragLock ? Colors.orange : undefined}
          action={() => lock(!dragLock)} />
        <Tile title="Right Click" icon="cursorarrow.click.2" action={() => click("right")} />
      </HStack>

      <ScrollView axes="horizontal" scrollIndicator="hidden">
        <HStack spacing={6}>
          {QUICK_KEYS.map(([name, vks]) => (
            <Button key={name} buttonStyle="bordered" action={() => {
              haptic()
              input.key(vks)
            }}>
              <Text font="footnote" foregroundStyle={Colors.textBright}>{name}</Text>
            </Button>
          ))}
        </HStack>
      </ScrollView>

      <HStack>
        <TextField title="Type" prompt="Type on PC..." value={draft} onChanged={type} textFieldStyle="roundedBorder"
          autocorrectionDisabled textInputAutocapitalization="never" onSubmit={() => {
            input.key([ENTER])
            sent.current = ""
            setDraft("")
          }} />
        <Button title="Keyboard" systemImage="keyboard" labelStyle="iconOnly" buttonStyle="bordered" action={keyboard} />
      </HStack>
    </VStack>
  )
}

// ------------------------------------------------------------- full keyboard

interface Key {
  label: string
  vk: number
  shifted?: string
  /** Width in key units. Every row adds up to 16. */
  width?: number
  modifier?: boolean
  repeat?: boolean
}

const letters = (chars: string): Key[] => [...chars].map((c) => ({ label: c, vk: c.charCodeAt(0) }))
const fKeys: Key[] = Array.from({ length: 12 }, (_, i) => ({ label: `F${i + 1}`, vk: 0x70 + i }))
const digits: Key[] = [..."1234567890"].map((d, i) => ({ label: d, shifted: "!@#$%^&*()"[i], vk: d.charCodeAt(0) }))

// US layout virtual-key codes, arranged as a 70% keyboard.
const ROWS: Key[][] = [
  [{ label: "Esc", vk: 0x1b }, ...fKeys, { label: "PrtSc", vk: 0x2c }, { label: "Ins", vk: 0x2d },
    { label: "Del", vk: 0x2e, repeat: true }],
  [{ label: "`", shifted: "~", vk: 0xc0 }, ...digits, { label: "-", shifted: "_", vk: 0xbd },
    { label: "=", shifted: "+", vk: 0xbb }, { label: "⌫", vk: BACKSPACE, width: 2, repeat: true },
    { label: "Home", vk: 0x24 }],
  [{ label: "Tab", vk: 0x09, width: 1.5 }, ...letters("QWERTYUIOP"), { label: "[", shifted: "{", vk: 0xdb },
    { label: "]", shifted: "}", vk: 0xdd }, { label: "\\", shifted: "|", vk: 0xdc, width: 1.5 },
    { label: "PgUp", vk: 0x21, repeat: true }],
  [{ label: "Caps", vk: 0x14, width: 1.75 }, ...letters("ASDFGHJKL"), { label: ";", shifted: ":", vk: 0xba },
    { label: "'", shifted: '"', vk: 0xde }, { label: "Enter", vk: ENTER, width: 2.25 },
    { label: "PgDn", vk: 0x22, repeat: true }],
  [{ label: "Shift", vk: SHIFT, width: 2.25, modifier: true }, ...letters("ZXCVBNM"),
    { label: ",", shifted: "<", vk: 0xbc }, { label: ".", shifted: ">", vk: 0xbe },
    { label: "/", shifted: "?", vk: 0xbf }, { label: "Shift", vk: SHIFT, width: 1.75, modifier: true },
    { label: "↑", vk: 0x26, repeat: true }, { label: "End", vk: 0x23 }],
  [{ label: "Ctrl", vk: CONTROL, width: 1.25, modifier: true }, { label: "Win", vk: WIN, width: 1.25, modifier: true },
    { label: "Alt", vk: ALT, width: 1.25, modifier: true }, { label: "Space", vk: 0x20, width: 6.25, repeat: true },
    { label: "Alt", vk: ALT, modifier: true }, { label: "Menu", vk: 0x5d },
    { label: "Ctrl", vk: CONTROL, modifier: true }, { label: "←", vk: 0x25, repeat: true },
    { label: "↓", vk: 0x28, repeat: true }, { label: "→", vk: 0x27, repeat: true }],
]

export function KeyboardScreen() {
  const dismiss = Navigation.useDismiss()
  const input = useInput()
  // Modifiers stay armed until the next key, so one finger can type a shortcut.
  const [armed, setArmed] = useState<number[]>([])
  const held = useRef<number[]>([])
  const repeating = useRef(new Map<string, any>())

  const arm = (next: number[]) => {
    held.current = next
    setArmed(next)
  }
  const stop = (id: string) => {
    clearTimeout(repeating.current.get(id))
    repeating.current.delete(id)
  }

  useEffect(() => {
    // The phone stays in portrait and the keyboard is drawn on its side.
    Device.supportedInterfaceOrientations = ["portrait"]
    return () => {
      Device.supportedInterfaceOrientations = Device.userConfiguredInterfaceOrientations
      for (const id of [...repeating.current.keys()]) stop(id)
    }
  }, [])

  function touch(key: Key, event: any) {
    const { touchId, phase } = event
    if (key.repeat) {
      // Repeating keys act on touch down; the rest act on release.
      if (phase === "began") {
        haptic()
        const vks = [...held.current, key.vk]
        arm([])
        input.key(vks)
        const again = (delay: number) => repeating.current.set(touchId, setTimeout(() => {
          input.key(vks)
          again(60)
        }, delay))
        again(400)
      } else if (phase !== "moved") stop(touchId)
      return
    }
    if (phase !== "ended") return
    haptic()
    const current = held.current
    if (key.modifier) {
      const on = current.includes(key.vk)
      // A second tap on Win opens Start; on the others it just releases.
      if (on && key.vk === WIN) input.key([...current])
      arm(on ? (key.vk === WIN ? [] : current.filter((vk) => vk !== key.vk)) : [...current, key.vk])
      return
    }
    input.key([...current, key.vk])
    arm([])
  }

  const board = (width: number, height: number) => (
    <VStack spacing={4} padding={6} frame={{ width, height }} rotationEffect={90}>
      <HStack>
        <Text font="caption" foregroundStyle={STATE[input.state].color}>● {STATE[input.state].label}</Text>
        <Spacer />
        <Button title="Close keyboard" systemImage="xmark" labelStyle="iconOnly" buttonStyle="bordered"
          action={() => dismiss()} />
      </HStack>
      <GeometryReader>
        {(proxy) => {
          const unit = proxy.size.width / 16
          const height = Math.max(30, (proxy.size.height - 5 * 4) / 6)
          return (
            <VStack spacing={4}>
              {ROWS.map((row, r) => (
                <HStack spacing={0}>
                  {row.map((key, i) => (
                    <VStack key={`${r}-${i}`} frame={{ width: unit * (key.width ?? 1), height }} contentShape="rect"
                      onTouchGesture={{ onEvent: (e: any) => touch(key, e) }}>
                      <VStack frame={{ width: unit * (key.width ?? 1) - 3, height }}
                        background={key.modifier && armed.includes(key.vk) ? Colors.blue : "#272e39"}
                        clipShape={{ type: "rect", cornerRadius: 7 }}>
                        {key.shifted ? <Text font="caption2" foregroundStyle={Colors.secondary}>{key.shifted}</Text> : null}
                        <Text font="footnote" lineLimit={1} minScaleFactor={0.5}
                          foregroundStyle={Colors.textBright}>{key.label}</Text>
                      </VStack>
                    </VStack>
                  ))}
                </HStack>
              ))}
            </VStack>
          )
        }}
      </GeometryReader>
    </VStack>
  )

  return (
    <GeometryReader background={backdrop()} persistentSystemOverlays="hidden" statusBarHidden>
      {(screen) => (
        <ZStack frame={{ width: screen.size.width, height: screen.size.height }}>
          {board(screen.size.height, screen.size.width)}
        </ZStack>
      )}
    </GeometryReader>
  )
}
