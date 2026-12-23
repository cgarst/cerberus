// Asking the user.

import { login } from "./api"
import { refresh, updatePc } from "./model"
import { label, Pc } from "./store"

export async function notify(title: string, message: string) {
  await Dialog.alert({ title, message })
}

export async function signIn(pc: Pc) {
  const password = await Dialog.prompt({
    title: `Sign in to ${label(pc)}`,
    message: "Enter the Cerberus password.",
    obscureText: true,
    confirmLabel: "Sign In",
  })
  if (!password) return
  try {
    updatePc(pc.id, { bearerToken: await login(pc, password) })
    refresh()
  } catch (e: any) {
    await notify("Sign-in failed", String(e?.message || e))
  }
}
