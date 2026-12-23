// The TV remote, as CerberusExpo/app/tv.tsx.

import { Button, Color, HStack, Image, ScrollView, Spacer, Text, useEffect, useState, VStack } from "scripting"
import { fetchHealth, fetchTvInputs, fetchTvState, sendTvCommand, TvCommand, TvInput, TvState } from "./api"
import { getPc } from "./model"
import { label } from "./store"
import { Card, Colors, backdrop, haptic, useArrival } from "./ui"

const POLL_MS = 5000

function Key({ icon, text, caption, color, disabled, onPress }: {
  icon?: string
  text?: string
  caption?: string
  color?: Color
  disabled: boolean
  onPress: () => void
}) {
  return (
    <Button
      buttonStyle="bordered"
      buttonBorderShape={{ roundedRectangleRadius: 12 }}
      disabled={disabled}
      action={() => {
        haptic()
        onPress()
      }}
    >
      <VStack spacing={3} frame={{ maxWidth: "infinity", minHeight: 46 }}>
        {icon ? <Image systemName={icon} font="title3" foregroundStyle={color ?? Colors.text} /> : null}
        {text ? <Text font="headline" foregroundStyle={Colors.textBright}>{text}</Text> : null}
        {caption ? <Text font="caption2" foregroundStyle={Colors.secondary}>{caption}</Text> : null}
      </VStack>
    </Button>
  )
}

const Gap = () => <VStack frame={{ maxWidth: "infinity" }}><Spacer /></VStack>

export function TvScreen({ pcId, tvId, name }: { pcId: string; tvId: string; name: string }) {
  const arrive = useArrival()
  // Undefined until first read.
  const [state, setState] = useState<TvState | undefined>(undefined)
  // False for a PC whose Cerberus has no remote buttons.
  const [buttonsSupported, setButtonsSupported] = useState(true)
  const [readError, setReadError] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [numbers, setNumbers] = useState(false)
  // False for a PC whose Cerberus can only select its own input.
  const [inputsSupported, setInputsSupported] = useState(true)
  const [sources, setSources] = useState(false)
  // Undefined while being read.
  const [inputs, setInputs] = useState<TvInput[] | undefined>(undefined)

  let reading = false
  async function refresh() {
    const pc = getPc(pcId)
    if (!pc || reading) return
    reading = true
    try {
      const health = await fetchHealth(pc)
      setButtonsSupported(Boolean(health.tvRemoteSupported))
      setInputsSupported(Boolean(health.tvInputsSupported))
      setState(await fetchTvState(pc, tvId))
      setReadError(null)
    } catch (e: any) {
      setState(undefined)
      setReadError(String(e?.message || e))
    } finally {
      reading = false
    }
  }

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, POLL_MS)
    return () => clearInterval(timer)
  }, [])

  async function send(command: TvCommand) {
    const pc = getPc(pcId)
    if (!pc) return
    try {
      await sendTvCommand(pc, tvId, command)
      setSendError(null)
    } catch (e: any) {
      setSendError(String(e?.message || e))
    }
    // Power and input changes finish later; the poll picks them up.
    if (command.action !== "button") refresh()
  }
  const press = (button: string) => send({ action: "button", button })

  async function toggleSources() {
    const pc = getPc(pcId)
    setSources(!sources)
    if (sources || !inputsSupported || !pc) return
    setInputs(undefined)
    try {
      setInputs(await fetchTvInputs(pc, tvId))
      setSendError(null)
    } catch (e: any) {
      setSources(false)
      setSendError(String(e?.message || e))
    }
  }
  function selectInput(input?: string) {
    setSources(false)
    send({ action: "input", input })
  }
  const source = (title: string, isPc: boolean, input?: string, current?: boolean) => (
    <Button
      buttonStyle="bordered"
      buttonBorderShape={{ roundedRectangleRadius: 12 }}
      action={() => {
        haptic()
        selectInput(input)
      }}
    >
      <HStack frame={{ maxWidth: "infinity", minHeight: 36 }}>
        <Text font="headline" foregroundStyle={Colors.textBright}>{title}</Text>
        {current ? <Image systemName="checkmark" foregroundStyle={Colors.green} /> : null}
        <Spacer />
        {isPc ? <Text font="caption2" foregroundStyle={Colors.secondary}>PC Input</Text> : null}
      </HStack>
    </Button>
  )

  const reachable = state !== undefined
  const on = Boolean(state?.on)
  const noNav = !on || !buttonsSupported
  const status =
    readError ??
    (state === undefined
      ? "Checking…"
      : !state.on
        ? "Off"
        : ["On", state.volume != null ? `Volume ${state.volume}` : null, state.muted ? "Muted" : null]
            .filter(Boolean)
            .join(" · "))
  const pc = getPc(pcId)
  const nav = (icon: string, button: string) => (
    <Key icon={icon} disabled={noNav} onPress={() => press(button)} />
  )
  const named = (icon: string, caption: string, button: string) => (
    <Key icon={icon} caption={caption} disabled={noNav} onPress={() => press(button)} />
  )

  return (
    <ScrollView onAppear={arrive} navigationTitle={name || "TV Remote"} navigationBarTitleDisplayMode="inline" background={backdrop()}>
      <VStack alignment="leading" spacing={12} padding={14}>
        <VStack alignment="leading">
          <Text font="caption" foregroundStyle={Colors.secondary}>{status}</Text>
          {pc ? <Text font="caption" foregroundStyle={Colors.secondary}>via {label(pc)}</Text> : null}
          {sendError ? <Text font="caption" foregroundStyle={Colors.red}>{sendError}</Text> : null}
          {reachable && !buttonsSupported ? (
            <Text font="caption" foregroundStyle={Colors.secondary}>
              Update Cerberus on this PC to use the navigation buttons.
            </Text>
          ) : null}
        </VStack>

        <Card>
          <HStack>
            <Key icon="power" caption={on ? "Off" : "On"} color={on ? Colors.red : Colors.green}
              disabled={!reachable} onPress={() => send({ action: "power", on: !on })} />
            <Key icon="rectangle.on.rectangle" caption="Source" disabled={!reachable}
              onPress={toggleSources} />
            {named("gearshape", "Settings", "settings")}
          </HStack>
          {sources ? (
            <VStack>
              {!inputsSupported ? (
                <VStack>
                  {source("PC Input", false)}
                  <Text font="caption" foregroundStyle={Colors.secondary}>Update Cerberus on this PC to list every input.</Text>
                </VStack>
              ) : inputs === undefined ? (
                <Text font="caption" foregroundStyle={Colors.secondary}>Reading inputs…</Text>
              ) : (
                inputs.map((i) => source(i.label, i.pc, i.id, i.current))
              )}
            </VStack>
          ) : null}
          <HStack><Gap />{nav("chevron.up", "up")}<Gap /></HStack>
          <HStack>
            {nav("chevron.left", "left")}
            <Key text="OK" disabled={noNav} onPress={() => press("ok")} />
            {nav("chevron.right", "right")}
          </HStack>
          <HStack><Gap />{nav("chevron.down", "down")}<Gap /></HStack>
          <HStack>
            {named("arrow.uturn.backward", "Back", "back")}
            {named("house", "Home", "home")}
            {named("xmark", "Exit", "exit")}
          </HStack>
          <HStack>
            <Key icon="speaker.wave.1" caption="Vol −" disabled={!on}
              onPress={() => send({ action: "volume", direction: "down" })} />
            <Key icon={state?.muted ? "speaker.wave.3" : "speaker.slash"} caption={state?.muted ? "Unmute" : "Mute"}
              disabled={!on} onPress={() => send({ action: "mute", muted: !state?.muted })} />
            <Key icon="speaker.wave.3" caption="Vol +" disabled={!on}
              onPress={() => send({ action: "volume", direction: "up" })} />
          </HStack>
          <HStack>
            {named("minus", "CH −", "channeldown")}
            {named("info.circle", "Info", "info")}
            {named("plus", "CH +", "channelup")}
          </HStack>
          <HStack>
            {nav("backward.fill", "rewind")}
            {nav("play.fill", "play")}
            {nav("pause.fill", "pause")}
            {nav("stop.fill", "stop")}
            {nav("forward.fill", "fastforward")}
          </HStack>
          <Button title={numbers ? "Hide numbers" : "Numbers"} frame={{ maxWidth: "infinity" }}
            action={() => {
              haptic()
              setNumbers(!numbers)
            }} />
          {numbers ? (
            <VStack>
              {[["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["", "0", ""]].map((row) => (
                <HStack>
                  {row.map((n) =>
                    n ? <Key text={n} disabled={noNav} onPress={() => press(n)} /> : <Gap />)}
                </HStack>
              ))}
            </VStack>
          ) : null}
        </Card>
      </VStack>
    </ScrollView>
  )
}
