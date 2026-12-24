// What the script asks of CerberusService. Mirrors CerberusExpo/src/api.

export interface Display {
  id: string
  name: string
  connected?: boolean
  active?: boolean
  /** The current profile uses it. Absent from older services. */
  inProfile?: boolean
  controllable?: boolean
}

export interface Profile {
  id: string
  name: string
  isDefault?: boolean
  available?: boolean
  /** The running game that switching to this profile would close. */
  closesGame?: string | null
  /** A profile for the same screen that would keep that game running. */
  keepGameProfileId?: string | null
}

export interface Metrics {
  cpuName?: string | null
  cpuPercent?: number | null
  cpuTempC?: number | null
  ramName?: string | null
  ramPercent?: number | null
  ramUsedGb?: number | null
  ramTotalGb?: number | null
  gpuName?: string | null
  gpuPercent?: number | null
  gpuTempC?: number | null
  gpuVramUsedGb?: number | null
  gpuVramTotalGb?: number | null
  fps?: number | null
  frametimeMs?: number | null
  fpsHistory?: (number | null)[] | null
  frametimeHistoryMs?: (number | null)[] | null
  frameAppName?: string | null
  frameAppHeroUrl?: string | null
  osdEnabled?: boolean | null
  osdMode?: string | null
  availableOsdModes?: string[] | null
}

export interface Game {
  id: string
  name: string
  /** Relative to the server, and needs the same sign-in as the API. */
  artUrl?: string | null
}

export interface Shortcut {
  name: string
  path: string
  icon?: string | null
}

export interface OpenWindow {
  hwnd: number
  pid?: number | null
  process?: string | null
  title?: string | null
  icon?: string | null
}

export interface Health {
  authEnabled?: boolean | null
  activeProfileName?: string | null
  pcName?: string | null
  streamingActive?: boolean | null
  locked?: boolean | null
  signedOut?: boolean | null
  windowsUpdateSupported?: boolean | null
  broadcastSupported?: boolean | null
  tvRemoteSupported?: boolean | null
  tvInputsSupported?: boolean | null
  displays?: Display[] | null
  wolMac?: string | null
  wolBroadcastIp?: string | null
  metrics?: Metrics | null
  version?: string | null
  defaultProfileId?: string | null
  activeProfileId?: string | null
  pendingProfileId?: string | null
  pendingSwitchReason?: string | null
  profiles?: Profile[] | null
  gameFreezeSupported?: boolean | null
  frozenGame?: { name: string; heroUrl?: string | null } | null
  audioDevice?: string | null
}

export interface UpdateStatus {
  state: "idle" | "checking" | "downloading" | "installing"
  updates: { id: string; title: string; sizeMb?: number }[]
  message?: string | null
  current: number
  total: number
  rebootRequired: boolean
  lastCheckedUtc?: string | null
  error?: string | null
}

export interface TvState {
  on: boolean
  volume?: number | null
  muted?: boolean | null
}

export interface TvInput {
  id: string
  label: string
  /** The one this PC is plugged into. */
  pc: boolean
  /** On screen now. Absent from older services. */
  current?: boolean
}

export type TvCommand =
  | { action: "power"; on: boolean }
  | { action: "mute"; muted: boolean }
  | { action: "volume"; direction: "up" | "down" }
  /** Without an input, the PC's. */
  | { action: "input"; input?: string }
  | { action: "button"; button: string }

export interface Target {
  pcHost: string
  pcPort: number
  bearerToken: string
}

export type ErrorKind = "unreachable" | "unauthorized" | "password_not_set" | "error"

/** What the service answers when it has no signed-in app to pass a request to. */
export const SIGNED_OUT = "Nobody is signed in on the PC."

export class PcError extends Error {
  kind: ErrorKind
  status: number
  constructor(kind: ErrorKind, message: string, status = 0) {
    super(message)
    this.kind = kind
    this.status = status
  }
}

export const baseUrl = (pc: Target) => `http://${pc.pcHost.trim()}:${pc.pcPort}`

const passwordNotSet = () =>
  new PcError("password_not_set", "No password is set on the PC. Set one in CerberusService Setup.")

async function request(
  pc: Target,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  timeoutMs = 5000,
): Promise<any> {
  const headers: Record<string, string> = { "Cache-Control": "no-cache" }
  if (pc.bearerToken) headers.Authorization = `Bearer ${pc.bearerToken}`
  if (body !== undefined) headers["Content-Type"] = "application/json; charset=utf-8"

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let status = 0
  let text = ""
  try {
    const response = await fetch(`${baseUrl(pc)}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      allowInsecureRequest: true,
    })
    status = response.status
    text = await response.text()
  } catch (e) {
    throw new PcError("unreachable", "PC is unreachable.")
  } finally {
    clearTimeout(timer)
  }

  let data: any = null
  try {
    data = text ? JSON.parse(text) : null
  } catch (e) {
    if (status >= 200 && status < 300) throw new PcError("error", "Invalid response from CerberusService.")
  }
  if (data?.error === "password_not_set") throw passwordNotSet()
  if (status === 401) throw new PcError("unauthorized", "Sign-in required.")
  if (status === 429) {
    const wait = data?.retryAfterSeconds ? ` Try again in ${data.retryAfterSeconds}s.` : ""
    throw new PcError("error", `Too many failed attempts.${wait}`)
  }
  if (status < 200 || status >= 300) {
    throw new PcError("error", data?.error || `CerberusService returned HTTP ${status}`, status)
  }
  return data
}

export async function login(pc: Target, password: string): Promise<string> {
  try {
    const data = await request({ ...pc, bearerToken: "" }, "POST", "/api/auth/login", { password })
    return data?.token ?? ""
  } catch (e) {
    if (e instanceof PcError && e.kind === "unauthorized") throw new PcError("unauthorized", "Incorrect password.")
    throw e
  }
}

export async function fetchHealth(pc: Target, timeoutMs = 2500): Promise<Health> {
  const health: Health = await request(pc, "GET", "/api/health", undefined, timeoutMs)
  // Older services let anyone in without a password. Don't use them that way.
  if (health?.authEnabled === false) throw passwordNotSet()
  return health
}

export const fetchWindowsUpdate = (pc: Target): Promise<UpdateStatus> =>
  request(pc, "GET", "/api/windows-update", undefined, 10000)

export const post = (pc: Target, path: string, body?: unknown, timeoutMs?: number) =>
  request(pc, "POST", path, body, timeoutMs)

export const fetchTvState = (pc: Target, id: string): Promise<TvState> =>
  request(pc, "GET", `/api/displays/${encodeURIComponent(id)}`, undefined, 10000)

export const fetchTvInputs = async (pc: Target, id: string): Promise<TvInput[]> =>
  (await request(pc, "GET", `/api/displays/${encodeURIComponent(id)}/inputs`, undefined, 10000))?.inputs ?? []

export function sendTvCommand(pc: Target, id: string, command: TvCommand) {
  const { action, ...body } = command
  return post(pc, `/api/displays/${encodeURIComponent(id)}/${action}`, body, 10000)
}

export const fetchShortcuts = async (pc: Target): Promise<Shortcut[]> =>
  (await request(pc, "GET", "/api/shortcuts", undefined, 10000))?.shortcuts ?? []

export const fetchGames = async (pc: Target): Promise<Game[]> =>
  (await request(pc, "GET", "/api/games", undefined, 10000))?.games ?? []

export const fetchWindows = async (pc: Target): Promise<OpenWindow[]> =>
  (await request(pc, "GET", "/api/windows", undefined, 5000))?.windows ?? []

export const fetchUpdateStatus = (pc: Target): Promise<any> =>
  request(pc, "GET", "/api/update", undefined, 3000)

/** Art behind the PC's sign-in. The sign-in is only ever sent to the PC. */
export async function fetchImage(pc: Target, url: string): Promise<any> {
  const own = url.startsWith("/")
  const response = await fetch(own ? `${baseUrl(pc)}${url}` : url, {
    headers: own && pc.bearerToken ? { Authorization: `Bearer ${pc.bearerToken}` } : {},
    allowInsecureRequest: own,
    timeout: 20,
  })
  if (response.status !== 200) throw new PcError("error", `HTTP ${response.status}`, response.status)
  return response.data()
}
