# DeezerPulse

A lightweight client mod + Discord Rich Presence for the official Deezer Desktop app on Windows.

I built this because I wanted a few quality-of-life fixes (proper volume curve, graphic EQ, synced lyrics, cleaner UI, Discord RPC) without replacing `app.asar` with random prebuilt binaries or running huge obfuscated scripts. Everything is plain JS, local-only, and easy to inspect.

## Screenshots

### Player, adaptive titlebar & audio popup
![DeezerPulse player and audio popup](docs/screenshots/player-audio.jpg)

### Settings panel (matches Deezer's light/dark theme)
![DeezerPulse settings](docs/screenshots/settings.jpg)

### Fullscreen lyrics overlay
![DeezerPulse fullscreen lyrics](docs/screenshots/lyrics.jpg)

## What's inside

- **Audio & volume**
  - Logarithmic volume curve (fixes the annoying linear slider where all the quiet range is crammed at the bottom).
  - 10-band Web Audio graphic equalizer with presets, live curve, and quick controls inside Deezer's audio quality popup.
  - Crossfade with equal-power smoothing, loudness normalization (`GAIN` / LUFS), and a codec badge (`FLAC`, `MP3 320`, `MP3 128`) in the player bar.
- **Lyrics & mini-player**
  - Fullscreen lyrics view using LRCLIB (exact or extended search) with Deezer fallback, per-track timing offset (`±0.5s`), and `.lrc` export.
  - Document Picture-in-Picture mini-player with live synced lyric line.
- **UI & navigation**
  - Settings live right inside your profile dropdown menu (or `Alt+M`), automatically matching Deezer's light/dark theme.
  - Adaptive Windows titlebar that matches the app background (no more black bar in light mode) + fix for Windows 11 maximized window overflow.
  - Hide individual sidebar items or whole sections (Library, Playlists), compact sidebar tweaks, AMOLED/Graphite presets, and custom CSS.
  - Symmetric Like/Dislike buttons in the player transport bar, playlist sorting, duplicate finder, and sleep timer.
- **Recommendations & stats**
  - Optional local listening log (IndexedDB), personal mix generator ("My Wave"), track/artist blocklist with auto-skip, and local listening stats. Can be turned off completely with one switch.
- **Discord Rich Presence**
  - Background Windows SMTC daemon with start/stop/restart buttons directly in the mod settings, auto-start with Deezer, customizable display mode, buttons, pause timeout, and reconnect interval.
- **System & plugins**
  - Windows autostart (optional minimized launch), prevent display sleep, DevTools toggle, JSON settings backup/restore, built-in Git auto-updater tab, and a `mod/plugins/` folder for your own small plugins.

## Install (Windows)

Requires **Node.js 22+** (`winget install OpenJS.NodeJS.LTS`) and **Deezer Desktop**.

```powershell
git clone https://github.com/Morkimn/DeezerPulse.git
cd DeezerPulse
.\install.ps1
```

Open Deezer, click your profile picture, and hit **Настройки мода** (or press `Alt+M`).

## Update / Uninstall

Updates are checked automatically on launch from the **Updates** tab, or you can update manually:

```powershell
.\install.ps1 -Update
```

To remove the mod and restore the clean `app.asar`:

```powershell
.\install.ps1 -Uninstall
```

## Notes on safety

- Doesn't touch cookies, auth headers, or ARL tokens (`credentials: "omit"` on all external requests).
- Outgoing requests are restricted to `api.deezer.com`, `lrclib.net`, `listenbrainz.org`, and `127.0.0.1`.
- The local Electron bridge uses a random per-session token (`X-CD-Token`) and only accepts requests from `deezer.com`.
- A backup of your original `app.asar` is saved as `app.asar.cd-backup` on first install.

## Dev commands

```powershell
npm.cmd test                              # run unit tests
npm.cmd run mod -- status                 # check install status
npm.cmd run mod -- build                  # rebuild bundle (then Ctrl+R in Deezer)
npm.cmd run mod -- create-plugin my-mod   # scaffold a local plugin in mod/plugins/
npm.cmd run rpc -- setup --app-id "<ID>"  # set your Discord App ID for RPC
```
