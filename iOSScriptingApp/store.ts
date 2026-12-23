// The saved PCs, in Scripting's private storage, with sign-ins in the Keychain.
// Backups use the Cerberus app's format, so they move between the two.

import { Game } from "./api"

export interface Pc {
  id: string
  name: string
  pcHost: string
  pcPort: number
  pcMac: string
  broadcastIp: string
  wakeTimeoutSeconds: number
  knownProfiles: unknown[]
  /** The Windows computer name the PC last reported. */
  pcName: string
  bearerToken: string
  /** The IP address a host name last resolved to. A sleeping PC's name may not resolve. */
  wakeIp: string
  /** The profile picked to wake into. Empty until one is picked. */
  wakeProfileId: string
}

export interface Settings {
  servers: Pc[]
  activeId: string
  broadcastSeconds: number
  launchScreen: "last-pc" | "manage-pcs"
  keepDisplayOn: boolean
  /** Shut Down and Restart on the home screen. */
  showPower: boolean
}

export interface Tv {
  id: string
  name: string
}

const KEY = "settings"

export const isBroadcastSeconds = (value: number) => Number.isInteger(value) && value >= 3 && value <= 300

export const label = (pc: Pc) => pc.name.trim() || pc.pcName.trim() || pc.pcHost.trim() || "New PC"

export const address = (pc: Pc) => `${pc.pcHost.trim().toLowerCase()}:${pc.pcPort}`

export function createPc(): Pc {
  return {
    id: `pc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: "",
    pcHost: "",
    pcPort: 8090,
    pcMac: "",
    broadcastIp: "255.255.255.255",
    wakeTimeoutSeconds: 90,
    knownProfiles: [],
    pcName: "",
    bearerToken: "",
    wakeIp: "",
    wakeProfileId: "",
  }
}

/** Builds a valid PC from untrusted stored values. Never takes a sign-in from them. */
export function parsePc(raw: any): Pc {
  const pc = createPc()
  const text = (value: unknown, other: string) => (typeof value === "string" ? value : other)
  const port = Number(raw?.pcPort)
  const timeout = Number(raw?.wakeTimeoutSeconds)
  return {
    ...pc,
    id: text(raw?.id, "") || pc.id,
    name: text(raw?.name, ""),
    pcHost: text(raw?.pcHost, ""),
    pcPort: Number.isInteger(port) && port > 0 && port <= 65535 ? port : pc.pcPort,
    pcMac: text(raw?.pcMac, ""),
    broadcastIp: text(raw?.broadcastIp, pc.broadcastIp),
    wakeTimeoutSeconds: timeout >= 5 && timeout <= 180 ? timeout : pc.wakeTimeoutSeconds,
    knownProfiles: Array.isArray(raw?.knownProfiles) ? raw.knownProfiles : [],
    pcName: text(raw?.pcName, ""),
    wakeIp: text(raw?.wakeIp, ""),
    wakeProfileId: text(raw?.wakeProfileId, ""),
  }
}

const tokenKey = (id: string) => `token.${id}`

/** The sign-in saved for this PC, only if it is still at the same address. */
function loadToken(pc: Pc): string {
  try {
    const saved = JSON.parse(Keychain.get(tokenKey(pc.id)) ?? "null")
    return saved?.address === address(pc) ? String(saved.token) : ""
  } catch (e) {
    return ""
  }
}

export function loadSettings(): Settings {
  const saved = Storage.get<any>(KEY)
  const servers: Pc[] = (Array.isArray(saved?.servers) ? saved.servers : []).map(parsePc)
  return {
    servers: servers.map((pc) => ({ ...pc, bearerToken: loadToken(pc) })),
    activeId: servers.some((pc) => pc.id === saved?.activeId) ? saved.activeId : (servers[0]?.id ?? ""),
    broadcastSeconds: isBroadcastSeconds(saved?.broadcastSeconds) ? saved.broadcastSeconds : 10,
    launchScreen: saved?.launchScreen === "manage-pcs" ? "manage-pcs" : "last-pc",
    keepDisplayOn: saved?.keepDisplayOn === true,
    showPower: saved?.showPower !== false,
  }
}

export function saveSettings(settings: Settings, removedIds: string[] = []) {
  for (const id of removedIds) {
    Keychain.remove(tokenKey(id))
    Storage.remove(`tvs.${id}`)
    Storage.remove(`games.${id}`)
    clearCovers(id)
  }
  for (const pc of settings.servers) {
    if (pc.bearerToken) {
      Keychain.set(tokenKey(pc.id), JSON.stringify({ address: address(pc), token: pc.bearerToken }))
    } else {
      Keychain.remove(tokenKey(pc.id))
    }
  }
  const { servers, ...rest } = settings
  Storage.set(KEY, { ...rest, servers: servers.map(({ bearerToken, ...pc }) => pc) })
}

export const loadTvs = (id: string): Tv[] => Storage.get<Tv[]>(`tvs.${id}`) ?? []

export const saveTvs = (id: string, tvs: Tv[]) => Storage.set(`tvs.${id}`, tvs)

/** Sign-ins stay out of the file. */
export function serializeBackup(settings: Settings): string {
  return JSON.stringify(
    {
      type: "cerberus-client-backup",
      version: 1,
      keepDisplayOn: settings.keepDisplayOn,
      showPower: settings.showPower,
      broadcastSeconds: settings.broadcastSeconds,
      launchScreen: settings.launchScreen,
      activeServer: Math.max(0, settings.servers.findIndex((pc) => pc.id === settings.activeId)),
      servers: settings.servers.map(({ id, bearerToken, wakeIp, ...pc }) => pc),
    },
    null,
    2,
  )
}

/** Throws with a message for the user. Keeps sign-ins for PCs at the same address. */
export function parseBackup(json: string, current: Settings): Settings {
  let data: any = null
  try {
    data = JSON.parse(json)
  } catch (e) {}
  if (data?.type !== "cerberus-client-backup" || !Array.isArray(data.servers) || !data.servers.length) {
    throw new Error("This file is not a Cerberus backup.")
  }
  if (data.version !== 1) throw new Error("This backup was made by a different version of Cerberus.")
  const servers = data.servers.map((raw: any) => {
    const pc = parsePc({ ...raw, id: undefined })
    const old = current.servers.find((s) => address(s) === address(pc))
    return old ? { ...pc, bearerToken: old.bearerToken, wakeIp: old.wakeIp } : pc
  })
  return {
    servers,
    activeId: (servers[data.activeServer] ?? servers[0]).id,
    broadcastSeconds: isBroadcastSeconds(data.broadcastSeconds) ? data.broadcastSeconds : current.broadcastSeconds,
    launchScreen: data.launchScreen === "manage-pcs" ? "manage-pcs" : "last-pc",
    keepDisplayOn: data.keepDisplayOn === true,
    showPower: typeof data.showPower === "boolean" ? data.showPower : current.showPower,
  }
}

export function normalizeHost(rawHost: string, fallbackPort: number): { host: string; port: number } {
  let host = rawHost.trim().replace(/^https?:\/\//i, "").split("/")[0]
  let port = fallbackPort
  const match = host.match(/^([^:]+):(\d+)$/)
  if (match) {
    host = match[1]
    const parsed = Number(match[2])
    if (parsed > 0 && parsed <= 65535) port = parsed
  }
  return { host, port }
}

// Each PC's library and covers are kept on this iPhone, so a game can be picked
// while the PC sleeps.

export const loadGames = (id: string): Game[] => Storage.get<Game[]>(`games.${id}`) ?? []

export const saveGames = (id: string, games: Game[]) => Storage.set(`games.${id}`, games)

const coverDirectory = (pcId: string) => `${FileManager.appGroupDocumentsDirectory}/cerberus-covers/${pcId}`

/** The art link changes with the file, so a new cover gets a new name. */
export function coverPath(pcId: string, game: Game): string {
  const version = game.artUrl?.split("?v=")[1]?.replace(/\W/g, "") ?? ""
  return `${coverDirectory(pcId)}/${game.id.replace(/\W/g, "_")}-${version}.img`
}

export const hasCover = (path: string): boolean => FileManager.existsSync(path)

export async function saveCover(pcId: string, path: string, data: any) {
  await FileManager.createDirectory(coverDirectory(pcId), true)
  await FileManager.writeAsData(path, data)
}

export function clearCovers(pcId: string) {
  const directory = coverDirectory(pcId)
  if (FileManager.existsSync(directory)) FileManager.removeSync(directory)
}
