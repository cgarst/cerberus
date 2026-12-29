// Pieces shared by the screens. Colors are CerberusExpo/src/theme.ts.

import { Button, Color, HStack, Image, Rectangle, Spacer, Text, useMemo, useRef, VirtualNode, VStack, ZStack } from "scripting"
import { Game } from "./api"
import { coverPath, hasCover } from "./store"

export const Colors: Record<
  "bg" | "text" | "textBright" | "secondary" | "muted" | "blue" | "green" | "orange" | "red", Color
> = {
  bg: "#171d25",
  text: "#dcdedf",
  textBright: "#ffffff",
  secondary: "#8b929a",
  muted: "#626972",
  blue: "#1a9fff",
  green: "#6ec038",
  orange: "#e59326",
  red: "#d94b4b",
}

/** A screen pushed by state instead of by a NavigationLink. */
export interface NavigationDestination {
  isPresented: boolean
  onChanged: (isPresented: boolean) => void
  content: VirtualNode
}

export type Feel = "light" | "medium" | "success" | "warning"

/** The app's haptics, as CerberusExpo/src/utils/haptics.ts. */
export function haptic(feel: Feel = "light") {
  if (feel === "success") HapticFeedback.notificationSuccess()
  else if (feel === "warning") HapticFeedback.notificationWarning()
  else if (feel === "medium") HapticFeedback.mediumImpact()
  else HapticFeedback.lightImpact()
}

/**
 * For a pushed screen's onAppear. A NavigationLink has no press to hook, so the
 * tap is felt as its screen arrives, once.
 */
export function useArrival() {
  const arrived = useRef(false)
  return () => {
    if (!arrived.current) haptic()
    arrived.current = true
  }
}

/** Behind a screen, reaching under the navigation bar and the home indicator. */
export const backdrop = () => <Rectangle fill={Colors.bg} ignoresSafeArea />

export function Card({ children }: { children?: VirtualNode | (VirtualNode | null | undefined | false)[] }) {
  return (
    <VStack
      alignment="leading"
      spacing={10}
      padding={14}
      frame={{ maxWidth: "infinity", alignment: "leading" }}
      background="regularMaterial"
      clipShape={{ type: "rect", cornerRadius: 18 }}
    >
      {children}
    </VStack>
  )
}

export function Header({ text }: { text: string }) {
  return <Text font="caption2" fontWeight="bold" foregroundStyle={Colors.secondary}>{text}</Text>
}

/**
 * The app's large call to action. Liquid Glass is only for `floating` controls,
 * which sit above the scrolling content.
 */
export function BigButton({ title, icon, color, disabled, floating, action }: {
  title: string
  icon: string
  color: Color
  disabled?: boolean
  floating?: boolean
  action: () => void
}) {
  return (
    <Button buttonStyle={floating ? "glassProminent" : "borderedProminent"} buttonBorderShape={{ roundedRectangleRadius: 14 }} tint={color}
      disabled={disabled} action={() => {
        haptic("medium")
        action()
      }}>
      <HStack spacing={8} frame={{ maxWidth: "infinity", minHeight: 34 }}>
        <Image systemName={icon} />
        <Text font="headline" lineLimit={1} minScaleFactor={0.6}>{title}</Text>
      </HStack>
    </Button>
  )
}

/** A square button with an icon over its name. */
export function Tile({ title, icon, color, feel, disabled, action }: {
  title: string
  icon: string
  color?: Color
  feel?: Feel
  disabled?: boolean
  action: () => void
}) {
  return (
    <Button buttonStyle="bordered" buttonBorderShape={{ roundedRectangleRadius: 14 }} disabled={disabled}
      action={() => {
        haptic(feel)
        action()
      }}>
      <VStack spacing={5} frame={{ maxWidth: "infinity", minHeight: 44 }}>
        <Image systemName={icon} foregroundStyle={color ?? Colors.blue} />
        <Text font="caption2" fontWeight="bold" lineLimit={1} minScaleFactor={0.6}
          foregroundStyle={Colors.textBright}>{title}</Text>
      </VStack>
    </Button>
  )
}

/** Cerberus sends icons as data: URLs. */
export function Icon({ data, fallback }: { data?: string | null; fallback: string }) {
  const image = useMemo(
    () => (data ? UIImage.fromBase64String(data.slice(data.indexOf(",") + 1)) : null),
    [data],
  )
  return image
    ? <Image image={image} resizable scaleToFit frame={{ width: 24, height: 24 }} />
    : <Image systemName={fallback} foregroundStyle={Colors.blue} frame={{ width: 24, height: 24 }} />
}

/** A game's cover from the copy on this iPhone, or its name until there is one. */
export function Cover({ pcId, game, width, disabled, playBadge, picked, action }: {
  pcId: string
  game: Game
  width: number
  disabled?: boolean
  /** For covers whose tap wakes the PC first. */
  playBadge?: boolean
  picked?: boolean
  action: () => void
}) {
  const path = coverPath(pcId, game)
  const height = Math.round(width * 1.5)
  return (
    <Button buttonStyle="plain" disabled={disabled} action={() => {
      haptic("medium")
      action()
    }}>
      <ZStack frame={{ width, height }} background="#272e39" clipShape={{ type: "rect", cornerRadius: 10 }}>
        <Text font="caption2" multilineTextAlignment="center" lineLimit={4} padding={6}
          foregroundStyle={Colors.text}>{game.name}</Text>
        {hasCover(path)
          ? <Image filePath={path} resizable scaleToFill frame={{ width, height }} />
          : null}
        {picked ? <Rectangle fill="rgba(26, 159, 255, 0.3)" frame={{ width, height }} /> : null}
        {playBadge || picked ? (
          <VStack frame={{ width, height }}>
            <Spacer />
            <HStack>
              <Spacer />
              <Image systemName={picked ? "checkmark" : "play.fill"} font={15} foregroundStyle={Colors.textBright}
                frame={{ width: 36, height: 36 }} background={picked ? Colors.blue : Colors.green}
                clipShape={{ type: "rect", cornerRadius: 18 }} padding={8} />
            </HStack>
          </VStack>
        ) : null}
      </ZStack>
    </Button>
  )
}
