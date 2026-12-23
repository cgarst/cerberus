<p align="center">
  <img src="docs/logo.png" alt="Cerberus logo" width="120" />
</p>

<h1 align="center">Cerberus</h1>

<p align="center">
  <a href="https://github.com/cgarst/cerberus/releases"><img src="https://img.shields.io/github/v/release/cgarst/cerberus?include_prereleases&label=release" alt="Release" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20%7C%20Android%20%7C%20iOS%20%7C%20Web-0078d4" alt="Platform" />
  <img src="https://img.shields.io/badge/.NET-10.0-512bd4" alt="Runtime" />
  <img src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white" alt="Expo" />
</p>

Cerberus is a remote that simplifies using a Windows gaming PC across multiple screens for a more console-like experience. It is primarily designed for advanced setups where displays from multiple rooms are plugged into the GPU, but also provides general remote control and monitoring functionality for single-room setups. Acting as a profile switcher and hardware dashboard, it lets you monitor live CPU, GPU, and FPS telemetry, toggle the RivaTuner Statistics Server (RTSS) On-Screen Display (OSD), launch games, manage open windows, and wake or sleep your PC from your phone or tablet without touching a keyboard or mouse.

Profiles work across any setup. Switch monitors, TVs, resolution, refresh rate, HDR, audio output, Steam Big Picture, and desktop cleanup modes between rooms, or toggle display presets on a single monitor. When you power on an Xbox controller, Cerberus can also trigger a profile switch. While you stream with Sunshine or Apollo, Cerberus detects active virtual-display sessions, triggers a profile you tailor to it, and lets you end a stream remotely.

<p align="center">
  <img src="docs/screenshots/phone-idle.png" alt="Cerberus Phone Ready State" width="245" />
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/phone-home.png" alt="Cerberus Phone Living Room Active" width="245" />
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/tablet-dashboard.png" alt="Cerberus Tablet & Desktop Experience" width="510" />
</p>

---

## Download

Cerberus is currently in **alpha** (pre-release):

- **[Releases](https://github.com/cgarst/cerberus/releases)** — automated alpha builds from `master`, plus beta and stable releases

Each release includes:

Required PC service:
- **Windows**: `CerberusServiceSetup-*-win-x64.exe` (recommended installer) and `CerberusService-*-win-x64.exe` (standalone executable)

Optional mobile apps (can alternatively use web UI):
- **Android**: `Cerberus-*-android.apk` (also available via [Obtainium](https://obtainium.imranr.dev/): [add to Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/cgarst/cerberus) and enable **Include prereleases**)
- **iOS**: `Cerberus-*-ios-unsigned.ipa` (also available via the [SideStore / AltStore source](https://raw.githubusercontent.com/cgarst/cerberus/altstore/source.json))
- **iPhone without installing the app**: `Cerberus-*-scriptable.js`, for [Scriptable](https://scriptable.app) (see below)
- **iPhone without installing the app**: `Cerberus-*.scripting`, for [Scripting](https://scriptingapp.github.io) (see below)

---

## Cerberus in Scriptable

[Scriptable](https://scriptable.app) can run Cerberus on an iPhone without the app, with the same screens: **Manage PCs**, each PC's home screen, the game library, remote input and the TV remote. It keeps game lists and cover art on the iPhone, so you can pick a game while the PC is asleep and have Cerberus wake it and start it. **Settings** has a choice of start screen. The keyboard is drawn sideways while the iPhone is in portrait, so turn the phone to type (turning on iOS's Portrait Orientation Lock keeps it that way). Haptics and **Keep Display On** are only in the app.

1. Make a shortcut named `SendWOL` that sends a Wake-on-LAN packet to the MAC address given as **Shortcut Input**, such as with [WebSSH](https://webssh.net)'s **Send Wake-on-LAN Packet** action.
2. Save `Cerberus-*-scriptable.js` from [Releases](https://github.com/cgarst/cerberus/releases) into Scriptable's folder in iCloud Drive as `Cerberus.js`.
3. Run it. It downloads its screens from the same release channel. Add PCs with the gear button, or save a backup exported from the app's settings into the folder as `cerberus-pcs.json`.

**Widgets:** add a Scriptable widget to the Home Screen or Lock Screen, edit it, and choose this script.

- **Status** (default for small and Lock Screen widgets): whether the PC is awake, its profile and the running game. Tap to open that PC.
- **Games** (default for medium and large widgets): the most recently played games. Tap a cover to start it, waking the PC first if needed.

Set the widget's **Parameter** to `status` or `games` to choose, to a PC's name to pick a PC, or both as in `games:Office`. Leave **When Interacting** at its default. iOS decides how often widgets refresh, so a status can be many minutes old, and a PC shows as unreachable when the iPhone is away from its network.

**Shortcuts and Siri:** make a shortcut with Scriptable's **Run Script** action, choose this script, and set **Parameter** to a command. Name the shortcut what you want to say to Siri, or add it to the Action button.

| Parameter | What it does |
| --- | --- |
| `status` | Says whether the PC is awake, its profile and the running game |
| `wake`, `sleep`, `shut down`, `lock` | Powers or locks the PC |
| `switch to Living Room` | Switches profile |
| `play Hades` | Starts a game |
| `Office: sleep` | Any command, for the PC named Office |

The answer is the action's output, and Siri reads it out. When a command needs to wake the PC, Scriptable opens to do it, so unlock the iPhone.

Each PC needs to be opened once while awake before its covers appear. The script checks for a newer release when it opens and asks before installing it. Updates run code with access to your PC sign-ins, which the script keeps in the iOS Keychain. PCs on an older Cerberus release may lack some of the features the screens offer.

---

## Cerberus in Scripting

[Scripting](https://scriptingapp.github.io) can also run Cerberus on an iPhone without the app. It is the app rebuilt with native iOS screens: **Manage PCs**, each PC's home screen, the game library, remote input and the TV remote, with haptics and **Keep Display On**. It has no widgets or Siri commands; use Scriptable for those.

1. Download `Cerberus-*.scripting` from [Releases](https://github.com/cgarst/cerberus/releases) and open it in Scripting to import it.
2. Run it and add your PC in **Settings**, or restore a backup file exported from the app.

To wake a PC, the script sends the Wake-on-LAN packet to the PC's IP address, and iOS asks to let Scripting find devices on your local network. If that does not wake your PC, make the `SendWOL` shortcut described under Scriptable and turn on **Use the SendWOL Shortcut** in the PC's settings.

The script does not update itself: import a newer release to update it.

---

## Console environment modes

Three modes are provided to provide a more console-like environment to run before a launch command such as Steam Big Picture mode:

| Mode | Behavior |
| --- | --- |
| Virtual Desktop | Switches to a clean virtual desktop when activated and restores your previous desktop when you switch back |
| Xbox Mode | Opens the Windows Xbox Fullscreen Experience (`Win+F11`) and exits it when you switch back |
| Minimize All | Minimizes open desktop windows when activated |
| Off | Leaves desktop windows untouched |

---

## TV control (LG)

Cerberus can power an LG webOS TV on and off, change its volume, and switch it to the input your PC is plugged into. It wakes the TV with Wake-on-LAN and controls it over your local network.

1. On the TV, allow it to be turned on over the network (usually **General → Devices → External Devices → TV On With Mobile**), and give it a fixed IP address in your router.
2. With the TV on, open **Setup → Displays**, choose the TV, set **Network Control** to **LG webOS TV**, enter its IP address, select **Pair**, and accept the prompt on the TV. Choose your PC's HDMI input, then **Save Config**.
3. Any room profile that targets that display now turns the TV on and selects your PC's input. Turn on **Turn it off when leaving this profile or powering down** to have it switch off again, including when the PC sleeps or shuts down from that profile, even if it is your default. Restarting from the web or mobile UI leaves the default profile's TV on.

The web and mobile UI list the displays the current profile uses, with power, input, volume and mute buttons on the TV. These go through the PC, so they work only while it is awake. When the TV's audio goes to a soundbar, volume steps up and down through the soundbar.

The mobile app also has a full TV remote. Under **Manage PCs**, **TVs** lists every paired TV on your PCs, whether or not the current profile uses it. Tap one for arrows, **OK**, **Back**, **Home**, **Settings**, volume, channel, playback and number buttons. If you paired the TV before the remote was added, pair it again to use the navigation buttons. The web UI shows the same remote for one of its PC's TVs at `http://<pc-name>:8090/tv?tv=<display id>`.

---

## Game streaming interoperability

Cerberus works alongside Sunshine and Apollo so local room switching and remote game streaming stay out of each other's way. When a stream starts, Cerberus detects it automatically and pauses idle timers, wake guards, and Xbox controller triggers so your session isn't interrupted.

You can pick a dedicated GameStream console mode in the **Setup** UI (such as Virtual Desktop or Xbox Mode) to enter automatically when streaming begins and revert when it ends. Auto-detection works without extra setup, or you can trigger the mode immediately from Sunshine or Apollo Do/Undo commands using `POST /api/streaming/start` and `POST /api/streaming/end`.

While you play, your phone or tablet stays useful as a companion dashboard with live CPU/GPU/FPS telemetry, RTSS OSD toggling, window controls, and desktop shortcuts.

The dashboard banner shows the running game's art from your Steam library. When there is none on the PC (for example, a game installed outside Steam), the service searches the Steam store for the game's title, taken from its executable and folder names, and downloads the art of an exact match to `C:\ProgramData\CerberusService\art\`.

The banner also has a **Freeze** button, which minimizes the running game and suspends it so it stops using CPU and GPU time; **Resume** brings it back. It still holds its memory. Switching rooms, sleeping, shutting down, restarting, signing out or starting a stream resumes it first. Online games will disconnect, and games that run as administrator or use anti-cheat may not allow freezing. Detecting the game requires RivaTuner Statistics Server.

<p align="center">
  <img src="docs/screenshots/phone-streaming.png" alt="Cerberus Streaming Session View" width="275" />
</p>

---

## Getting started

### Prerequisites

Before you install Cerberus, make sure you have:

- Windows 10 or Windows 11 PC (x64). The .NET runtime is bundled.
- Any modern mobile or desktop browser for the web UI, or the native `CerberusExpo` app for Wake-on-LAN support
- [MSI Afterburner / RTSS](https://www.guru3d.com/download/msi-afterburner-beta-download/) (optional) for FPS, frametime, and remote OSD toggling
- [Sunshine](https://github.com/LizardByte/Sunshine) or Apollo (optional) for streaming session detection

### Install and run

To install and run Cerberus:

1. Download and run `CerberusServiceSetup-*-win-x64.exe` from [Releases](https://github.com/cgarst/cerberus/releases). The installer places the service in `Program Files\CerberusService`, stores `config.json` in `C:\ProgramData\CerberusService\`, and sets up the Windows Firewall rule, a Windows service, and optionally starting the tray app for every account at logon.

   The service answers your phone from boot, so power controls and Windows Update work with nobody signed in. Profiles, windows, shortcuts and telemetry come from the tray app of whoever is on screen, and it runs with that account's normal rights. Remote mouse and keyboard are handled by the service, so they also work on the sign-in and lock screens and in programs running as administrator. Anyone with your Cerberus password can therefore control those, and Cerberus uses plain HTTP, so only use it on a network you trust. Settings are shared by all accounts, and saving changes on the PC asks for administrator approval. On standard accounts the tray icon's menu is disabled.
2. Set a password when Cerberus asks for one. It asks each time it starts until you do, and nothing can connect before then.
3. Open **Setup & Profiles** from the Cerberus tray icon to configure your monitors and audio devices.
4. *(Optional)* Install the mobile app on Android (`Cerberus-*-android.apk` or via [Obtainium](https://obtainium.imranr.dev/): [add Cerberus](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/cgarst/cerberus)) or iOS (`Cerberus-*-ios-unsigned.ipa` / SideStore) for Wake-on-LAN and native app access, or open `http://<pc-name>:8090` in any browser.

---

## Usage

1. Open **Setup & Profiles** from the system tray on your PC. Cerberus detects connected displays (resolution, refresh rate, HDR) and audio playback devices so you can create profiles for different rooms, set up display or HDR presets on a single monitor, or keep one profile for remote control and telemetry without editing JSON by hand.
2. To open the remote UI on your phone, tablet, or another device, select **Open**, **Copy**, or **QR** next to the Web Access URL (`http://<pc-name>:8090`) in the **Setup** window.
3. Tap any profile in the remote UI. Cerberus checks that the target monitor is available, closes any configured background apps, applies your display, HDR, audio, and console environment settings, and launches Steam Big Picture or configured apps.
   Once Cerberus finds installed Steam games, the home screen shows your **Game Library**, most recently played first. Tap a cover to start that game on the PC. The mobile app keeps the library on the phone, so you can tap a game while the PC is asleep: Cerberus wakes it, switches to your first non-default profile (changeable while it wakes), and starts the game.
4. **Optional:** Turn on an Xbox controller connected through the USB Xbox Wireless Adapter (`USB\VID_045E&PID_02FE` / `02E6`) to switch to your chosen gaming profile automatically.
5. To control more than one PC, open **Settings** in the app and select **Add Server**. Each server keeps its own address, sign-in, and Wake-on-LAN details; switch between them in Settings. In the mobile app, **Manage PCs** on the home screen wakes, locks, sleeps, shuts down, updates, and restarts the PCs you check, and opens any one of them. It can also broadcast a message full screen to the selected PCs that are running. The mobile app opens to the last connected PC; to start on **Manage PCs** instead, change the startup setting in Settings. Set how long messages stay up under **Broadcast** in the mobile app's Settings. Locked and signed-out PCs are skipped, and games in exclusive fullscreen cover the message. To stop your phone or tablet from sleeping while the app is open, turn on **Keep Display On** in the mobile app's Settings (off by default).
6. Use your phone or tablet as a second-screen companion: watch live CPU, GPU, RAM, FPS, and frametime sparklines, toggle the RTSS OSD without alt-tabbing, focus or close windows, launch desktop shortcuts, and wake your PC with Wake-on-LAN, lock it, put it to sleep, or shut it down. Cerberus can't unlock the PC. You can also check for and install Windows updates and restart the PC. Cerberus is reachable again only after Windows signs you in, which needs **Use my sign-in info to automatically finish setting up** turned on under Windows sign-in options.

Cerberus reverts to your default profile before sleep, on wake if no activation request arrives within `WakeGuardSeconds`, and after `IdleRevertMinutes` of no mouse, keyboard, or gamepad input. All auto-revert timers and controller triggers pause while a Sunshine or Apollo stream is active.

<p align="center">
  <img src="docs/screenshots/config-ui.png" alt="Cerberus Windows Setup & Profiles UI" width="760" />
</p>

---

## Development

See [DEVELOPMENT.md](DEVELOPMENT.md) for source layout, build and test commands, web UI export, demo mode, screenshot generation, and internal API details.
