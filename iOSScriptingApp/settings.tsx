// PCs, broadcast duration and backups.

import {
  Button, Form, NavigationLink, Picker, Section, Text, TextField, Toggle, useEffect, useState,
} from "scripting"
import { fetchHealth, Health, PcError, post } from "./api"
import { notify, signIn } from "./actions"
import { getPc, replaceSettings, updatePc, useModel } from "./model"
import { resetSession } from "./session"
import { haptic, useArrival } from "./ui"
import {
  clearCovers, createPc, isBroadcastSeconds, label, normalizeHost, parseBackup, saveGames, serializeBackup,
} from "./store"
import { isIPv4, SHORTCUT, wake } from "./wake"

const CONSOLE_MODES = [
  { id: "off", label: "Off" },
  { id: "minimize-all", label: "Minimize All" },
  { id: "virtual-desktop", label: "Virtual Desktop" },
  { id: "xbox", label: "Xbox Mode" },
]

/** Kept on the PC, so shown only while it answers with someone signed in. */
function ConsoleEnvironment({ id }: { id: string }) {
  useModel()
  const pc = getPc(id)
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const read = () => {
    const current = getPc(id)
    return current?.pcHost.trim()
      ? fetchHealth(current).then(setHealth, () => setHealth(null))
      : Promise.resolve(setHealth(null))
  }
  useEffect(() => {
    read()
  }, [pc?.pcHost, pc?.pcPort, pc?.bearerToken])

  const mode = health?.consoleEnvironmentMode
  if (!pc || !health || health.signedOut || mode == null) return null

  async function choose(next: string) {
    if (busy || next === mode) return
    haptic()
    setBusy(true)
    setError(null)
    try {
      await post(getPc(id)!, "/api/console-environment", { consoleEnvironmentMode: next }, 15000)
    } catch (e: any) {
      setError(String(e?.message || e))
    }
    await read()
    setBusy(false)
  }

  return (
    <Section header={<Text>Console Environment</Text>}>
      <Picker title="Mode" pickerStyle="menu" value={mode} onChanged={choose}>
        {CONSOLE_MODES.map((m) => <Text key={m.id} tag={m.id}>{m.label}</Text>)}
      </Picker>
      {error ? <Text font="footnote">{error}</Text> : null}
    </Section>
  )
}

function PcScreen({ id }: { id: string }) {
  const { settings } = useModel()
  const pc = getPc(id)
  const [host, setHost] = useState(pc?.pcHost ?? "")
  const [port, setPort] = useState(String(pc?.pcPort ?? 8090))
  const [timeout, setTimeoutText] = useState(String(pc?.wakeTimeoutSeconds ?? 90))
  const [result, setResult] = useState<string | null>(null)

  if (!pc) return <Form><Text>This PC was removed.</Text></Form>

  function commit() {
    const current = getPc(id)
    if (!current) return
    const number = Number(port)
    const fallback = Number.isInteger(number) && number > 0 && number <= 65535 ? number : current.pcPort
    const next = normalizeHost(host, fallback)
    if (next.host !== current.pcHost || next.port !== current.pcPort) {
      updatePc(id, { pcHost: next.host, pcPort: next.port })
    }
    setHost(next.host)
    setPort(String(next.port))
  }

  async function test() {
    commit()
    const current = getPc(id)!
    setResult("Testing…")
    try {
      await fetchHealth(current)
      haptic("success")
      setResult("PC is responding.")
    } catch (e: any) {
      haptic("warning")
      setResult(e instanceof PcError && e.kind === "unauthorized"
        ? "PC is responding. Sign-in required."
        : String(e?.message || e))
    }
  }

  return (
    <Form navigationTitle={label(pc)} navigationBarTitleDisplayMode="inline" onDisappear={commit}>
      {settings.activeId === id ? null : (
        <Section>
          <Button title="Show on Home Screen" systemImage="house"
            action={() => {
              haptic()
              replaceSettings({ ...settings, activeId: id })
            }} />
        </Section>
      )}
      <Section header={<Text>PC Connection</Text>}>
        <TextField title="Name" prompt="Optional" value={pc.name}
          onChanged={(name: string) => updatePc(id, { name })} autocorrectionDisabled />
        <TextField title="Host / IP" prompt="192.168.1.100" value={host} onChanged={setHost} onBlur={commit}
          autocorrectionDisabled textInputAutocapitalization="never" />
        <TextField title="Port" prompt="8090" value={port} onChanged={setPort} onBlur={commit}
          keyboardType="numberPad" />
        <Text foregroundStyle="secondaryLabel">{pc.bearerToken ? "Signed in" : "Not signed in"}</Text>
        <Button title="Test Connection" systemImage="antenna.radiowaves.left.and.right" action={() => {
          haptic()
          test()
        }} />
        {result ? <Text font="footnote">{result}</Text> : null}
        {pc.bearerToken
          ? <Button title="Sign Out" systemImage="rectangle.portrait.and.arrow.right"
              action={() => {
                haptic()
                updatePc(id, { bearerToken: "" })
                saveGames(id, [])
                clearCovers(id)
                if (settings.activeId === id) resetSession()
              }} />
          : <Button title="Sign In" systemImage="key" action={() => { haptic(); commit(); signIn(getPc(id)!) }} />}
      </Section>

      <ConsoleEnvironment id={id} />

      <Section
        header={<Text>Wake-on-LAN</Text>}
        footer={<Text>The packet goes to the PC's IP address. If it says sent but the PC stays asleep, turn on the {SHORTCUT} shortcut.</Text>}
      >
        <TextField title="MAC Address" prompt="AA-BB-CC-DD-EE-FF" value={pc.pcMac}
          onChanged={(pcMac: string) => updatePc(id, { pcMac })}
          autocorrectionDisabled textInputAutocapitalization="characters" />
        {isIPv4(host) ? null : (
          <TextField title="IP Address" prompt="Found while the PC is on" value={pc.wakeIp}
            onChanged={(wakeIp: string) => updatePc(id, { wakeIp })} keyboardType="decimalPad" />
        )}
        <TextField title="Broadcast IP" prompt="192.168.1.255" value={pc.broadcastIp}
          onChanged={(broadcastIp: string) => updatePc(id, { broadcastIp })} keyboardType="decimalPad" />
        <TextField title="Wake Timeout (s)" prompt="90" value={timeout} keyboardType="numberPad"
          onChanged={(text: string) => {
            setTimeoutText(text)
            const value = Number(text)
            if (Number.isInteger(value) && value >= 5 && value <= 180) updatePc(id, { wakeTimeoutSeconds: value })
          }} />
        <Toggle title={`Use the ${SHORTCUT} Shortcut`} value={pc.useShortcut}
          onChanged={(useShortcut: boolean) => {
            haptic()
            updatePc(id, { useShortcut })
          }} />
        <Button title="Send Wake-on-LAN Packet" systemImage="bolt.fill"
          action={async () => {
            haptic("medium")
            try {
              await wake(getPc(id)!)
              setResult("Wake packet sent")
            } catch (e: any) {
              await notify("Wake failed", String(e?.message || e))
            }
          }} />
      </Section>
    </Form>
  )
}

const HOME_SHORTCUT = "https://www.icloud.com/shortcuts/37620b14b036464fa07ffd32bf1e8b03"
// The iOS app's icon. A shared shortcut can't carry it, so it goes to Photos.
const HOME_ICON = "https://raw.githubusercontent.com/cgarst/cerberus/master/CerberusExpo/assets/ios-icon-light.png"

async function saveHomeIcon() {
  try {
    const response = await fetch(HOME_ICON)
    if (!response.ok) throw new Error(`Could not download the icon (${response.status}).`)
    if (!(await Photos.savePhoto(await response.data(), { fileName: "Cerberus.png" }))) {
      throw new Error("Photos did not accept the icon.")
    }
    haptic("success")
    await notify("Icon saved", "Choose it from Photos when you add the shortcut to your Home Screen.")
  } catch (e: any) {
    await notify("Could not save the icon", String(e?.message || e))
  }
}

export function SettingsScreen() {
  const arrive = useArrival()
  const { settings } = useModel()
  const [duration, setDuration] = useState(String(settings.broadcastSeconds))
  useEffect(() => setDuration(String(settings.broadcastSeconds)), [settings.broadcastSeconds])

  async function remove(id: string) {
    const pc = getPc(id)
    if (!pc) return
    const yes = await Dialog.confirm({
      title: "Remove PC",
      message: `Remove ${label(pc)} and its saved sign-in from this device?`,
      confirmLabel: "Remove",
    })
    if (yes) replaceSettings({ ...settings, servers: settings.servers.filter((s) => s.id !== id) })
  }

  async function backUp() {
    const data = Data.fromRawString(serializeBackup(settings))!
    await DocumentPicker.exportFiles({ files: [{ data, name: "cerberus-backup.json" }] })
  }

  async function restore() {
    try {
      const [file] = (await DocumentPicker.pickFiles({ types: ["public.json"] })) ?? []
      if (!file) return
      replaceSettings(parseBackup(await FileManager.readAsString(file), settings))
    } catch (e: any) {
      await notify("Restore failed", String(e?.message || e))
    }
  }

  return (
    <Form onAppear={arrive} navigationTitle="Settings" navigationBarTitleDisplayMode="inline">
      <Section header={<Text>PCs</Text>}>
        {settings.servers.map((pc) => (
          <NavigationLink key={pc.id} title={label(pc)} destination={<PcScreen id={pc.id} />}
            trailingSwipeActions={{
              actions: [<Button title="Remove" role="destructive" action={() => remove(pc.id)} />],
            }} />
        ))}
        <Button title="Add PC" systemImage="plus"
          action={() => {
            haptic()
            replaceSettings({ ...settings, servers: [...settings.servers, createPc()] })
          }} />
      </Section>
      <Section header={<Text>Startup</Text>}>
        <Picker title="Open To" value={settings.launchScreen}
          onChanged={(launchScreen: any) => {
            if (launchScreen !== settings.launchScreen) haptic()
            replaceSettings({ ...settings, launchScreen })
          }}>
          <Text tag="last-pc">Last PC</Text>
          <Text tag="manage-pcs">Manage PCs</Text>
        </Picker>
      </Section>
      <Section header={<Text>Display</Text>}>
        <Toggle title="Keep Display On" value={settings.keepDisplayOn}
          onChanged={(keepDisplayOn: boolean) => {
            haptic()
            replaceSettings({ ...settings, keepDisplayOn })
            Device.setWakeLockEnabled(keepDisplayOn)
          }} />
      </Section>
      <Section header={<Text>Broadcast</Text>}
        footer={<Text>How long a broadcast message stays on screen, from 3 to 300 seconds.</Text>}>
        <TextField title="Duration (s)" prompt="10" value={duration} keyboardType="numberPad"
          onChanged={(text: string) => {
            setDuration(text)
            const broadcastSeconds = Number(text)
            if (isBroadcastSeconds(broadcastSeconds)) replaceSettings({ ...settings, broadcastSeconds })
          }} />
      </Section>
      <Section header={<Text>Home Screen Icon</Text>}
        footer={<Text>Save the icon, then add the shortcut. In Shortcuts, choose Add to Home Screen, tap the icon beside the name and choose the saved photo.</Text>}>
        <Button title="Save Icon to Photos" systemImage="photo" action={() => {
          haptic()
          saveHomeIcon()
        }} />
        <Button title="Get the Shortcut" systemImage="plus.app" action={() => {
          haptic()
          Safari.openURL(HOME_SHORTCUT)
        }} />
      </Section>
      <Section header={<Text>Backup</Text>} footer={<Text>Sign-ins are not included in backup files.</Text>}>
        <Button title="Back Up to File" systemImage="square.and.arrow.up" action={() => {
          haptic()
          backUp()
        }} />
        <Button title="Restore from File" systemImage="square.and.arrow.down" action={() => {
          haptic()
          restore()
        }} />
      </Section>
    </Form>
  )
}
