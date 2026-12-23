// Cerberus for the Scripting app: a native copy of the iOS app.

import { Navigation, Script } from "scripting"
import { Root } from "./home"
import { keepsDisplayOn, load } from "./model"

async function main() {
  try {
    console.log("Cerberus: starting")
    load()
    if (keepsDisplayOn()) Device.setWakeLockEnabled(true)
    console.log("Cerberus: opening the home screen")
    await Navigation.present({ element: <Root />, modalPresentationStyle: "fullScreen" })
    Device.setWakeLockEnabled(false)
  } catch (e: any) {
    // Without this, a failure to start shows nothing at all.
    console.error(`Cerberus: ${e?.stack || e}`)
    await Dialog.alert({ title: "Cerberus failed to start", message: String(e?.message || e) })
  }
  Script.exit()
}

// Keep this registered: without it, scripting://run/Cerberus showed a duplicate
// of the running app instead of resuming it.
Script.onResume(details => {
  console.log(`Cerberus: resumed, minimized=${details.resumeFromMinimized}`)
})

main()
