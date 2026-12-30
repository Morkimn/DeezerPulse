# DeezerPulse

Lightweight modular client mod and Discord Rich Presence daemon for the official Deezer Desktop application on Windows.

Plain JavaScript injection without replacing `app.asar` with prebuilt binaries or obfuscated bundles. All settings and optional listening history are stored locally.

## Preview

### Main Interface
![DeezerPulse main interface](docs/screenshots/home.jpg)

### Settings Panel
![DeezerPulse settings](docs/screenshots/settings.jpg)

### 10-Band Graphic Equalizer
![DeezerPulse graphic equalizer](docs/screenshots/equalizer.jpg)

## Features

- **Audio & volume**
  - Adjustable volume curve (default `x^2.5`) and saved sound profiles combining EQ, volume curve, normalization, and fade settings.
  - 10-band Web Audio graphic equalizer with presets, live frequency response curve, and quick controls inside the audio quality popup.
  - Equal-power crossfade, loudness normalization (`GAIN` / LUFS), and a live codec badge (`FLAC`, `MP3 320`, `MP3 128`) in the player bar.
- **Lyrics & mini-player**
  - Fullscreen lyrics overlay powered by LRCLIB (exact or extended search) with Deezer fallback, per-track timing offset (`±0.5s`), 7-day local cache, and `.lrc` export.
  - Compact frameless mini-player window with live synced lyric line and always-on-top pin toggle.
- **UI & navigation**
  - Native-looking settings panel accessible from the titlebar gear icon, the profile menu, or `Alt+M`, automatically matching light and dark themes.
  - Adaptive Windows titlebar synced to the active background color, with Windows 11 maximized bounds handling.
  - Configurable sidebar visibility, compact layout tweaks, AMOLED Black / Graphite Studio dark presets, and custom CSS.
  - Symmetric Like/Dislike buttons in the transport bar, playlist sorting, duplicate finder, saved queues, and sleep timer.
- **Recommendations & stats**
  - Optional local listening log (IndexedDB), personal mix generator ("My Wave") with artist diversity limits and snooze/block controls, and daily/monthly listening stats.
- **Discord Rich Presence**
  - Background Windows SMTC daemon with start/stop/restart controls, auto-start with Deezer, customizable display modes, buttons, pause timeout, and status diagnostics.
- **System & plugins**
  - Windows autostart (with optional minimized launch), display sleep prevention, DevTools toggle, JSON settings backup/restore, built-in Git auto-updater, one-click uninstall, and a `mod/plugins/` folder for custom plugins.

## Install (Windows)

### Option 1: One-click `.bat` installer (recommended)

Download **`DeezerPulse-Installer.bat`** from the [latest GitHub Release](https://github.com/Morkimn/DeezerPulse/releases/latest) and run it:
- Prompts for an installation directory (press **Enter** for default `%LOCALAPPDATA%\DeezerPulse`).
- Checks and installs Git and Node.js 22+ via `winget` when missing, clones the latest `main` branch, patches Deezer Desktop, and launches the app.

### Option 2: Manual install

Requires **Node.js 22+** (`winget install OpenJS.NodeJS.LTS`) and **Deezer Desktop**.

```powershell
git clone https://github.com/Morkimn/DeezerPulse.git
cd DeezerPulse
.\install.ps1
```

Open settings via the titlebar gear button, the profile menu (**Настройки мода**), or `Alt+M`.

## Update & Uninstall

The **Updates** tab checks `origin/main` on startup and every 10 minutes in the background. When a new revision is available, DeezerPulse pulls changes, rebuilds the bundle, reloads or restarts automatically, and displays a notification with the installed version. Auto-updates can be toggled on or off directly from the **Updates** tab.

Manual update:

```powershell
.\install.ps1 -Update
```

Uninstall directly from the **Updates** tab (**Удалить мод**), or via CLI to strip the hook and restore clean `app.asar`:

```powershell
.\install.ps1 -Uninstall
```

## Security & Isolation

- Does not touch cookies, auth headers, or ARL tokens (`credentials: "omit"` on external requests).
- Built-in JSON fetch helper is restricted to `api.deezer.com`, `lrclib.net`, `listenbrainz.org`, and `127.0.0.1`.
- Local Electron bridge requires a random per-session token (`X-CD-Token`) and only accepts requests from `deezer.com`.
- A clean backup of `app.asar` is saved as `app.asar.cd-backup` on first install.

## Development

```powershell
npm.cmd test                              # run unit tests
npm.cmd run mod -- status                 # check install status
npm.cmd run mod -- build                  # rebuild bundle (then Ctrl+R in Deezer)
npm.cmd run mod -- create-plugin my-mod   # scaffold a local plugin in mod/plugins/
npm.cmd run rpc -- setup --app-id "<ID>"  # configure Discord App ID for RPC
```
