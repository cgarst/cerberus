// The home screen, as CerberusExpo/app/index.tsx on a phone.

import {
  Button, Canvas, Circle, Color, HStack, Image, Menu, Navigation, NavigationLink, NavigationStack, Picker,
  Rectangle, ScrollView, Spacer, Text, VStack, ZStack, useEffect, useState,
} from "scripting"
import { signIn } from "./actions"
import { fetchImage, Metrics } from "./api"
import { ManagePcs } from "./manage"
import { activePc, useModel } from "./model"
import { GamesScreen, ShortcutsScreen, WindowsScreen } from "./screens"
import { RemoteScreen } from "./remote"
import {
  action, cancelWake, clearError, dismissServerUpdate, launchGame, profiles, refresh, refreshAll,
  session, startSession, startWake, pickWakeProfile, wakeProfile, switchMode, switchWakeTarget, updateServer,
} from "./session"
import { SettingsScreen } from "./settings"
import { label, Pc } from "./store"
import { TvScreen } from "./tv"
import { BigButton, Card, Colors, Cover, Feel, Header, NavigationDestination, Tile, backdrop, haptic } from "./ui"

const OSD_MODES = [
  { id: "off", label: "Off" },
  { id: "afterburner", label: "Afterburner" },
  { id: "radeon", label: "Radeon" },
]

const same = (a?: string | null, b?: string | null) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase()

// Scripting does not redraw a component whose props are unchanged, so each one
// that reads the session or the settings calls useModel() itself.

// ----------------------------------------------------------------------- hero

function Hero({ pc }: { pc: Pc }) {
  useModel()
  const { health, online, waking } = session
  const metrics = health?.metrics
  const frozen = health?.frozenGame
  const art = metrics?.frameAppHeroUrl || frozen?.heroUrl || null
  const game = metrics?.frameAppName || frozen?.name || null
  const signedOut = Boolean(health?.signedOut)
  const [image, setImage] = useState<any>(null)

  useEffect(() => {
    setImage(null)
    if (!art) return
    let current = true
    fetchImage(pc, art).then((data) => {
      if (current) setImage(UIImage.fromData(data))
    }, () => {})
    return () => {
      current = false
    }
  }, [art, pc.id])

  const active = health?.activeProfileId
  const nonDefault = Boolean(active && !same(active, health?.defaultProfileId))
  const asleep = session.checked && !online && !waking
  // With one profile there is nothing to tell apart.
  const list = profiles()
  const where = !online || !health ? null
    : health.streamingActive ? "Streaming"
    : list.length > 1 ? list.find((p) => same(p.id, active))?.name : null
  const colors = waking ? ["#281f15", "#1d222c"]
    : asleep ? ["#3a4266", "#232940"]
    : !online ? ["#161b22", "#19202a"]
    : health?.streamingActive ? ["#221b33", "#1c2433"]
    : nonDefault ? ["#11283f", "#192638"]
    : ["#14281b", "#192533"]
  const title = !session.checked ? "Checking…"
    : !online ? "Offline"
    : signedOut ? "Signed Out"
    : game ?? (session.authRequired || session.passwordNotSet ? "Sign-in required" : "Ready")
  const canFreeze = Boolean(game && health?.gameFreezeSupported && !signedOut)

  return (
    <ZStack alignment="bottomLeading" frame={{ maxWidth: "infinity", height: 150 }}
      clipShape={{ type: "rect", cornerRadius: 18 }}>
      {/* The art is an overlay: scaled to fill, it is wider than the card and, as
          a sibling, would stretch the whole screen with it. */}
      <Rectangle fill={{
        gradient: [{ color: colors[0] as any, location: 0 }, { color: colors[1] as any, location: 1 }],
        startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 },
      }} overlay={image ? <Image image={image} resizable scaleToFill opacity={0.55} /> : undefined} />
      {asleep ? (
        <HStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }} padding={{ trailing: 22 }}>
          <Spacer />
          <Image systemName="moon.zzz.fill" font={76} foregroundStyle="rgba(150, 165, 230, 0.28)" />
        </HStack>
      ) : null}
      <VStack alignment="leading" spacing={4} padding={14}>
        <HStack spacing={6}>
          <Text font="caption" fontWeight="bold" foregroundStyle={Colors.secondary}>
            {(where ? `${label(pc)} · ${where}` : label(pc)).toUpperCase()}
          </Text>
          {frozen ? <Text font="caption2" fontWeight="bold" foregroundStyle={Colors.blue}>FROZEN</Text> : null}
        </HStack>
        <HStack>
          <Text font="title2" fontWeight="bold" lineLimit={1} minScaleFactor={0.6}
            foregroundStyle={Colors.textBright}>{title}</Text>
          <Spacer />
          {canFreeze ? (
            <Button buttonStyle="bordered" disabled={session.busy}
              action={() => {
                haptic("medium")
                action(frozen ? "/api/game/resume" : "/api/game/freeze")
              }}>
              <Text font="caption" fontWeight="bold">{frozen ? "RESUME" : "FREEZE"}</Text>
            </Button>
          ) : null}
        </HStack>
      </VStack>
    </ZStack>
  )
}

// -------------------------------------------------------------------- banners

function Banners() {
  useModel()
  const update = session.serverUpdate
  return (
    <VStack spacing={12}>
      {session.error ? (
        <Card>
          <HStack>
            <Image systemName="exclamationmark.triangle.fill" foregroundStyle={Colors.red} />
            <Text font="footnote" foregroundStyle={Colors.text}>{session.error}</Text>
            <Spacer />
            <Button buttonStyle="plain" action={clearError}>
              <Image systemName="xmark" foregroundStyle={Colors.secondary} />
            </Button>
          </HStack>
        </Card>
      ) : null}
      {update ? (
        <Card>
          <HStack>
            <Image systemName={update.phase === "done" ? "checkmark.circle.fill" : "arrow.up.circle.fill"}
              foregroundStyle={update.phase === "done" ? Colors.green : Colors.orange} />
            <Text font="footnote" foregroundStyle={Colors.text}>{update.message}</Text>
            <Spacer />
            {update.phase === "offer" ? <Button title="Update" tint={Colors.blue} action={() => {
              haptic("medium")
              updateServer()
            }} /> : null}
            {update.phase !== "working" ? (
              <Button buttonStyle="plain" action={dismissServerUpdate}>
                <Image systemName="xmark" foregroundStyle={Colors.secondary} />
              </Button>
            ) : null}
          </HStack>
        </Card>
      ) : null}
    </VStack>
  )
}

// -------------------------------------------------------------- waking / off

function Waking() {
  useModel()
  const list = profiles()
  const target = list.find((p) => same(p.id, session.wakeTarget))
  const other = list.find((p) => !same(p.id, session.wakeTarget))
  return (
    <Card>
      <Text font="headline" foregroundStyle={Colors.orange}>
        {target ? `WAKING FOR ${target.name.toUpperCase()}…` : "WAKING PC…"}
      </Text>
      <Text font="footnote" foregroundStyle={Colors.secondary}>
        {session.wakeGame
          ? `${session.wakeGame} starts when the PC is ready`
          : "Magic packet sent · waiting for CerberusService"}
      </Text>
      {other ? (
        <Button buttonStyle="bordered" action={() => {
          haptic()
          switchWakeTarget(other.id)
        }}>
          <Text font="subheadline" fontWeight="bold" frame={{ maxWidth: "infinity", minHeight: 40 }}>
            SWITCH TARGET TO {other.name.toUpperCase()}
          </Text>
        </Button>
      ) : null}
      <Button buttonStyle="bordered" tint={Colors.red} action={() => {
        haptic("warning")
        cancelWake()
      }}>
        <Text font="subheadline" fontWeight="bold" frame={{ maxWidth: "infinity", minHeight: 40 }}>Cancel Wake</Text>
      </Button>
    </Card>
  )
}

function GameShelf({ pc }: { pc: Pc }) {
  useModel()
  if (!session.games.length) return null
  // Big art to fill an offline home screen, leaving the next cover peeking in.
  const width = Math.round(Math.min(Device.screen.width * 0.52, Device.screen.height * 0.24))
  return (
    <Card>
      <HStack>
        <Header text="WAKE & PLAY" />
        <Spacer />
        <NavigationLink destination={<GamesScreen />}>
          <Text font="caption" foregroundStyle={Colors.blue}>See all</Text>
        </NavigationLink>
      </HStack>
      <ScrollView axes="horizontal" scrollIndicator="hidden">
        <HStack spacing={8}>
          {session.games.slice(0, 12).map((game) => (
            <Cover key={game.id} pcId={pc.id} game={game} width={width} disabled={session.busy} playBadge
              action={() => launchGame(game)} />
          ))}
        </HStack>
      </ScrollView>
    </Card>
  )
}

// ----------------------------------------------------------------- room mode

/** A switch the PC is still waiting on. */
function PendingSwitch() {
  useModel()
  const health = session.health
  const pending = health?.pendingProfileId
  if (!pending) return null
  const name = profiles().find((p) => same(p.id, pending))?.name ?? pending
  return (
    <Card>
      <HStack>
        <Text font="footnote" foregroundStyle={Colors.orange}>
          Waiting for {name} {health?.pendingSwitchReason === "waiting-for-display-ready" ? "TV/HDR" : "display"} to come online...
        </Text>
        <Spacer />
        <Button title="Cancel" tint={Colors.blue} disabled={session.busy}
          action={() => {
            haptic()
            action("/api/mode/cancel-pending")
          }} />
      </HStack>
    </Card>
  )
}

// ----------------------------------------------------------------- action bar

interface Primary {
  title: string
  icon: string
  color: Color
  run: () => void
  /** The other targets, as quieter buttons under it. */
  others: { title: string; feel?: Feel; run: () => void }[]
}

/** Wake, switch or close the stream: whatever the app's main button would be now. */
function primaryAction(): Primary | null {
  if (session.waking || !session.checked) return null
  const list = profiles()
  const fallback = list.find((p) => p.isDefault)
  const rooms = list.filter((p) => !p.isDefault)

  if (!session.online) {
    return {
      title: "WAKE PC", icon: "power", color: Colors.green, others: [],
      run: () => startWake(wakeProfile()?.id ?? null),
    }
  }

  const health = session.health
  const active = list.find((p) => same(p.id, health?.activeProfileId))
  // With nobody signed in the PC refuses every switch.
  if (!health || health.signedOut || !fallback || !active) return null
  const to = (p: { id: string; name: string }) => ({ title: p.name.toUpperCase(), run: () => switchMode(p.id) })

  if (health.streamingActive) {
    return {
      title: "CLOSE STREAM", icon: "xmark", color: Colors.blue, others: [],
      run: () => action("/api/streaming/stop",
        { targetMode: fallback.available === false ? "" : fallback.id }, true, 25000),
    }
  }
  if (!same(active.id, fallback.id)) {
    return {
      title: `SWITCH TO ${fallback.name.toUpperCase()}`, icon: "house", color: Colors.blue,
      run: () => switchMode(fallback.id),
      others: rooms.filter((p) => !same(p.id, active.id)).map(to),
    }
  }
  const room = rooms.find((p) => p.available !== false) ?? rooms[0]
  if (!room) return null
  return {
    title: `SWITCH TO ${room.name.toUpperCase()}`, icon: "play.fill", color: Colors.green,
    run: () => switchMode(room.id),
    others: rooms.filter((p) => p.id !== room.id).map((p) => ({ ...to(p), feel: "medium" as const })),
  }
}

function ActionBar({ primary }: { primary: Primary }) {
  useModel()
  const list = profiles()
  const picked = wakeProfile()
  return (
    <VStack spacing={8} padding={{ horizontal: 14, vertical: 8 }}>
      {!session.online && list.length > 1 && picked ? (
        <Picker title="Wake into" pickerStyle={list.length > 3 ? "menu" : "segmented"} value={picked.id}
          background="regularMaterial" clipShape={{ type: "rect", cornerRadius: 9 }}
          onChanged={(id: string) => {
            haptic()
            pickWakeProfile(id)
          }}>
          {list.map((p) => <Text key={p.id} tag={p.id}>{p.name}</Text>)}
        </Picker>
      ) : null}
      {primary.others.length ? (
        <HStack spacing={8}>
          {primary.others.map((other) => (
            <Button key={other.title} buttonStyle="glass" disabled={session.busy} action={() => {
              haptic(other.feel)
              other.run()
            }}>
              <Text font="caption" fontWeight="bold" lineLimit={1} minScaleFactor={0.6}
                frame={{ maxWidth: "infinity", minHeight: 28 }}>{other.title}</Text>
            </Button>
          ))}
        </HStack>
      ) : null}
      <BigButton floating title={primary.title} icon={primary.icon} color={primary.color}
        disabled={session.busy} action={primary.run} />
    </VStack>
  )
}

// ------------------------------------------------------------------ telemetry

function Ring({ title, name, percent, detail }: {
  title: string
  name?: string | null
  percent?: number | null
  detail: string
}) {
  const value = Math.max(0, Math.min(100, percent ?? 0))
  const tone = value >= 90 ? Colors.red : value >= 70 ? Colors.orange : Colors.blue
  return (
    <VStack spacing={4} frame={{ maxWidth: "infinity" }}>
      {/* Drawn here: the system gauge sets its own, much larger, text. */}
      <ZStack frame={{ width: 58, height: 58 }}>
        <Circle stroke={{ shapeStyle: "rgba(255, 255, 255, 0.12)", strokeStyle: { lineWidth: 6 } }} />
        <Circle trim={{ from: 0, to: value / 100 }} rotationEffect={-90}
          stroke={{ shapeStyle: tone, strokeStyle: { lineWidth: 6, lineCap: "round" } }} />
        <Text font="footnote" fontWeight="bold" foregroundStyle={Colors.textBright}>
          {percent == null ? "–" : `${Math.round(percent)}%`}
        </Text>
      </ZStack>
      <Text font="caption" fontWeight="bold" foregroundStyle={Colors.textBright}>{title}</Text>
      <Text font="caption2" lineLimit={1} foregroundStyle={Colors.secondary}>{name ?? ""}</Text>
      <Text font="caption2" lineLimit={1} minScaleFactor={0.7} foregroundStyle={Colors.secondary}>{detail}</Text>
    </VStack>
  )
}

/** CerberusExpo/src/components/SparklineChart.tsx. A missing sample breaks the line. */
function Spark({ values, ceiling, color, reference, scale }: {
  values: (number | null)[]
  ceiling: number
  color: Color
  /** Drawn dashed across the chart. */
  reference?: number
  scale?: string | null
}) {
  return (
    <Canvas opaque={false} frame={{ maxWidth: "infinity", height: 62 }}
      background="#13171d" clipShape={{ type: "rect", cornerRadius: 4 }}
      draw={(ctx, { width, height }) => {
        const y = (v: number) => 5 + (height - 10) * (1 - Math.max(0, Math.min(ceiling, v)) / ceiling)
        const x = (i: number) => (values.length === 1 ? width : (i / (values.length - 1)) * width)

        if (reference != null && reference < ceiling) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.2)"
          ctx.lineWidth = 1
          ctx.setLineDash([3, 3])
          ctx.beginPath()
          ctx.moveTo(0, y(reference))
          ctx.lineTo(width, y(reference))
          ctx.stroke()
          ctx.setLineDash([])
        }

        // Each unbroken run of samples is its own line and area.
        const runs: { x: number; y: number }[][] = [[]]
        values.forEach((v, i) => {
          if (v == null || !Number.isFinite(v)) runs.push([])
          else runs[runs.length - 1].push({ x: x(i), y: y(v) })
        })

        ctx.lineWidth = 1.8
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        ctx.strokeStyle = color as string
        ctx.fillStyle = color as string
        for (const run of runs) {
          if (!run.length) continue
          const line = () => {
            ctx.beginPath()
            ctx.moveTo(run[0].x, run[0].y)
            for (const point of run.slice(1)) ctx.lineTo(point.x, point.y)
          }
          if (run.length > 1) {
            line()
            ctx.lineTo(run[run.length - 1].x, height)
            ctx.lineTo(run[0].x, height)
            ctx.closePath()
            ctx.globalAlpha = 0.2
            ctx.fill()
            ctx.globalAlpha = 1
          }
          line()
          ctx.stroke()
        }

        if (scale) {
          ctx.font = 10
          ctx.fillStyle = Colors.secondary as string
          ctx.textAlign = "right"
          ctx.textBaseline = "top"
          ctx.fillText(scale, width - 6, 3)
        }
      }} />
  )
}

function Telemetry({ metrics }: { metrics: Metrics }) {
  const whole = (v?: number | null) => (v == null ? null : `${Math.round(v)}°C`)
  const memory = (used?: number | null, total?: number | null) =>
    used == null || total == null ? null : `${used.toFixed(1)}/${Math.round(total)}G`
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ")

  const fps = (metrics.fpsHistory ?? []).filter((v): v is number => v != null)
  const times = (metrics.frametimeHistoryMs ?? []).filter((v): v is number => v != null)
  const average = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0)
  const maxFps = Math.max(0, ...fps)
  const peak = Math.max(0, ...times)
  const frametime = metrics.frametimeMs
  const frameColor = peak > 33.3 ? Colors.red : peak > 16.7 ? Colors.orange : Colors.green
  const fpsCeiling = Math.max(60, Math.ceil((maxFps * 1.1) / 30) * 30)
  const timeCeiling = Math.max(20, Math.ceil((peak * 1.15) / 5) * 5)

  return (
    <VStack alignment="leading" spacing={8}>
      <Header text="SYSTEM STATS" />
      <Card>
        <HStack alignment="top">
          <Ring title="CPU" name={metrics.cpuName} percent={metrics.cpuPercent} detail={join(whole(metrics.cpuTempC))} />
          <Ring title="GPU" name={metrics.gpuName} percent={metrics.gpuPercent}
            detail={join(whole(metrics.gpuTempC), memory(metrics.gpuVramUsedGb, metrics.gpuVramTotalGb))} />
          <Ring title="RAM" name={metrics.ramName} percent={metrics.ramPercent}
            detail={join(memory(metrics.ramUsedGb, metrics.ramTotalGb))} />
        </HStack>
      </Card>
      {metrics.fps != null || frametime != null ? (
        <VStack alignment="leading" spacing={8}>
          <Header text="GAME STATS" />
          <Card>
            <HStack>
              <Text font="caption" fontWeight="bold" foregroundStyle={Colors.secondary}>FRAMERATE</Text>
              <Spacer />
              <Text font="headline" foregroundStyle={Colors.textBright}>
                {metrics.fps == null ? "–" : `${Math.round(metrics.fps)} fps`}
              </Text>
            </HStack>
            <Text font="caption2" foregroundStyle={Colors.secondary}>
              {fps.length ? `${Math.round(Math.min(...fps))} min · ${Math.round(average(fps))} avg` : ""}
            </Text>
            <Spark values={metrics.fpsHistory ?? []} color={Colors.blue}
              ceiling={fpsCeiling} scale={fps.length ? `${fpsCeiling}` : null} />
            <HStack>
              <Text font="caption" fontWeight="bold" foregroundStyle={Colors.secondary}>FRAMETIME</Text>
              <Spacer />
              <Text font="headline" foregroundStyle={Colors.textBright}>
                {frametime == null ? "–" : `${frametime.toFixed(1)} ms`}
              </Text>
            </HStack>
            <Text font="caption2" foregroundStyle={Colors.secondary}>
              {times.length ? `${average(times).toFixed(1)} avg · ${peak.toFixed(1)} peak ms` : ""}
            </Text>
            <Spark values={metrics.frametimeHistoryMs ?? []} color={frameColor} reference={16.7}
              ceiling={timeCeiling} scale={times.length ? `${timeCeiling} ms` : null} />
          </Card>
        </VStack>
      ) : null}
    </VStack>
  )
}

// ---------------------------------------------------------------- the rest

function Tabs({ title, modes, value, onChanged }: {
  title: string
  modes: { id: string; label: string }[]
  value: string
  onChanged: (id: string) => void
}) {
  return (
    <VStack alignment="leading" spacing={8}>
      <Header text={title} />
      <Picker title={title} pickerStyle="segmented" value={value} onChanged={(id: string) => {
        haptic()
        if (id !== value) onChanged(id)
      }}>
        {modes.map((mode) => <Text tag={mode.id}>{mode.label}</Text>)}
      </Picker>
    </VStack>
  )
}

function Power() {
  useModel()
  const confirm = async (title: string, message: string, confirmLabel: string, path: string) => {
    if (await Dialog.confirm({ title, message, confirmLabel })) action(path)
  }
  return (
    <VStack alignment="leading" spacing={8}>
      <Header text="POWER" />
      <HStack spacing={8}>
        {/* A service too old to report Windows Update support can't restart. */}
        {session.health?.windowsUpdateSupported != null ? (
          <Tile title="RESTART" icon="arrow.clockwise" feel="warning" color={Colors.orange} disabled={session.busy}
            action={() => confirm("Restart PC?",
              "Unsaved work may stop the restart. Cerberus comes back only after you are signed in.",
              "Restart", "/api/restart")} />
        ) : null}
        <Tile title="SHUT DOWN" icon="power" feel="warning" color={Colors.red} disabled={session.busy}
          action={() => confirm("Shut down PC?",
            "If another profile is active, CerberusService will revert to the default profile before shutting down.",
            "Shut Down", "/api/shutdown")} />
      </HStack>
    </VStack>
  )
}

function Online() {
  const { settings } = useModel()
  const health = session.health
  if (!health) return null
  const signedOut = Boolean(health.signedOut)
  const metrics = health.metrics
  const available = metrics?.availableOsdModes
  const osd = available?.length
    ? OSD_MODES.filter((m) => available.includes(m.id))
    : metrics?.osdEnabled != null ? OSD_MODES.slice(0, 2) : []

  return (
    <VStack alignment="leading" spacing={14}>
      <PendingSwitch />
      {metrics ? <Telemetry metrics={metrics} /> : null}
      {!signedOut ? (
        <VStack alignment="leading" spacing={8}>
          <Header text="DESKTOP" />
          <HStack spacing={8}>
            {session.games.length ? (
              <NavigationLink buttonStyle="bordered" destination={<GamesScreen />}>
                <DeskTile title={`Games (${session.games.length})`} icon="gamecontroller.fill" />
              </NavigationLink>
            ) : null}
            <NavigationLink buttonStyle="bordered" destination={<ShortcutsScreen />}>
              <DeskTile title={`Shortcuts (${session.shortcuts.length})`} icon="square.grid.2x2.fill" />
            </NavigationLink>
            <NavigationLink buttonStyle="bordered" destination={<WindowsScreen />}>
              <DeskTile title={`Windows (${session.windows.length})`} icon="macwindow.on.rectangle" />
            </NavigationLink>
          </HStack>
        </VStack>
      ) : null}
      {osd.length ? (
        <Tabs title="OSD" modes={osd} value={metrics?.osdMode ?? (metrics?.osdEnabled ? "afterburner" : "off")}
          onChanged={(mode) => action("/api/osd", { mode }, false, 10000)} />
      ) : null}
      {settings.showPower ? <Power /> : null}
    </VStack>
  )
}

function DeskTile({ title, icon }: { title: string; icon: string }) {
  return (
    <VStack spacing={5} frame={{ maxWidth: "infinity", minHeight: 44 }}>
      <Image systemName={icon} foregroundStyle={Colors.blue} />
      <Text font="caption2" fontWeight="bold" lineLimit={1} minScaleFactor={0.6}
        foregroundStyle={Colors.textBright}>{title}</Text>
    </VStack>
  )
}

function SignInCard({ pc }: { pc: Pc }) {
  useModel()
  if (session.passwordNotSet) {
    return (
      <Card>
        <Text font="headline" foregroundStyle={Colors.textBright}>Set a password on your PC</Text>
        <Text font="footnote" foregroundStyle={Colors.secondary}>
          Nothing works until your PC has a password. Open CerberusService Setup on the PC and set one, then sign in here.
        </Text>
      </Card>
    )
  }
  if (!session.authRequired) return null
  return (
    <Card>
      <Text font="footnote" foregroundStyle={Colors.secondary}>
        Enter the Cerberus password configured on {label(pc)} to sign in.
      </Text>
      <BigButton title="SIGN IN" icon="key.fill" color={Colors.blue}
        action={() => signIn(pc).then(refresh)} />
    </Card>
  )
}

// ----------------------------------------------------------------------- root

/**
 * Which screen is first is decided once, at launch, as in the app. Opening on
 * Manage PCs makes the home screen the pushed one, so that Back leads where it
 * was come from.
 */
export function Root() {
  const close = Navigation.useDismiss()
  const { pcs, settings } = useModel()
  const [manageFirst] = useState(settings.launchScreen === "manage-pcs" && pcs.length > 0)
  const [pushed, setPushed] = useState(false)
  const next = {
    isPresented: pushed,
    onChanged: setPushed,
    content: manageFirst
      ? <Home onManage={() => setPushed(false)} />
      : <ManagePcs onOpen={() => setPushed(false)} />,
  }

  return (
    <NavigationStack preferredColorScheme="dark">
      {manageFirst
        ? <ManagePcs onOpen={() => setPushed(true)} onClose={close} next={next} />
        : <Home onManage={() => setPushed(true)} onClose={close} next={next} />}
    </NavigationStack>
  )
}

/** `onClose` and `next` are given only when this is the first screen. */
function Home({ onManage, onClose, next }: {
  onManage: () => void
  onClose?: () => void
  next?: NavigationDestination
}) {
  const { settings, tvs } = useModel()
  const pc = activePc()
  const target = `${settings.activeId} ${pc?.pcHost} ${pc?.pcPort}`
  useEffect(() => startSession(), [target])

  const icon = (name: string, destination: any) => (
    <NavigationLink destination={destination}>
      <Image systemName={name} />
    </NavigationLink>
  )

  // One TV opens straight away; several are picked from a menu.
  const remotes = pc && session.online ? tvs(pc.id) : []
  const remoteFor = (tv: { id: string; name: string }) => <TvScreen pcId={pc!.id} tvId={tv.id} name={tv.name} />
  const tvButton = !remotes.length ? null
    : remotes.length === 1 ? icon("av.remote", remoteFor(remotes[0]))
    : (
      <Menu title="TV Remote" systemImage="av.remote">
        {remotes.map((tv) => <NavigationLink key={tv.id} title={tv.name} destination={remoteFor(tv)} />)}
      </Menu>
    )

  const primary = pc?.pcHost.trim() ? primaryAction() : null

  return (
    <ScrollView
      navigationBarTitleDisplayMode="inline"
      background={backdrop()}
      refreshable={refreshAll}
      navigationDestination={next}
      safeAreaInset={primary ? { bottom: { content: <ActionBar primary={primary} /> } } : undefined}
      toolbar={{
        ...(onClose ? { topBarLeading: <Button title="Close" systemImage="xmark" action={onClose} /> } : {}),
        topBarTrailing: [
          ...(session.online ? [icon("computermouse", <RemoteScreen />)] : []),
          ...(tvButton ? [tvButton] : []),
          <Button title="Manage PCs" systemImage="display.2" action={() => {
            haptic()
            onManage()
          }} />,
          icon("gearshape", <SettingsScreen />),
        ],
      }}
    >
      <VStack alignment="leading" spacing={14} padding={14}>
        {!pc || !pc.pcHost.trim() ? (
          <Card>
            <Text font="headline" foregroundStyle={Colors.textBright}>Connect to your PC</Text>
            <Text font="footnote" foregroundStyle={Colors.secondary}>
              Add your PC's IP address or hostname in Settings, then sign in.
            </Text>
            <NavigationLink title="Open Settings" destination={<SettingsScreen />} />
          </Card>
        ) : (
          <VStack alignment="leading" spacing={14}>
            <Hero pc={pc} />
            <Banners />
            {session.waking ? <Waking />
              : !session.checked ? null
              : session.online ? <Online />
              : <GameShelf pc={pc} />}
            <SignInCard pc={pc} />
          </VStack>
        )}
      </VStack>
    </ScrollView>
  )
}
