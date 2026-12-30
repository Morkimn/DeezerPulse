# DeezerPulse

A lightweight client mod + Discord Rich Presence for the official Deezer Desktop app on Windows.

I built this because I wanted a few quality-of-life fixes (proper volume curve, graphic EQ, synced lyrics, cleaner UI, Discord RPC) without replacing `app.asar` with random prebuilt binaries or running huge obfuscated scripts. The code is plain JavaScript. Settings and listening history stay on your computer.

## Screenshots

### Settings panel (matches Deezer's light/dark theme)
![DeezerPulse settings](docs/screenshots/settings.jpg)

### Fullscreen lyrics overlay
![DeezerPulse fullscreen lyrics](docs/screenshots/lyrics.jpg)

## What's inside

- **Audio & volume**
  - Adjustable volume curve (default `x^2.5`). Save your EQ, volume curve, normalization and fade settings together for headphones or speakers.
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

## New in 2.3

- Save the current queue, including repeats and the active track. Restore it from the start of that track or append the songs to another queue.
- Set an artist limit for My Wave, see why a track was picked, or hide it for 30 days. Undo removes the last local track block. It cannot reverse feedback sent to Deezer.
- Check daily or monthly listening time and recent plays. History is collected while My Wave is enabled.
- Cache up to 50 LRCLIB results locally for seven days. The lyrics tab lets you clear the cache.
- Adjust the settings panel's accent, spacing, opacity and corners. Background mode reduces polling when the window is hidden.
- Check the last Discord acknowledgement in the RPC tab. Restart an older daemon once to load the new diagnostics.

## Install (Windows)

### Option 1: One-click `.bat` installer (recommended)

Download **`DeezerPulse-Installer.bat`** from the [latest GitHub Release](https://github.com/Morkimn/DeezerPulse/releases/latest) and run it:
- Asks where to install the mod (press **Enter** for default `%LOCALAPPDATA%\DeezerPulse`).
- Automatically checks/installs Git and Node.js 22+ via `winget` if needed, pulls the latest code from GitHub, patches Deezer Desktop, and launches it.

### Option 2: Manual install

Requires **Node.js 22+** (`winget install OpenJS.NodeJS.LTS`) and **Deezer Desktop**.

```powershell
git clone https://github.com/Morkimn/DeezerPulse.git
cd DeezerPulse
.\install.ps1
```

Open Deezer, click your profile picture, and hit **Настройки мода** (or press `Alt+M`).

## Update / Uninstall

The **Updates** tab checks `origin/main` on startup and every 10 minutes in the background. When an update is available, DeezerPulse automatically downloads it, rebuilds, restarts/reloads, and shows a notification with the installed version. By default, automatic installation waits for playback to pause or the track to change. Install from a clean Git checkout on the main branch. A change to the Electron hook triggers a full Deezer restart.

If a build fails, the current bundle stays in place. Retry from the Updates tab. Restoring the previous interface turns automatic updates off and leaves Git, the Electron hook and the RPC service unchanged. You can also update manually.

```powershell
.\install.ps1 -Update
```

To remove the mod and restore the clean `app.asar`:

```powershell
.\install.ps1 -Uninstall
```

## Notes on safety

- Doesn't touch cookies, auth headers, or ARL tokens (`credentials: "omit"` on all external requests).
- The built-in JSON fetch helper allows `api.deezer.com`, `lrclib.net`, `listenbrainz.org`, and `127.0.0.1`.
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
