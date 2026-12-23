// Game library, shortcuts, open windows and Windows Update, as the app's screens
// of the same names.

import {
  Button, GeometryReader, HStack, Image, LazyVGrid, Navigation, Picker, ScrollView, Spacer, Text,
  TextField, useEffect, useState, VStack,
} from "scripting"
import { fetchWindowsUpdate, OpenWindow, post, UpdateStatus } from "./api"
import { activePc, useModel } from "./model"
import { action, launchGame, perform, refreshAll, refreshWindows, session } from "./session"
import { Card, Colors, Cover, Icon, Tile, backdrop, haptic, useArrival } from "./ui"

const SORT_KEY = "gameSort"

function Empty({ text }: { text: string }) {
  return (
    <Text foregroundStyle={Colors.secondary} frame={{ maxWidth: "infinity" }} padding={30}>{text}</Text>
  )
}

function Filter({ value, onChanged }: { value: string; onChanged: (value: string) => void }) {
  return (
    <TextField title="Filter" prompt="Filter by name" value={value} onChanged={onChanged}
      textFieldStyle="roundedBorder" autocorrectionDisabled textInputAutocapitalization="never" />
  )
}

export function GamesScreen() {
  const arrive = useArrival()
  useModel()
  const dismiss = Navigation.useDismiss()
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<string>(Storage.get<string>(SORT_KEY) ?? "recent")
  const pc = activePc()
  if (!pc) return <Empty text="No PC" />

  const query = search.trim().toLowerCase()
  const matches = query ? session.games.filter((g) => g.name.toLowerCase().includes(query)) : session.games
  // The server already lists games most recently played first.
  const games = sort === "name"
    ? [...matches].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    : matches

  return (
    <GeometryReader onAppear={arrive} navigationTitle="Game Launcher" navigationBarTitleDisplayMode="inline" background={backdrop()}>
      {(proxy) => {
        const space = proxy.size.width - 28
        const columns = Math.max(3, Math.floor((space + 8) / 128))
        const width = Math.floor((space - 8 * (columns - 1)) / columns)
        return (
          <ScrollView refreshable={refreshAll}>
            <VStack spacing={10} padding={14}>
              <Filter value={search} onChanged={setSearch} />
              <Picker title="Sort" pickerStyle="segmented" value={sort} onChanged={(next: string) => {
                if (next !== sort) haptic()
                setSort(next)
                Storage.set(SORT_KEY, next)
              }}>
                <Text tag="recent">Recent</Text>
                <Text tag="name">A–Z</Text>
              </Picker>
              {games.length ? (
                <LazyVGrid spacing={8} columns={Array.from({ length: columns }, () => ({ size: width }))}>
                  {games.map((game) => (
                    <Cover key={game.id} pcId={pc.id} game={game} width={width} disabled={session.busy}
                      action={() => {
                        const wakes = !session.online || session.waking
                        launchGame(game)
                        // The home screen shows the wake's progress and its cancel button.
                        if (wakes) dismiss()
                      }} />
                  ))}
                </LazyVGrid>
              ) : <Empty text={session.games.length ? "No matching games" : session.online ? "No installed Steam games found" : "PC offline"} />}
            </VStack>
          </ScrollView>
        )
      }}
    </GeometryReader>
  )
}

export function ShortcutsScreen() {
  const arrive = useArrival()
  useModel()
  const [search, setSearch] = useState("")
  const query = search.trim().toLowerCase()
  const shown = session.shortcuts.filter((s) => s.name.toLowerCase().includes(query))
  return (
    <ScrollView onAppear={arrive} navigationTitle="Shortcuts" navigationBarTitleDisplayMode="inline" background={backdrop()}
      refreshable={refreshAll}>
      <VStack spacing={8} padding={14}>
        <Filter value={search} onChanged={setSearch} />
        {!session.online ? <Empty text="PC offline" />
          : !shown.length ? <Empty text={session.shortcuts.length ? "No matching shortcuts" : "No desktop shortcuts found"} />
          : shown.map((shortcut) => (
            <Button key={shortcut.path} buttonStyle="bordered" buttonBorderShape={{ roundedRectangleRadius: 14 }}
              disabled={session.busy} action={() => {
                haptic("medium")
                action("/api/shortcuts/launch", { path: shortcut.path }, true)
              }}>
              <HStack spacing={10} frame={{ maxWidth: "infinity", minHeight: 32 }}>
                <Icon data={shortcut.icon} fallback="play.circle" />
                <Text lineLimit={1} foregroundStyle={Colors.textBright}>{shortcut.name}</Text>
                <Spacer />
                <Image systemName="play.fill" foregroundStyle={Colors.green} />
              </HStack>
            </Button>
          ))}
      </VStack>
    </ScrollView>
  )
}

const processLabel = (w: OpenWindow) => (w.process ? `${w.process}.exe` : w.pid != null ? `PID ${w.pid}` : "")

export function WindowsScreen() {
  const arrive = useArrival()
  useModel()
  useEffect(() => {
    refreshWindows()
  }, [])
  return (
    <ScrollView onAppear={arrive} navigationTitle="Windows" navigationBarTitleDisplayMode="inline" background={backdrop()}
      refreshable={refreshAll}>
      <VStack spacing={8} padding={14}>
        {session.online ? (
          <HStack spacing={8}>
            <Tile title="Task View" icon="square.on.square" disabled={session.busy}
              action={() => action("/api/windows/task-view", {}, true)} />
            <Tile title="Close All" feel="warning" icon="xmark.circle" color={Colors.red}
              disabled={session.busy || !session.windows.length}
              action={() => action("/api/windows/close", { all: true }, true)} />
          </HStack>
        ) : null}
        {!session.online ? <Empty text="PC offline" />
          : !session.windows.length ? <Empty text="No open windows" />
          : session.windows.map((win) => (
            <Card key={win.hwnd}>
              <HStack spacing={10}>
                <Icon data={win.icon} fallback="macwindow" />
                <VStack alignment="leading">
                  <Text lineLimit={1} foregroundStyle={Colors.textBright}>{win.title || "(untitled)"}</Text>
                  <Text font="caption" lineLimit={1} foregroundStyle={Colors.secondary}>{processLabel(win)}</Text>
                </VStack>
                <Spacer />
                <Button title="Focus" tint={Colors.blue} disabled={session.busy}
                  action={() => {
                    haptic()
                    action("/api/windows/focus", { hwnd: win.hwnd }, true)
                  }} />
                <Button title="Close" tint={Colors.red} disabled={session.busy}
                  action={() => {
                    haptic("warning")
                    action("/api/windows/close", { hwnd: win.hwnd }, true)
                  }} />
              </HStack>
            </Card>
          ))}
      </VStack>
    </ScrollView>
  )
}

export function UpdatesScreen() {
  const arrive = useArrival()
  useModel()
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function read() {
    const pc = activePc()
    if (!pc || !session.online) return
    try {
      setStatus(await fetchWindowsUpdate(pc))
      setError(null)
    } catch (e: any) {
      setError(String(e?.message || e))
    }
  }
  async function send(path: string) {
    await perform((pc) => post(pc, path))
    await read()
  }

  const working = Boolean(status && status.state !== "idle")
  useEffect(() => {
    read()
    const timer = setInterval(read, 3000)
    return () => clearInterval(timer)
  }, [])

  const count = status?.updates.length ?? 0
  const headline = !session.online ? "PC is offline"
    : !status ? "Loading…"
    : status.state === "checking" ? "Checking for updates…"
    : working ? (status.total
      ? `${status.state === "installing" ? "Installing" : "Downloading"} ${status.current} of ${status.total}…`
      : "Checking for updates…")
    : status.rebootRequired ? "Restart required"
    : count ? `${count} update${count === 1 ? "" : "s"} available`
    : status.lastCheckedUtc ? "Up to date" : "Not checked yet"
  const off = !session.online || working

  return (
    <ScrollView onAppear={arrive} navigationTitle="Windows Update" navigationBarTitleDisplayMode="inline" background={backdrop()}>
      <VStack spacing={10} padding={14}>
        <Card>
          <Text font="headline" foregroundStyle={Colors.textBright}>{headline}</Text>
          {status?.lastCheckedUtc ? (
            <Text font="caption" foregroundStyle={Colors.secondary}>
              Last checked {new Date(status.lastCheckedUtc).toLocaleString()}
            </Text>
          ) : null}
          {status?.message ? <Text font="caption" foregroundStyle={Colors.secondary}>{status.message}</Text> : null}
          {error || status?.error ? <Text font="caption" foregroundStyle={Colors.red}>{error || status?.error || ""}</Text> : null}
        </Card>
        <HStack spacing={8}>
          <Tile title="CHECK" icon="magnifyingglass" disabled={off} action={() => send("/api/windows-update/check")} />
          <Tile title="INSTALL" icon="arrow.down.circle" disabled={off || !count}
            action={() => send("/api/windows-update/install")} />
          <Tile title="RESTART" feel="warning" icon="arrow.clockwise" color={Colors.orange} disabled={off} action={async () => {
            const yes = await Dialog.confirm({
              title: "Restart PC?",
              message: "Unsaved work may stop the restart. Cerberus comes back only after Windows signs you in.",
              confirmLabel: "Restart Now",
            })
            if (yes) send("/api/restart")
          }} />
        </HStack>
        {(status?.updates ?? []).map((update) => (
          <Card key={update.id}>
            <Text foregroundStyle={Colors.textBright}>{update.title}</Text>
            {update.sizeMb != null
              ? <Text font="caption" foregroundStyle={Colors.secondary}>Up to {update.sizeMb} MB</Text>
              : null}
          </Card>
        ))}
      </VStack>
    </ScrollView>
  )
}
