// The PC's remote input socket, as CerberusExpo/src/api/remoteInputClient.ts.

import { useEffect, useRef, useState } from "scripting"
import { activePc } from "./model"

export type InputState = "connecting" | "connected" | "disconnected"

export interface Input {
  state: InputState
  send(message: Record<string, unknown>): void
  key(vks: number[]): void
}

export function useInput(beforeClose?: (input: Input) => void): Input {
  const [state, setState] = useState<InputState>("connecting")
  const socket = useRef<any>(null)
  const open = useRef(false)

  const send = (message: Record<string, unknown>) => {
    if (open.current) socket.current?.send(JSON.stringify(message))
  }
  const key = (vks: number[]) =>
    send(vks.length > 1 ? { t: "combo", vks } : { t: "key", vk: vks[0], a: "press" })

  useEffect(() => {
    let closed = false
    let timer: any = null
    const connect = () => {
      const pc = activePc()
      if (closed || !pc?.pcHost || !pc.bearerToken) return setState("disconnected")
      setState("connecting")
      const ws = new WebSocket(`ws://${pc.pcHost}:${pc.pcPort}/api/input/ws?token=${encodeURIComponent(pc.bearerToken)}`)
      socket.current = ws
      let ended = false
      const end = () => {
        if (ended || closed) return
        ended = true
        open.current = false
        setState("disconnected")
        ws.close()
        timer = setTimeout(connect, 1500)
      }
      ws.onopen = () => {
        if (closed) return ws.close()
        open.current = true
        setState("connected")
      }
      ws.onerror = end
      ws.onclose = end
    }
    connect()
    return () => {
      beforeClose?.({ state, send, key })
      closed = true
      open.current = false
      if (timer) clearTimeout(timer)
      socket.current?.close()
    }
  }, [])

  return { state, send, key }
}
