# Development

This guide covers building Cerberus from source, running tests, exporting the web UI, generating screenshots, and working with the internal HTTP API.

## File structure

- `CerberusService/`: .NET 10 Windows tray service, HTTP server, native display and audio interop, telemetry, and WPF `SetupWindow`
- `CerberusExpo/`: Expo / React Native mobile, tablet, and web UI (exported to `CerberusService/WebUI/`)
- `CerberusService.Tests/`: unit tests (`RoomControllerTests`, `TvTests`) and console environment integration tests
- `installer/`: Inno Setup script for `CerberusServiceSetup.exe`
- `scripts/`: build scripts, dev installer, web export, RTSS OpenGL test window, and screenshot generator

## Build and test

```powershell
# Build CerberusService.exe, test executables, and run unit tests
.\scripts\build.ps1
.\scripts\build.ps1 -SkipChecks

# Build the standalone Windows installer (requires Inno Setup 6)
.\scripts\build-installer.ps1
```

For local development, double-click [scripts/dev-install.cmd](scripts/dev-install.cmd) to elevate, build `CerberusServiceSetup.exe`, install with autostart, and start the service. The build is versioned as an alpha of the checked-out commit (`build-installer.ps1 -Alpha`), so a newer published alpha updates over it. You can also run `.\build\CerberusService.exe --console` directly.

The installed layout is two processes from one executable:

- The **service** (`--service`, runs as SYSTEM) owns the port, password, power actions and Windows Update.
- The **input helper** (`--input-helper`, started by the service as SYSTEM on the physical screen) types remote mouse and keyboard input, including on the sign-in and lock screens.
- The **tray app** (no flag, one per signed-in user, not elevated) listens on a loopback port and registers it with the service over the `CerberusService.Agents` named pipe. The service forwards everything else to the app in the active console session.

Without the service installed, the executable asks for elevation and serves the network itself. The tray app keeps window state and logs in `%LOCALAPPDATA%\CerberusService\`; the password hash and token secret are in `auth.json`, readable only by administrators.

The tray app enforces a single instance per user session. The executable supports these flags:
- `--console`: mirror logs to stdout
- `--config <path>`: explicit config path (defaults to `config.json` next to the `.exe` if present, otherwise `C:\ProgramData\CerberusService\config.json`)
- `--configure [--autostart]` / `--unconfigure`: install or remove the service, firewall rule, folder permissions and all-users logon task (the executable must be under `Program Files`)
- `--apply-setup <pipe>`: used by the Setup window to save with administrator rights
- `--demo-setup`: launch the WPF Setup & Profiles window with safe demo values

## Scriptable script

`scripts/scriptable/` holds Cerberus for [Scriptable](https://scriptable.app). `Cerberus.js` does only what a page cannot (storage, requests, cover art, Wake-on-LAN), `runtime.js` connects it to the web app, and `CerberusExpo/src/shell.ts` tells the web app it is inside the script, where `isApp` makes it behave like the phone apps. Build it with `node scripts/scriptable/build.mjs`, then copy the two files in `scripts/scriptable/dist/` to Scriptable's folder. A local build is version `dev` and never updates itself.

## Scripting script

`iOSScriptingApp/` is the app rebuilt natively for [Scripting](https://scriptingapp.github.io): home screen, game library, shortcuts, windows, Windows Update, TV and remote input, Manage PCs and settings, all through the service's API. It shares no code with the app, so make changes in both. A release zips the folder into `Cerberus-*.scripting`, with the release version put in `script.json`. To try it, copy the folder's files into a `Cerberus` folder in Scripting's `scripts` folder in iCloud Drive.

To see errors, run `npx scripting-cli start` in a folder outside the repo, holding a copy of the script as `scripts/Cerberus/`, connect from the app and choose "sync files and run script". This also syncs Scripting's type definitions to `dts/`. A script that does not compile opens nothing and says nothing on the phone. In particular, Scripting rejects generic arrow functions (`<T>(…) => …`) with `SyntaxError: Unexpected token ','`, though `tsc` accepts them, so use a `function` declaration. Scripting also hands an importer the value an export had at first, so never reassign an `export let`: change the object in place. And it does not redraw a component whose props are unchanged, so one that reads shared state calls `useModel()` itself.

Liquid Glass is only for controls that float over content: the home screen's action bar and the system's toolbar. Cards use a standard material and buttons inside content use the standard styles.

Scripting has no UDP in JavaScript, and iOS refuses broadcasts to it, so `wake.ts` uses its embedded Python to send the magic packet to the PC's IP address, with the `SendWOL` shortcut as the fallback.

## Exporting the web UI and demo mode

To rebuild and sync `CerberusExpo` into `CerberusService/WebUI/`:

```bash
./scripts/export-web.sh
```

To preview the web or mobile UI with simulated hardware telemetry (`Ryzen 7 7800X3D`, `Radeon RX 9070 XT`, `32 GB DDR5`), active game hero art, and sample shortcuts and windows:
- Toggle Demo Mode (Simulated PC) in Settings
- Or open the web UI with `?demo=1` (for example `http://localhost:8090/?demo=1`, or add `&streaming=1` to preview the active streaming state)

## Testing RTSS / Afterburner OSD

Use the minimal OpenGL 3D test window ([scripts/gltest.cs](scripts/gltest.cs)) to test RTSS/Afterburner OSD toggling without launching a full game:

```powershell
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /out:build\gltest.exe scripts\gltest.cs
.\build\gltest.exe
```

## Screenshots

The script [scripts/generate_screenshots.py](scripts/generate_screenshots.py) generates the README screenshots in [docs/screenshots/](docs/screenshots/) from `?demo=1` (Playwright) and `--demo-setup` (Win32 `PrintWindow` in dark mode):

```powershell
pip install playwright pillow
playwright install chromium
python scripts/generate_screenshots.py
python scripts/generate_screenshots.py --only phone tablet streaming config
```

## Configuration and internal HTTP API

Cerberus stores runtime settings in `config.json`, created on first run with a single profile matching the current primary display and default audio device. [config.example.json](config.example.json) shows a fuller two-profile setup. Key options include `Port` (`8090`), `BearerToken`, `Profiles` (`Id`, `Name`, `IsDefault`, `Monitor`, `Audio`, `Width`, `Height`, `RefreshRate`, `Hdr`, `ConsoleEnvironmentMode`, `CloseApps`, `Integrations`), `ControllerTriggerProfileId`, `WakeGuardSeconds` (`15`), `IdleRevertMinutes` (`45`), `IdleSleepAfterRevert` (`false`), and `StreamingVirtualDisplayPatterns`, and `Displays` (network control for a display: `Id`, `Name` (as Windows reports it), `Control` (`lg`), `Host`, `MacAddress` (comma separated), `ClientKey` (set by pairing), `Input`). A profile gets that control by targeting the display in `Monitor`, and `PowerOffDisplayOnExit` turns it off when the profile is left or the PC sleeps or shuts down.

Until a password is set on the PC, every `/api` request except `GET /auth/status` answers `403 password_not_set`. After that, requests require `Authorization: Bearer <token>`, with the token from `POST /auth/login`:

| Method & Path | Description |
| --- | --- |
| `GET /` | Embedded mobile and tablet web UI |
| `GET /devices` | Connected displays, audio playback devices, and registered integrations |
| `GET /profiles` | Configured profiles, availability, and active/default profile IDs |
| `POST /profiles/{id}/activate` | Activate any profile by ID (optional `consoleEnvironmentMode`) |
| `GET /config` / `POST /config` | Read or update and save `config.json` live |
| `GET /displays/{id}` | TV state: `on`, `volume`, `muted` (displays are listed in `GET /health`, with `inProfile` for those the current profile uses; `controllable` ones accept these) |
| `POST /displays/{id}/button` | `{"button":"up"}`: press a TV remote button. One of `up`, `down`, `left`, `right`, `ok`, `back`, `home`, `exit`, `settings`, `info`, `channelup`, `channeldown`, `play`, `pause`, `stop`, `rewind`, `fastforward`, `0`–`9`. `tvRemoteSupported` in `GET /health` reports it |
| `POST /displays/{id}/power` / `volume` / `mute` / `input` | `{"on":bool}`, `{"direction":"up"\|"down"}`, `{"muted":bool}`, or no body to turn on and select the PC's input. Power-on and input answer before the TV has finished |
| `GET /health` | Status, active mode/profile, streaming state, idle seconds, and live telemetry |
| `POST /mode/living-room` / `POST /mode/office` | Switch to Living Room or Office/Default mode |
| `POST /console-environment` | Switch `ConsoleEnvironmentMode` in the current room and persist to config |
| `POST /streaming/stop` | Stop an active Sunshine/Apollo streaming session |
| `GET /windows-update` / `POST /windows-update/check` / `POST /windows-update/install` | Windows Update status, check and install |
| `POST /restart` | Restart and sign back in with `shutdown /g` |
| `POST /broadcast` | Show `message` (up to 200 characters) full screen on every display for `seconds` (3–300, default 10); `409` while locked or signed out. An exclusive fullscreen game is switched away from until the message closes |
| `POST /game/freeze` / `POST /game/resume` | Suspend the running game (the one in `GET /health`) or resume it; `frozenGame` in `GET /health` reports it. `409` when it cannot be frozen |
| `POST /lock` | Lock the workstation (`GET /health` reports `locked`) |
| `POST /sleep` / `POST /shutdown` | Switch to default profile, then sleep (S3) or shut down |
| `GET /shortcuts` / `POST /shortcuts/launch` | List or launch desktop shortcuts |
| `GET /icon?path=...` | Extract and return a shell file icon data URL |
| `GET /games` | Installed Steam games and non-Steam shortcuts, most recently played first |
| `GET /games/{id}/art` / `POST /games/{id}/launch` | A game's cached cover, or start it through `steam://rungameid` |
| `GET /windows` / `POST /windows/focus` / `POST /windows/close` / `POST /windows/task-view` | List, focus, close windows, or open Task View (`Win+Tab`) |
| `POST /osd` | Set or toggle the RTSS/Afterburner On-Screen Display |
