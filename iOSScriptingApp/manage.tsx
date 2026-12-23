// Manage PCs, as CerberusExpo/app/group.tsx without its TV list.

import {
  Button, Color, HStack, Image, NavigationLink, ScrollView,
  Spacer, Text, TextField, useEffect, useState, VStack,
} from "scripting"
import { signIn } from "./actions"
import { Action, canRun, replaceSettings, run, startPolling, Status, useModel } from "./model"
import { SettingsScreen } from "./settings"
import { label, Pc } from "./store"
import { Card, Colors, NavigationDestination, backdrop, haptic } from "./ui"

interface ActionSpec {
  id: Action
  label: string
  icon: string
  color: Color
  /** Asked before running; omitted for harmless actions. */
  confirm?: { title: string; body: string }
}

const POWER: ActionSpec[] = [
  { id: "wake", label: "Wake", icon: "power", color: Colors.green },
  { id: "lock", label: "Lock", icon: "lock.fill", color: Colors.text,
    confirm: { title: "Lock", body: "Unlocking has to be done at the PC." } },
  { id: "sleep", label: "Sleep", icon: "moon.fill", color: Colors.orange,
    confirm: { title: "Sleep", body: "Each PC reverts to its default profile first." } },
  { id: "shutdown", label: "Shut Down", icon: "power", color: Colors.red,
    confirm: { title: "Shut down", body: "Each PC reverts to its default profile first." } },
]

const UPDATES: ActionSpec[] = [
  { id: "checkUpdates", label: "Check", icon: "magnifyingglass", color: Colors.text },
  { id: "installUpdates", label: "Install", icon: "arrow.down.circle", color: Colors.blue,
    confirm: { title: "Install updates on", body: "Sleep and shutdown are unavailable until the install finishes." } },
  { id: "restart", label: "Restart", icon: "arrow.clockwise", color: Colors.orange,
    confirm: { title: "Restart", body: "Unsaved work may stop the restart. Cerberus comes back only after Windows signs you in." } },
]

function describe(pc: Pc, status: Status) {
  if (status.wakeDeadline) return { text: "Waking…", color: Colors.orange }
  switch (status.connection) {
    case "checking":
      return { text: "Checking…", color: Colors.secondary }
    case "offline":
      return { text: pc.pcMac.trim() ? "Offline" : "Offline · no MAC address saved", color: Colors.muted }
    case "signin":
      return { text: "Sign-in required", color: Colors.orange }
    case "error":
      return { text: "Error", color: Colors.red }
    case "online": {
      const health = status.health
      const text = health?.signedOut
        ? "Signed Out"
        : health?.streamingActive
          ? "Streaming"
          : health?.metrics?.frameAppName || health?.activeProfileName || "Online"
      return { text, color: Colors.green }
    }
  }
}

function describeUpdate(status: Status): string | null {
  if (status.connection !== "online" || !status.health) return null
  const update = status.update
  if (!update) return null
  if (update.state === "checking") return "Checking for updates…"
  if (update.state !== "idle") {
    const verb = update.state === "installing" ? "Installing" : "Downloading"
    return update.total ? `${verb} update ${update.current} of ${update.total}…` : "Checking for updates…"
  }
  if (update.error) return `Windows Update: ${update.error}`
  if (update.rebootRequired) return "Restart required to finish updates"
  const count = update.updates.length
  if (count) return `${count} update${count === 1 ? "" : "s"} available`
  return update.lastCheckedUtc ? "Windows is up to date" : "Updates not checked"
}

function Detail({ text, color }: { text: string; color?: Color }) {
  return <Text font="caption" foregroundStyle={color ?? Colors.secondary}>{text}</Text>
}

function Header({ text }: { text: string }) {
  return <Text font="caption2" fontWeight="bold" foregroundStyle={Colors.secondary}>{text}</Text>
}

/**
 * `onOpen` shows the home screen. `onClose` and `next` are given only when this
 * is the first screen.
 */
export function ManagePcs({ onOpen, onClose, next }: {
  onOpen: () => void
  onClose?: () => void
  next?: NavigationDestination
}) {
  const { pcs, settings, status } = useModel()
  // PCs are selected unless unchecked, so newly added ones are included.
  const [excluded, setExcluded] = useState<string[]>([])
  const [message, setMessage] = useState("")
  useEffect(() => startPolling(), [])

  const selected = pcs.filter((pc) => !excluded.includes(pc.id))
  const allSelected = selected.length === pcs.length
  const receivers = selected.filter((pc) => canRun("broadcast", pc, status(pc.id)))
  const canBroadcast = receivers.length > 0 && message.trim().length > 0

  /** Shows this PC on the home screen. */
  function open(pc: Pc) {
    replaceSettings({ ...settings, activeId: pc.id })
    onOpen()
  }

  async function request(action: ActionSpec, targets: Pc[]) {
    haptic(action.confirm ? "warning" : "medium")
    const ids = targets.map((pc) => pc.id)
    if (action.confirm) {
      const who = targets.length === 1 ? label(targets[0]) : `${targets.length} PCs`
      const names = targets.length === 1 ? "" : `${targets.map(label).join(", ")}\n\n`
      const yes = await Dialog.confirm({
        title: `${action.confirm.title} ${who}?`,
        message: `${names}${action.confirm.body}`,
        confirmLabel: action.label,
      })
      if (!yes) return
    }
    run(action.id, ids)
  }

  const buttons = (actions: ActionSpec[]) => (
    <HStack spacing={8}>
      {actions.map((action) => {
        const eligible = selected.filter((pc) => canRun(action.id, pc, status(pc.id)))
        return (
          <Button
            buttonStyle="bordered"
            buttonBorderShape={{ roundedRectangleRadius: 12 }}
            tint={action.color}
            disabled={!eligible.length}
            action={() => request(action, eligible)}
          >
            <VStack spacing={4} frame={{ maxWidth: "infinity", minHeight: 40 }}>
              <Image systemName={action.icon} />
              <Text font="caption2" fontWeight="bold" lineLimit={1} minScaleFactor={0.7}>
                {eligible.length ? `${action.label} (${eligible.length})` : action.label}
              </Text>
            </VStack>
          </Button>
        )
      })}
    </HStack>
  )

  return (
    <ScrollView
      navigationTitle="Manage PCs"
      navigationBarTitleDisplayMode="inline"
      background={backdrop()}
      navigationDestination={next}
      toolbar={{
        ...(onClose ? { topBarLeading: <Button title="Close" systemImage="xmark" action={onClose} /> } : {}),
        topBarTrailing: (
          <NavigationLink destination={<SettingsScreen />}>
            <Image systemName="gearshape" />
          </NavigationLink>
        ),
      }}
    >
      <VStack alignment="leading" spacing={12} padding={14}>
        {!pcs.length ? (
          <Card>
            <Text foregroundStyle={Colors.textBright}>Add a PC to get started.</Text>
            <NavigationLink title="Open Settings" destination={<SettingsScreen />} />
          </Card>
        ) : (
          <Card>
            <HStack>
              <Text font="headline" foregroundStyle={Colors.textBright}>
                {selected.length} of {pcs.length} selected
              </Text>
              <Spacer />
              <Button title={allSelected ? "Select none" : "Select all"} tint={Colors.blue}
                action={() => {
                  haptic()
                  setExcluded(allSelected ? pcs.map((pc) => pc.id) : [])
                }} />
            </HStack>
            {buttons(POWER)}
            <Header text="WINDOWS UPDATE" />
            {buttons(UPDATES)}
            <Header text="BROADCAST" />
            <TextField title="Message" prompt="Message to show full screen" value={message}
              onChanged={(text: string) => setMessage(text.slice(0, 200))} textFieldStyle="roundedBorder" />
            <Button buttonStyle="bordered" tint={Colors.blue} disabled={!canBroadcast}
              action={() => {
                haptic("medium")
                run("broadcast", receivers.map((pc) => pc.id), message.trim())
              }}>
              <HStack frame={{ maxWidth: "infinity" }}>
                <Image systemName="megaphone.fill" />
                <Text font="caption" fontWeight="bold">
                  {canBroadcast ? `Send (${receivers.length})` : "Send"}
                </Text>
              </HStack>
            </Button>
            <Detail text={`Shows for ${settings.broadcastSeconds} seconds. Change this in Settings.`} />
          </Card>
        )}

        {pcs.map((pc) => {
          const current = status(pc.id)
          const checked = !excluded.includes(pc.id)
          const state = describe(pc, current)
          const update = describeUpdate(current)
          return (
            <Card key={pc.id}>
              <HStack spacing={10}>
                <Button buttonStyle="plain" action={() => {
                  haptic()
                  setExcluded(checked ? [...excluded, pc.id] : excluded.filter((id) => id !== pc.id))
                }}>
                  <HStack spacing={10}>
                    <Image systemName={checked ? "checkmark.square.fill" : "square"} font="title3"
                      foregroundStyle={checked ? Colors.blue : Colors.secondary} />
                    <VStack alignment="leading" spacing={2}>
                      <Text font="headline" lineLimit={1} foregroundStyle={Colors.textBright}>{label(pc)}</Text>
                      <Detail text={state.text} color={state.color} />
                      {update ? <Detail text={update} /> : null}
                      {current.health && !current.health.signedOut && !current.health.broadcastSupported
                        ? <Detail text="Update Cerberus on this PC to receive broadcasts." /> : null}
                      {current.notice ? <Detail text={current.notice} /> : null}
                      {current.error ? <Detail text={current.error} color={Colors.red} /> : null}
                    </VStack>
                  </HStack>
                </Button>
                <Spacer />
                {current.connection === "signin"
                  ? <Button title="Sign in" tint={Colors.blue} action={() => signIn(pc)} />
                  : null}
                <Button title="Open" tint={Colors.blue} action={() => {
                  haptic()
                  open(pc)
                }} />
              </HStack>
            </Card>
          )
        })}
      </VStack>
    </ScrollView>
  )
}
