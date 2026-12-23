// The app's state: saved PCs, what each last answered, and the actions on them.
// Polling and the rules follow CerberusExpo/src/state/useGroupPCs.ts.

import { useEffect, useState } from "scripting"
import { fetchHealth, fetchWindowsUpdate, Health, PcError, post, SIGNED_OUT, UpdateStatus } from "./api"
import { loadSettings, loadTvs, Pc, saveSettings, saveTvs, Settings, Tv } from "./store"
import { isIPv4, resolveIp, wake } from "./wake"

export type Action =
  | "wake" | "lock" | "sleep" | "shutdown"
  | "checkUpdates" | "installUpdates" | "restart" | "broadcast"

export interface Status {
  connection: "checking" | "online" | "offline" | "signin" | "error"
  health: Health | null
  /** Null when the PC has not reported yet. */
  update: UpdateStatus | null
  /** When to give up on a wake in progress. */
  wakeDeadline: number | null
  sending: boolean
  notice: string | null
  error: string | null
}

const INITIAL: Status = {
  connection: "checking", health: null, update: null,
  wakeDeadline: null, sending: false, notice: null, error: null,
}

const SENT: Record<Action, string> = {
  wake: "Wake packet sent",
  lock: "Lock sent",
  sleep: "Sleep sent",
  shutdown: "Shutdown sent",
  checkUpdates: "Update check started",
  installUpdates: "Update install started",
  restart: "Restart sent",
  broadcast: "Broadcast sent",
}

let settings: Settings = {
  servers: [], activeId: "", broadcastSeconds: 10, launchScreen: "last-pc", keepDisplayOn: false, showPower: true,
}
let statuses: Record<string, Status> = {}
let tvs: Record<string, Tv[]> = {}
const listeners = new Set<() => void>()
const polling = new Set<string>()
const failures = new Map<string, number>()
const resolved = new Set<string>()

export const changed = () => listeners.forEach((listener) => listener())

export const activePc = () => settings.servers.find((pc) => pc.id === settings.activeId)

/** What the home screen heard also goes to Manage PCs. */
export function setStatusFromHome(id: string, health: Health) {
  statuses = { ...statuses, [id]: { ...(statuses[id] ?? INITIAL), connection: "online", health } }
}

export function load() {
  settings = loadSettings()
  for (const pc of settings.servers) tvs[pc.id] = loadTvs(pc.id)
}

/** Redraws the calling view whenever anything changes. */
export function useModel() {
  const [, setVersion] = useState(0)
  useEffect(() => {
    let version = 0
    const listener = () => setVersion(++version)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return {
    settings,
    /** PCs with an address. */
    pcs: settings.servers.filter((pc) => pc.pcHost.trim()),
    status: (id: string): Status => statuses[id] ?? INITIAL,
    tvs: (id: string): Tv[] => tvs[id] ?? [],
  }
}

export const keepsDisplayOn = () => settings.keepDisplayOn

export const getPc = (id: string) => settings.servers.find((pc) => pc.id === id)

export function replaceSettings(next: Settings) {
  const removed = settings.servers.filter((old) => !next.servers.some((pc) => pc.id === old.id))
  settings = next.servers.some((pc) => pc.id === next.activeId)
    ? next
    : { ...next, activeId: next.servers[0]?.id ?? "" }
  saveSettings(settings, removed.map((pc) => pc.id))
  for (const pc of removed) {
    delete statuses[pc.id]
    delete tvs[pc.id]
  }
  changed()
}

export function updatePc(id: string, change: Partial<Pc>) {
  const old = getPc(id)
  if (!old) return
  const pc = { ...old, ...change }
  // A sign-in or a resolved address never carries over to another host.
  if (pc.pcHost !== old.pcHost || pc.pcPort !== old.pcPort) {
    if (change.bearerToken === undefined) pc.bearerToken = ""
    pc.wakeIp = ""
    resolved.delete(id)
    delete statuses[id]
  }
  replaceSettings({ ...settings, servers: settings.servers.map((s) => (s.id === id ? pc : s)) })
}

function patch(id: string, change: Partial<Status>) {
  statuses = { ...statuses, [id]: { ...(statuses[id] ?? INITIAL), ...change } }
  changed()
}

/** Keeps what is needed to wake the PC and list its TVs while it is off. */
async function remember(pc: Pc, health: Health) {
  const change: Partial<Pc> = {}
  const mac = health.wolMac?.trim()
  if (mac && !pc.pcMac.trim()) change.pcMac = mac
  const broadcast = health.wolBroadcastIp?.trim()
  if (broadcast && pc.broadcastIp === "255.255.255.255") change.broadcastIp = broadcast
  const name = health.pcName?.trim()
  if (name && name !== pc.pcName) change.pcName = name
  if (Object.keys(change).length) updatePc(pc.id, change)

  // A signed-out PC cannot say which TVs it has.
  if (health.displays && !health.signedOut) {
    const found = health.displays.filter((d) => d.controllable).map(({ id, name }) => ({ id, name }))
    if (JSON.stringify(found) !== JSON.stringify(tvs[pc.id] ?? [])) {
      tvs = { ...tvs, [pc.id]: found }
      saveTvs(pc.id, found)
      changed()
    }
  }

  if (!isIPv4(pc.pcHost) && !resolved.has(pc.id)) {
    resolved.add(pc.id)
    const ip = await resolveIp(pc.pcHost)
    if (ip && ip !== getPc(pc.id)?.wakeIp) updatePc(pc.id, { wakeIp: ip })
  }
}

async function poll(pc: Pc) {
  const { id } = pc
  if (polling.has(id)) return
  polling.add(id)
  try {
    const health = await fetchHealth(pc)
    failures.set(id, 0)
    const woke = statuses[id]?.wakeDeadline
    patch(id, {
      connection: "online", health, wakeDeadline: null,
      ...(woke ? { notice: null } : {}),
      // A request refused before anyone signed in no longer applies.
      ...(!health.signedOut && statuses[id]?.error === SIGNED_OUT ? { error: null } : {}),
    })
    await remember(pc, health)

    let update: UpdateStatus | null = null
    if (health.windowsUpdateSupported) {
      try {
        update = await fetchWindowsUpdate(pc)
      } catch (e) {
        update = statuses[id]?.update ?? null
      }
    }
    // "Update ... started" is out of date once the PC is idle again.
    const notice = statuses[id]?.notice
    const finished =
      update?.state === "idle" && (notice === SENT.checkUpdates || notice === SENT.installUpdates)
    patch(id, { update, ...(finished ? { notice: null } : {}) })
  } catch (e) {
    const kind = e instanceof PcError ? e.kind : null
    if (kind && kind !== "unreachable") {
      // Something answered, so the PC is awake.
      failures.set(id, 0)
      patch(id, {
        connection: kind === "unauthorized" ? "signin" : "error",
        health: null,
        update: null,
        wakeDeadline: null,
        ...(kind === "unauthorized" ? {} : { error: (e as Error).message }),
      })
      return
    }
    // Allow one dropped request before calling an online PC offline.
    const count = (failures.get(id) ?? 0) + 1
    failures.set(id, count)
    const current = statuses[id] ?? INITIAL
    if (current.connection === "online" && count < 2) return
    const timedOut = current.wakeDeadline !== null && Date.now() > current.wakeDeadline
    patch(id, {
      connection: "offline",
      health: null,
      update: null,
      ...(timedOut ? { wakeDeadline: null, notice: null, error: "Timed out waiting for PC to wake up." } : {}),
    })
  } finally {
    polling.delete(id)
  }
}

export function refresh() {
  for (const pc of settings.servers) {
    if (pc.pcHost.trim()) poll(pc)
  }
}

export function startPolling(): () => void {
  refresh()
  const timer = setInterval(refresh, 3000)
  return () => clearInterval(timer)
}

export function canRun(action: Action, pc: Pc, status: Status): boolean {
  if (status.sending) return false
  if (action === "wake") {
    return status.connection === "offline" && !status.wakeDeadline && pc.pcMac.trim().length > 0
  }
  if (status.connection !== "online") return false
  const updating = status.update?.state === "installing"
  switch (action) {
    case "broadcast":
      return Boolean(status.health?.broadcastSupported) && !status.health?.locked
    case "lock":
      return status.health?.locked === false
    case "sleep":
    case "shutdown":
      return !updating
    case "checkUpdates":
      return status.update?.state === "idle"
    case "installUpdates":
      return status.update?.state === "idle" && status.update.updates.length > 0
    case "restart":
      return Boolean(status.update) && !updating
  }
}

const PATHS: Record<Exclude<Action, "wake">, string> = {
  lock: "/api/lock",
  sleep: "/api/sleep",
  shutdown: "/api/shutdown",
  checkUpdates: "/api/windows-update/check",
  installUpdates: "/api/windows-update/install",
  restart: "/api/restart",
  broadcast: "/api/broadcast",
}

/** Runs an action on each of the given PCs that can currently take it. */
export async function run(action: Action, ids: string[], message = "") {
  // One at a time for wake: the shortcut fallback can only run one at a time.
  for (const id of ids) {
    const pc = getPc(id)
    if (!pc || !canRun(action, pc, statuses[id] ?? INITIAL)) continue
    patch(id, { sending: true, notice: null, error: null })
    const sent = (async () => {
      try {
        if (action === "wake") {
          await wake(pc)
        } else {
          const body = action === "broadcast" ? { message, seconds: settings.broadcastSeconds } : undefined
          await post(pc, PATHS[action], body)
        }
        patch(id, {
          sending: false,
          notice: SENT[action],
          ...(action === "wake"
            ? { wakeDeadline: Date.now() + Math.max(10, pc.wakeTimeoutSeconds) * 1000 }
            : {}),
        })
      } catch (e: any) {
        patch(id, { sending: false, error: String(e?.message || e) })
      }
      poll(pc)
    })()
    if (action === "wake") await sent
  }
}
