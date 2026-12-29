// The PC the home screen shows: what it last answered and what can be done to
// it. Follows CerberusExpo/src/state/usePCRemote.tsx.

import {
  fetchGames, fetchHealth, fetchImage, fetchShortcuts, fetchUpdateStatus, fetchWindows,
  Game, Health, OpenWindow, PcError, post, Profile, Shortcut, SIGNED_OUT,
} from "./api"
import { Dialog } from "scripting"
import { changed, getPc, activePc, setStatusFromHome, updatePc } from "./model"
import { coverPath, hasCover, loadGames, Pc, saveCover, saveGames } from "./store"
import { wake } from "./wake"

export interface Session {
  /** False until the PC has answered or failed to, once. */
  checked: boolean
  online: boolean
  health: Health | null
  authRequired: boolean
  passwordNotSet: boolean
  shortcuts: Shortcut[]
  games: Game[]
  windows: OpenWindow[]
  busy: boolean
  waking: boolean
  wakeTarget: string | null
  wakeGame: string | null
  /** A game chosen while the PC sleeps, to start with the next wake. */
  pickedGame: Game | null
  error: string | null
  /** A newer service release the PC says it can install. */
  serverUpdate: { phase: "offer" | "working" | "done" | "failed"; message: string } | null
}

const fresh = (): Session => ({
  checked: false, online: false, health: null, authRequired: false, passwordNotSet: false,
  shortcuts: [], games: [], windows: [], busy: false, waking: false, wakeTarget: null,
  wakeGame: null, pickedGame: null, error: null, serverUpdate: null,
})

// Changed in place, never replaced: Scripting hands importers the value an export
// had at first, so a new object would not reach the screens.
export const session: Session = fresh()
/** Bumped when the PC changes, so late answers are dropped. */
let generation = 0
let failures = 0
let loaded = false
let inFlight: Promise<boolean> | null = null
let pendingGame: Game | null = null
let wakeRun = 0
let updateChecked = false

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function set(change: Partial<Session>) {
  Object.assign(session, change)
  changed()
}

export function resetSession() {
  generation++
  wakeRun++
  failures = 0
  loaded = false
  inFlight = null
  pendingGame = null
  updateChecked = false
  const pc = activePc()
  Object.assign(session, fresh(), { games: pc ? loadGames(pc.id) : [] })
  changed()
  refresh()
}

/** Profiles as last reported, for use while the PC sleeps. */
export function profiles(): Profile[] {
  if (session.health?.profiles) {
    const fallback = session.health.defaultProfileId?.toLowerCase()
    return session.health.profiles.map((p) => ({ ...p, isDefault: p.id.toLowerCase() === fallback }))
  }
  return (activePc()?.knownProfiles ?? []) as Profile[]
}

/** What waking switches to: the picked profile, or the first non-default one. */
export function wakeProfile(): Profile | undefined {
  const list = profiles()
  const picked = activePc()?.wakeProfileId?.toLowerCase()
  return list.find((p) => p.id.toLowerCase() === picked) ?? list.find((p) => !p.isDefault)
}

/** Remembered for a launch that finds the PC asleep without a profile tap. */
function rememberWakeProfile(id: string) {
  const pc = activePc()
  if (pc) updatePc(pc.id, { wakeProfileId: id })
}

export const pickGame = (game: Game | null) => set({ pickedGame: game })

/** Wakes the PC into a profile, or none, then starts the picked game. */
export function wakeInto(id: string | null) {
  if (id) rememberWakeProfile(id)
  const game = session.pickedGame
  set({ pickedGame: null })
  startWake(id, game)
}

async function loadLists(pc: Pc, run: number) {
  // Not a generic arrow: Scripting's compiler reads "<T>(" as markup.
  function keep<T>(work: Promise<T>, apply: (value: T) => void) {
    return work.then((value) => {
      if (run === generation) apply(value)
    }, () => {})
  }
  await Promise.all([
    keep(fetchShortcuts(pc), (shortcuts) => set({ shortcuts })),
    keep(fetchWindows(pc), (windows) => set({ windows })),
    keep(fetchGames(pc), (games) => {
      set({ games })
      saveGames(pc.id, games)
      cacheCovers(pc, games)
    }),
  ])
}

const caching = new Set<string>()

async function cacheCovers(pc: Pc, games: Game[]) {
  if (caching.has(pc.id)) return
  caching.add(pc.id)
  const run = generation
  try {
    for (const game of games) {
      if (run !== generation) break
      if (!game.artUrl) continue
      const path = coverPath(pc.id, game)
      if (hasCover(path)) continue
      try {
        await saveCover(pc.id, path, await fetchImage(pc, game.artUrl))
        changed()
      } catch (e) {
        // Tried again the next time the list loads.
      }
    }
  } finally {
    caching.delete(pc.id)
  }
}

function remember(pc: Pc, health: Health) {
  const change: Partial<Pc> = {}
  const name = health.pcName?.trim()
  if (name && name !== pc.pcName) change.pcName = name
  const mac = health.wolMac?.trim()
  if (mac && !pc.pcMac.trim()) change.pcMac = mac
  const broadcast = health.wolBroadcastIp?.trim()
  if (broadcast && pc.broadcastIp === "255.255.255.255") change.broadcastIp = broadcast
  if (health.profiles) {
    const fallback = health.defaultProfileId?.toLowerCase()
    const known = health.profiles.map(({ id, name }) => ({ id, name, isDefault: id.toLowerCase() === fallback }))
    if (JSON.stringify(known) !== JSON.stringify(pc.knownProfiles)) change.knownProfiles = known
  }
  if (Object.keys(change).length) updatePc(pc.id, change)
}

async function check(pc: Pc, run: number): Promise<boolean> {
  try {
    const health = await fetchHealth(pc)
    if (run !== generation) return false
    failures = 0
    set({
      checked: true, online: true, health, authRequired: false, passwordNotSet: false,
      // A PC that woke some other way leaves nothing to start the game with.
      pickedGame: null,
      // A request refused while the PC was starting up no longer applies.
      ...(!health.signedOut && session.error === SIGNED_OUT ? { error: null } : {}),
    })
    remember(pc, health)
    setStatusFromHome(pc.id, health)
    if (health.signedOut) {
      loaded = false
      if (session.shortcuts.length || session.windows.length) set({ shortcuts: [], windows: [] })
    } else if (!loaded) {
      loaded = true
      loadLists(getPc(pc.id) ?? pc, run)
    }
    checkServerUpdate(pc, health, run)
    return true
  } catch (e) {
    if (run !== generation) return false
    const kind = e instanceof PcError ? e.kind : "unreachable"
    if (kind === "unreachable") {
      // Allow one blip before calling an online PC offline.
      if (++failures < 2 && session.online) return false
      loaded = false
      set({ checked: true, online: false, health: null, shortcuts: [], windows: [], authRequired: false })
      return false
    }
    failures = 0
    set({
      checked: true, online: true, health: null,
      authRequired: kind === "unauthorized",
      passwordNotSet: kind === "password_not_set",
      error: kind === "error" ? (e as Error).message : null,
    })
    if (kind === "unauthorized" && pc.bearerToken) updatePc(pc.id, { bearerToken: "" })
    return true
  }
}

/** Asks the PC how it is. Calls made while one is out share its answer. */
export function refresh(): Promise<boolean> {
  const pc = activePc()
  if (!pc || !pc.pcHost.trim()) return Promise.resolve(false)
  if (inFlight) return inFlight
  const run = generation
  const request = check(pc, run).finally(() => {
    if (inFlight === request) inFlight = null
  })
  inFlight = request
  return request
}

export async function refreshAll() {
  const run = generation
  if (await refresh()) {
    const pc = activePc()
    if (pc && !session.health?.signedOut) await loadLists(pc, run)
  }
}

export async function refreshWindows() {
  const pc = activePc()
  const run = generation
  if (!pc || !session.online) return
  try {
    const windows = await fetchWindows(pc)
    if (run === generation) set({ windows })
  } catch (e) {}
}

export function startSession(): () => void {
  resetSession()
  const health = setInterval(refresh, 1500)
  const windows = setInterval(() => {
    if (!session.busy) refreshWindows()
  }, 3000)
  return () => {
    clearInterval(health)
    clearInterval(windows)
  }
}

export const clearError = () => set({ error: null })

/** Runs a request against the PC, then reads its state again. */
export async function perform(op: (pc: Pc) => Promise<unknown>, windowsAfter = false) {
  const pc = activePc()
  if (!pc) return
  const run = generation
  set({ busy: true, error: null })
  try {
    await op(pc)
  } catch (e: any) {
    if (run === generation) set({ error: String(e?.message || e) })
  }
  if (run !== generation) return
  set({ busy: false })
  const online = await refresh()
  if (windowsAfter && online) {
    await sleep(400)
    await refreshWindows()
  }
}

export const action = (path: string, body?: unknown, windowsAfter = false, timeoutMs?: number) =>
  perform((pc) => post(pc, path, body, timeoutMs), windowsAfter)

/**
 * Asks first if switching to the profile would close a running game. Returns the profile to
 * switch to, which can be one that keeps the game, or null to stay.
 */
async function confirmSwitch(health: Health, id: string) {
  const find = (wanted: string) => health.profiles?.find((p) => p.id.toLowerCase() === wanted.toLowerCase())
  const target = find(id)
  if (!target?.closesGame) return id
  const keep = target.keepGameProfileId ? find(target.keepGameProfileId) : undefined
  const close = { label: "Close and Switch", destructive: true, id }
  const actions = keep ? [{ label: `Use ${keep.name}`, destructive: false, id: keep.id }, close] : [close]
  const picked = await Dialog.actionSheet({
    title: `Close ${target.closesGame}?`,
    message: `Switching to ${target.name} closes it. Unsaved progress is lost.` +
      (keep ? ` ${keep.name} uses the same screen and keeps it running.` : ""),
    actions: actions.map(({ label, destructive }) => ({ label, destructive })),
  })
  return picked === null || picked === undefined ? null : actions[picked]?.id ?? null
}

export async function switchMode(id: string) {
  if (!session.online) return startWake(id)
  const pc = activePc()
  if (!pc) return
  const run = generation
  set({ busy: true, error: null })
  try {
    // Asked of the PC now, as a game may have started since the last refresh.
    const chosen = await confirmSwitch(await fetchHealth(pc), id)
    if (run !== generation) return
    if (!chosen) {
      set({ busy: false })
      return
    }
    await post(pc, `/api/mode/${encodeURIComponent(chosen)}`, undefined, 25000)
    if (run !== generation) return
    set({ busy: false })
    if (await refresh()) refreshWindows()
  } catch (e: any) {
    if (run !== generation) return
    set({ busy: false })
    if (e instanceof PcError && e.kind === "unreachable") startWake(id)
    else {
      set({ error: String(e?.message || e) })
      refresh()
    }
  }
}

export function switchWakeTarget(id: string) {
  rememberWakeProfile(id)
  set({ wakeTarget: id })
}

export function cancelWake() {
  wakeRun++
  pendingGame = null
  set({ waking: false, wakeGame: null })
}

/** Wakes the PC, then switches to `target` and starts `game` once it is ready. */
export function startWake(target: string | null, game: Game | null = null) {
  pendingGame = game
  set({ wakeTarget: target, wakeGame: game?.name ?? null, error: null })
  if (session.waking) return
  const pc = activePc()
  if (!pc) return
  const run = ++wakeRun
  const cancelled = () => run !== wakeRun
  set({ waking: true })

  const waitFor = async (ready: (h: Health) => boolean, failure: string, limit: number) => {
    while (!cancelled()) {
      try {
        const health = await fetchHealth(pc)
        if (ready(health)) return health
      } catch (e) {
        if (!(e instanceof PcError && e.kind === "unreachable")) throw e
      }
      if (Date.now() >= limit) throw new Error(failure)
      await sleep(1500)
    }
    return null
  }

  const work = async () => {
    await wake(pc)
    const deadline = Date.now() + Math.max(10, pc.wakeTimeoutSeconds) * 1000
    let awake = false
    while (!awake && Date.now() < deadline && !cancelled()) {
      await sleep(1500)
      try {
        await fetchHealth(pc)
        awake = true
      } catch (e) {
        awake = e instanceof PcError && e.kind !== "unreachable"
      }
    }
    if (cancelled()) return
    if (!awake) throw new Error("Timed out waiting for PC to wake up.")

    // Waking to the sign-in screen, or still loading the desktop, is not ready.
    const limit = () => Date.now() + Math.max(60, pc.wakeTimeoutSeconds) * 1000
    if (pendingGame) {
      await waitFor((h) => !h.signedOut, "The PC woke, but nobody is signed in, so the game was not started.", limit())
    }
    if (cancelled()) return
    const target = session.wakeTarget
    if (target) {
      // A PC that slept can still have a game running.
      const chosen = await confirmSwitch(await fetchHealth(pc), target)
      if (cancelled()) return
      if (!chosen) {
        cancelWake()
        return
      }
      await post(pc, `/api/mode/${encodeURIComponent(chosen)}`, undefined, 25000)
    }
    if (cancelled() || !pendingGame) return
    // Starting before the display is there would put the game on the wrong screen.
    const ready = await waitFor(
      (h) => !h.signedOut && !h.pendingProfileId,
      "The display never became available, so the game was not started.",
      limit(),
    )
    // Read again: another game may have been picked while waiting.
    const queued = pendingGame as Game | null
    if (cancelled() || !ready || !queued) return
    for (let attempt = 1; ; attempt++) {
      try {
        await post(pc, `/api/games/${encodeURIComponent(queued.id)}/launch`)
        break
      } catch (e) {
        // Just after waking, a game drive or the desktop app can lag behind.
        const notYet = e instanceof PcError && (e.status === 404 || e.status === 409)
        if (!notYet || attempt >= 5) throw e
        await sleep(2000)
        if (cancelled()) return
      }
    }
    if (ready.locked) set({ error: `Started ${queued.name}, but the PC is locked. Unlock it to play.` })
  }

  work()
    .catch((e: any) => {
      if (!cancelled() && !(e instanceof PcError && e.kind === "unauthorized")) {
        set({ error: String(e?.message || e) })
      }
    })
    .finally(() => {
      if (cancelled()) return
      pendingGame = null
      set({ waking: false, wakeGame: null })
      refresh()
    })
}

export async function launchGame(game: Game) {
  // Picking another game while waking replaces the queued one.
  if (session.waking) {
    pendingGame = game
    return set({ wakeGame: game.name })
  }
  const pc = activePc()
  if (!pc) return
  // What the screen shows can be seconds old, so ask before deciding to wake.
  const run = generation
  let asleep = false
  set({ busy: true })
  try {
    await fetchHealth(pc, 2000)
  } catch (e) {
    asleep = e instanceof PcError && e.kind === "unreachable"
  }
  if (run !== generation) return
  set({ busy: false })
  // The same target as the Wake button.
  if (asleep) return startWake(wakeProfile()?.id ?? null, game)
  await action(`/api/games/${encodeURIComponent(game.id)}/launch`, undefined, true)
}

// ------------------------------------------------------------ service updates

const version = (text: string) => text.replace(/^v/i, "").split("+")[0]

/**
 * The app offers an update when the service is older than the app. This script
 * has no version of its own to compare, so it offers only what the PC reports.
 */
async function checkServerUpdate(pc: Pc, health: Health, run: number) {
  if (updateChecked || !health.authEnabled) return
  updateChecked = true
  try {
    const status = await fetchUpdateStatus(pc)
    const state = String(status?.status ?? status?.Status ?? "").toLowerCase()
    if (run === generation && state === "updateavailable") {
      set({ serverUpdate: { phase: "offer", message: "A newer CerberusService release is available." } })
    }
  } catch (e) {}
}

export async function updateServer() {
  const pc = activePc()
  if (!pc) return
  const run = generation
  const before = version(session.health?.version ?? "")
  set({ serverUpdate: { phase: "working", message: "Installing. Your PC will reconnect in a moment." } })
  try {
    await post(pc, "/api/update/install", undefined, 10000)
    const limit = Date.now() + 3 * 60 * 1000
    while (run === generation && Date.now() < limit) {
      await sleep(3000)
      const now = version(session.health?.version ?? "")
      if (now && now !== before) {
        return set({ serverUpdate: { phase: "done", message: `Your PC now runs v${now}.` } })
      }
    }
    if (run === generation) {
      set({ serverUpdate: { phase: "failed", message: "Couldn't confirm the update. Check the Cerberus tray icon on your PC." } })
    }
  } catch (e: any) {
    if (run === generation) set({ serverUpdate: { phase: "failed", message: String(e?.message || e) } })
  }
}

export const dismissServerUpdate = () => set({ serverUpdate: null })
