# DeezerPulse

Lightweight modular client mod and Discord Rich Presence daemon for the official Deezer Desktop application on Windows.

> I build DeezerPulse for my own use, so some features may still be a little rough around the edges.
> I'm always happy to hear your ideas. Message me on Telegram at [@Morkimn](https://t.me/Morkimn).

## Screenshots

**Flow+ personal mixes**

![Flow+ with four ways to start a personal mix](docs/screenshots/flow-plus.png)

**Flow moods and track mixes**

![Deezer Home with Flow moods and mixes based on individual tracks](docs/screenshots/flow-moods.png)

<table>
  <tr>
    <th width="77%">Flow+ settings</th>
    <th width="23%">Quick controls</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/flow-settings.png" alt="Flow+ discovery level, artist limits and continuous playback"></td>
    <td><img src="docs/screenshots/quick-controls.png" alt="Crossfade, Flow+ modes and the 10-band equalizer in the player menu"></td>
  </tr>
</table>

| Fullscreen player | Synced lyrics |
| --- | --- |
| ![Album art and playback progress on a matching background](docs/screenshots/fullscreen.png) | ![Lyrics with the current line highlighted beside the album art](docs/screenshots/lyrics.png) |

## How it works

DeezerPulse builds a JavaScript bundle from source and adds a loader to Deezer's `app.asar`. Settings and the optional listening log are stored locally. Keep the installation folder in place because Deezer loads the bundle from it at startup.

See the [2.7.2 changelog](CHANGELOG.md#272) for the latest changes.

## Features

- **Audio & volume**
  - Adjustable volume curve (default `x^2.5`) and saved sound profiles combining EQ, volume curve, normalization, and fade settings.
  - 10-band Web Audio graphic equalizer with presets, live frequency response curve, and quick controls inside the audio quality popup.
  - Equal-power crossfade, loudness normalization (`GAIN` / LUFS), and a live codec badge (`FLAC`, `MP3 320`, `MP3 128`) in the player bar.
- **Lyrics & mini-player**
  - Fullscreen lyrics with LRCLIB and Deezer source preferences, optional syllable highlighting, per-track timing adjustments in 0.5-second steps, and a seven-day local cache.
  - Compact frameless mini-player window with live synced lyric line and always-on-top pin toggle.
- **UI & navigation**
  - Settings panel accessible from the titlebar gear icon or the profile menu, automatically matching light and dark themes.
  - Adaptive Windows titlebar synced to the active background color, with Windows 11 maximized bounds handling.
  - Configurable sidebar visibility, compact layout tweaks, AMOLED Black / Graphite Studio dark presets, and custom CSS.
  - Symmetric Like/Dislike buttons in the transport bar, playlist sorting, duplicate finder, saved queues, and sleep timer.
- **Recommendations & stats**
  - **Flow** uses Deezer radio, mood and genre filters. Search the genre picker to add genres alongside the four defaults.
  - **Flow+** builds personal mixes from listening history and artist preferences. The Flow page also shows recent tracks, artist mixes and the queue.
  - Optional local listening log (IndexedDB), artist diversity limits, snooze and block controls, and daily/monthly listening stats.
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

Requires **Git**, **Node.js 22+** (`winget install OpenJS.NodeJS.LTS`) and **Deezer Desktop**. Finish playback before installing. The patcher closes running Deezer processes.

```powershell
git clone https://github.com/Morkimn/DeezerPulse.git
cd DeezerPulse
.\install.ps1
```

Start Deezer again and open settings via the titlebar gear button or the profile menu (**Настройки мода**). If the `Alt+M` shortcut does not respond, use the gear button. Check the **Updates** tab to see the installed version.

## Update & Uninstall

The **Updates** tab checks `origin/main` on startup and every 10 minutes in the background. When a new revision is available, DeezerPulse pulls changes, rebuilds the bundle, reloads or restarts automatically, and displays a notification with the installed version. Auto-updates can be toggled on or off directly from the **Updates** tab.

The updater requires a clean working tree for tracked files on `main`. It stops if local commits are missing from `origin/main`. Check `git status -sb` and review any local work before updating. The restore button rolls back the previous client bundle and disables automatic updates. It leaves the Git checkout and Electron loader in place.

Manual update:

```powershell
.\install.ps1 -Update
```

Uninstall from the **Updates** tab (**Удалить мод**) or use the following command to remove the loader from the current archive.

```powershell
.\install.ps1 -Uninstall
```

## Data and network access

- Native Flow and optional history sync use the signed-in Deezer session. Sync imports recent listening history and liked tracks into the local log.
- The shared JSON helper checks an allowed host list and omits credentials. Lyrics providers may receive track titles, artists and identifiers. Optional Spotify and Spicy Lyrics integrations use their own authorization headers.
- The Electron bridge checks a per-session token (`X-CD-Token`). The separate Discord RPC service reads Windows media sessions and can look up track metadata through Deezer. Disable RPC to stop those lookups.
- A clean backup of `app.asar` is saved as `app.asar.cd-backup` on first install.

## Development

```powershell
npm.cmd test                              # run unit tests
npm.cmd run mod -- status                 # check install status
npm.cmd run mod -- build                  # rebuild bundle (then Ctrl+R in Deezer)
npm.cmd run mod -- create-plugin my-mod   # scaffold a local plugin in mod/plugins/
npm.cmd run rpc -- setup --app-id "<ID>"  # configure Discord App ID for RPC
```

### Client layout

The [builder](mod/build.mjs) loads each entry file followed by the JavaScript files in its matching directory in alphabetical order. All built-in modules load before startup. Include these directories when copying sources or preparing a release.

| Entry | Submodules |
| --- | --- |
| [Core](mod/client/core.js) | [Settings panel and styles](mod/client/core/) |
| [Flow](mod/client/modules/flow.js) | [Playback, history, artists, customization, visualizer and styles](mod/client/modules/flow/) |
| [Lyrics](mod/client/modules/lyrics.js) | [Karaoke, providers, floating window and styles](mod/client/modules/lyrics/) |
| [Recommendations](mod/client/modules/reco.js) | [Mix generation and history](mod/client/modules/reco/) |
| [Appearance](mod/client/modules/visuals.js) | [Home layout, drag controls and cover animation](mod/client/modules/visuals/) |

Use `npm.cmd run build` for client-only changes. Run `.\install.ps1` and restart Deezer when the loader changes. A local build records the current Git commit even if the working tree has uncommitted changes.
