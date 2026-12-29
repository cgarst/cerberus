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

## Scripting script

`iOSScriptingApp/` is the app rebuilt natively for [Scripting](https://scriptingapp.github.io): home screen, game library, shortcuts, windows, TV and remote input, Manage PCs and settings, all through the service's API. It shares no code with the app, so make changes in both. A release zips the folder into `Cerberus-*.scripting`, with the release version put in `script.json`. To try it, copy the folder's files into a `Cerberus` folder in Scripting's `scripts` folder in iCloud Drive.

To see errors, run `npx scripting-cli start` in a folder outside the repo, holding a copy of the script as `scripts/Cerberus/`, connect from the app and choose "sync files and run script". This also syncs Scripting's type definitions to `dts/`. A script that does not compile opens nothing and says nothing on the phone. In particular, Scripting rejects generic arrow functions (`<T>(…) => …`) with `SyntaxError: Unexpected token ','`, though `tsc` accepts them, so use a `function` declaration. Scripting also hands an importer the value an export had at first, so never reassign an `export let`: change the object in place. And it does not redraw a component whose props are unchanged, so one that reads shared state calls `useModel()` itself.

Liquid Glass is only for controls that float over content: the home screen's action bar and the system's toolbar. Cards use a standard material and buttons inside content use the standard styles.

Scripting has no UDP in JavaScript, and iOS refuses broadcasts to it, so `wake.ts` uses its embedded Python to send the magic packet to the PC's IP address.

## Settings only in config.json

The setup screens leave these out.

| Setting | What it does |
| --- | --- |
| `VerifyRetryCount` | Extra attempts when a display or audio switch does not verify. |
| `ControllerPollIntervalMs` | How often the controller trigger checks. |
| `LogDirectory` | Log folder, relative to the config file. |
| `StreamingVirtualDisplayPatterns` | Names of virtual displays. Matching displays are also left out of setup. |
| `StreamingServiceNames`, `StreamingProcessNames` | How a GameStream host is found (Windows). |
| `XboxReceiverDevicePrefixes` | Hardware IDs that count for the controller trigger (Windows). |
| `HueSyncPath` | Where Hue Sync is installed (Windows). |
| `LivingRoomDesktopColor`, `LivingRoomDesktopColorEnabled` | Plain desktop colour for the console environment (Windows). |
| `SteamCloseMode` | `exit-bigpicture` (default), `shutdown` to exit Steam (Windows), `exit-steam` (Linux) or `none` to close nothing. |
| `Integrations.steam.closeMode` | Overrides `SteamCloseMode`. |
| `Integrations.<steam, huesync or appLauncher>.enabled` | `false` turns that integration off. |
| `Integrations.gameMode.turnHdrOffOnExit` | Turns HDR off as Game Mode stops (Linux). |
| `Integrations.gameMode.streamScreen` | The unused port that streams use (Linux). |

## Linux service (in progress)

`CerberusService.Linux/` compiles the portable sources from `CerberusService/` with Linux replacements for the rest. It has sign-in, the web UI, profiles, the Steam game library and launching, TV control, sleep, shutdown, restart and lock, display and audio switching, Steam Game Mode, CPU, memory and AMD GPU readings, the running game and freezing it, frame rate, remote mouse and keyboard (through `/dev/uinput`, typing as on a US keyboard), the desktop window list (through KWin scripting; in Game Mode it lists the games Steam is running, which can be closed but not yet focused, and Task View presses Shift+Tab for the Steam overlay), and desktop shortcuts (`.desktop` files). In Game Mode, frame rates come from the log of Steam's performance overlay (`mangoapp`), which the service turns on while a game runs, so games need no setup. On the desktop, the game has to load MangoHud (`mangohud %command%` in its Steam launch options). Both use the log settings that the installer adds. On the desktop, a game started without Steam is found by its window: a fullscreen one whose desktop entry, if it has one with categories, lists `Game`. It stays the running game while it has a window, and one only ever played in a window is not noticed. Operating system calls used by shared code go through `HostPlatform`, which each project defines.

Export the web UI first (below), then publish and install for the current user. This needs the .NET 10 SDK, for example from the `mcr.microsoft.com/dotnet/sdk:10.0` container:

```bash
dotnet publish CerberusService.Linux -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true -o build/linux
./scripts/install-linux.sh
```

A profile with `"gameMode": {"enabled": true}` in its `Integrations` switches to Game Mode on that profile's monitor. It writes `~/.config/environment.d/zz-cerberus-gamescope.conf`, and switching sessions closes desktop programs. The profile's resolution and refresh rate go into `~/.config/gamescope/modes.cfg` as that display's saved mode, so a change made in Steam's display settings lasts until Cerberus next switches to the profile. The installer also has Game Mode turn HDR off as it stops, so that it does not wash out the desktop; `"gameMode": {"turnHdrOffOnExit": false}` under the top-level `Integrations` disables that. To keep games running when Game Mode changes screen, run `sudo ./scripts/allow-screen-moves.sh` once. Switching between two Game Mode profiles then moves the running session: gamescope only picks a screen again when screens come and go, so the service forces the others to look unplugged until Game Mode stops. A monitor in standby is moved to once it wakes, for up to ten minutes. Without the permission, Game Mode is restarted on the new screen. The same file names the screen of the active profile after a switch or a service start, so that Game Mode entered without Cerberus starts there. The service also follows Game Mode being entered or left without it: it takes up the Game Mode profile for the screen in use, or returns to the default profile. Clients ask before any profile switch that would close a running game (`closesGame` in `/api/health`), and offer a Game Mode profile for the same screen if one would keep the game (`keepGameProfileId`). On Linux the controller trigger counts any physical controller (USB, wireless adapter or Bluetooth), and ignores one that connects while a game is running. A game launch is held until the Steam of the current session has finished starting, for up to three minutes, so that one sent just after a boot or a session switch is not lost. The service runs as a systemd user service from login. Its config is `~/.config/cerberus/config.json`, and `journalctl --user -u cerberus` shows its log.

To stream a running Game Mode through [punktfunk](https://docs.punktfunk.unom.io) without restarting it, run `./scripts/install-punktfunk-stream.sh` as yourself (it asks for `sudo`), after `allow-screen-moves.sh`. It needs `punktfunk-gamescope` and an unused DisplayPort, DP-1 unless another is named. While a stream runs, Game Mode moves to a virtual HDR screen on that port with the client's resolution and refresh rate, and moves back when the stream ends. A root helper (`cerberus-virtual-screen.py`, on a socket only your user can open) describes the screen; it takes only a width, height and refresh rate. punktfunk's `stream.started` and `stream.stopped` hooks tell the service when to move. To keep the session, the service puts a directory where punktfunk would write the file that idles Game Mode, which makes punktfunk 0.49 attach to the running session while still offering HDR. That is not a supported punktfunk setting: after a punktfunk update, try a stream with no game running. The wrapper also starts gamescope with `--force-composition`, which stops a flash as the cursor hides; Steam turns that off again, so the service turns it back on. Two streams at once share the screen of the later one. Close Stream in the app, and any profile switch made through Cerberus, ends every stream through punktfunk's management API.

PC Setup also chooses which gamescope Game Mode runs in, where `punktfunk-gamescope` is installed: the choice adds or removes `~/.config/gamescope-session-plus/sessions.d/ogui-steam` and its wrapper, and applies when Game Mode next starts. The rest of the streaming setup stays as the script left it.

`scripts/cerberus-nested-desktop.sh` runs a Plasma desktop inside Game Mode, so that using the desktop needs no session switch. It starts Bazzite's `steamos-nested-desktop` at the screen's size and resizes it when the screen changes. PC Setup installs and uninstalls it where Bazzite's launcher is present: the scripts in `~/.local/lib/cerberus/`, a menu entry, a Steam title at Native resolution, and `scripts/cerberus-return-to-gaming.sh` behind the desktop's Return to Gaming Mode icon, which logs out of the nested desktop and switches session elsewhere. The service rewrites an installed copy from its own as it starts. Adding the title at Native and removing it use Steam's remote debugging, which Decky turns on; without it, Steam is asked to add the title, and setting the resolution and removing it are done by hand. When Plasma quits, the wrapper ends the programs it left behind, which would otherwise hold the title open. KWin draws it at 60 Hz: its X11 window mode has that rate fixed, and its Wayland mode needs protocols gamescope does not offer. The desktop has its own D-Bus; only `podman` is given the login's, so that distrobox shortcuts can start their containers.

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
| `GET /displays/{id}/inputs` | The TV's external inputs: `inputs` of `id`, `label`, `pc` for the one this PC is plugged into, and `current` for the one on screen (never set for a TV paired without permission to read it). A TV that is off the network gives the last list read, or only the PC's input. `tvInputsSupported` in `GET /health` reports it |
| `POST /displays/{id}/button` | `{"button":"up"}`: press a TV remote button. One of `up`, `down`, `left`, `right`, `ok`, `back`, `home`, `exit`, `settings`, `info`, `channelup`, `channeldown`, `play`, `pause`, `stop`, `rewind`, `fastforward`, `0`–`9`. `tvRemoteSupported` in `GET /health` reports it |
| `POST /displays/{id}/power` / `volume` / `mute` / `input` | `{"on":bool}`, `{"direction":"up"\|"down"}`, `{"muted":bool}`, `{"input":"HDMI_2"}` or no body for the PC's input (both turn the TV on first). Power-on and input answer before the TV has finished |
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
