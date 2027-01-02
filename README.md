# DeezerPulse

A client mod and Discord RPC add-on for Deezer Desktop on Windows.

> I mostly build this for myself, so a few things are still a bit rough.
> If you have ideas or feedback, message me on Telegram: [@Morkimn](https://t.me/Morkimn).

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

DeezerPulse builds a JS bundle from source and adds a small loader to Deezer's `app.asar`. Your settings and optional listening history stay local on your PC.

Check the [2.10.0 changelog](CHANGELOG.md#2100) to see what's new.

## Features

- **Audio & volume**
  - Custom volume curve (defaults to `x^2.5`) and sound profiles that save your EQ, volume curve, normalization, and crossfade together.
  - 10-band graphic equalizer with presets, a live EQ curve, and quick controls right in the audio quality menu.
  - Equal-power crossfade, loudness normalization (`GAIN` / LUFS), and a codec badge (`FLAC`, `MP3 320`, `MP3 128`) in the player bar.
- **Lyrics & mini-player**
  - Fullscreen lyrics using LRCLIB or Deezer, optional syllable highlighting, per-track sync offset in 0.5s steps, and a 7-day local cache.
  - Small borderless mini-player with the current lyric line and an always-on-top pin button.
- **UI & navigation**
  - Settings panel in the titlebar gear icon or the profile menu. It follows your light or dark theme automatically.
  - Titlebar color matches the current background, with proper maximized window sizing on Windows 11.
  - Hide sidebar items you don't use, switch to a more compact layout, pick AMOLED Black or Graphite Studio dark themes, or add your own CSS.
  - Matching Like/Dislike buttons in the player bar, playlist sorting, duplicate finder, saved queues, and a sleep timer.
- **Recommendations & stats**
  - **Flow** works with Deezer radio, moods, genres, and four audio-reactive visualizers. Search the genre picker to add more genres next to the four defaults.
  - **Flow+** builds mixes from what you listen to and the artists you like, with quick discovery/diversity controls in the Customize modal and one-click saving of the Flow+ queue to a cloud Deezer playlist. The Flow page also shows your recent tracks, artist mixes, and queue.
  - Optional local listening history (in IndexedDB), limits on how often the same artist repeats, snooze/block options synced with Deezer, and daily/monthly stats.
- **Discord RPC**
  - Runs in the background via Windows media controls (SMTC) with start/stop/restart buttons, auto-start with Deezer, custom display modes, link buttons, pause timeout, and basic status info.
- **System & plugins**
  - Start with Windows (optionally minimized), keep the screen awake, DevTools toggle, JSON backup/restore for settings, built-in Git auto-updater, one-click uninstall, and a `mod/plugins/` folder for your own plugins.

## Install (Windows)

### Option 1: One-click `.bat` installer (recommended)

Download **`DeezerPulse-Installer.bat`** from the [latest GitHub Release](https://github.com/Morkimn/DeezerPulse/releases/latest) and run it:
- Asks where to install it (press **Enter** for the default `%LOCALAPPDATA%\DeezerPulse`).
- Installs Git and Node.js 22+ via `winget` if they're missing, clones `main`, patches Deezer Desktop, and starts the app.

### Option 2: Manual install

You'll need **Git**, **Node.js 22+** (`winget install OpenJS.NodeJS.LTS`), and **Deezer Desktop**. Note: the installer closes Deezer while patching.

```powershell
git clone https://github.com/Morkimn/DeezerPulse.git
cd DeezerPulse
.\install.ps1
```

Start Deezer again and open settings from the gear icon in the titlebar or **Настройки мода** in the profile menu. If `Alt+M` doesn't work, use the gear button. You can check the installed version in the **Updates** tab.

## Update & Uninstall

DeezerPulse checks `origin/main` on startup and every 6 hours in the background. When there's an update and automatic installation is enabled, it waits until the app is paused and your PC has been idle for 1 hour, then pulls the changes, rebuilds the bundle, reloads or restarts Deezer, and shows a notification with the new version. You can turn auto-updates off anytime in the **Updates** tab.

Auto-updates only run on `main` when there are no uncommitted edits to tracked files and no unpushed local commits (check `git status -sb` first if you changed anything). The restore button rolls back to the previous bundle and turns auto-updates off, while leaving the repo and loader alone.

Manual update:

```powershell
.\install.ps1 -Update
```

To uninstall, click **Удалить мод** in the **Updates** tab, or run this to remove the loader from Deezer:

```powershell
.\install.ps1 -Uninstall
```

## Privacy & network

- Built-in Flow and optional history sync use your logged-in Deezer session to pull recent plays and liked tracks into the local log.
- External requests go through a shared JSON helper with a host allowlist and don't send cookies or Deezer credentials. Lyrics providers get the track title, artist, and track ID. Optional Spotify and Spicy Lyrics features use their own auth headers.
- The Electron bridge checks a per-session token (`X-CD-Token`). The Discord RPC helper reads Windows media info and looks up track details on Deezer; turn RPC off if you don't want those requests.
- First install saves a clean backup of `app.asar` as `app.asar.cd-backup`.

## Development

```powershell
npm.cmd test                              # run unit tests
npm.cmd run mod -- status                 # check install status
npm.cmd run mod -- build                  # rebuild bundle (then press Ctrl+R in Deezer)
npm.cmd run mod -- create-plugin my-mod   # create a plugin template in mod/plugins/
npm.cmd run rpc -- setup --app-id "<ID>"  # set a custom Discord App ID for RPC
```

### Client layout

The [builder](mod/build.mjs) loads each entry file and then all JS files inside its matching folder in alphabetical order. Every built-in module loads before startup, so include these folders if you copy the source or package a release.

| Entry | Submodules |
| --- | --- |
| [Core](mod/client/core.js) | [Settings panel and styles](mod/client/core/) |
| [Audio](mod/client/modules/audio.js) | [Crossfade, equalizer and audio UI](mod/client/modules/audio/) |
| [Flow](mod/client/modules/flow.js) | [Playback, history, artists, customization, visualizer and styles](mod/client/modules/flow/) |
| [Lyrics](mod/client/modules/lyrics.js) | [Karaoke, providers, floating window and styles](mod/client/modules/lyrics/) |
| [Recommendations](mod/client/modules/reco.js) | [Mix generation, history, exclusions and playlist export](mod/client/modules/reco/) |
| [Appearance](mod/client/modules/visuals.js) | [Home layout, drag controls and cover animation](mod/client/modules/visuals/) |

Run `npm.cmd run build` after client-only edits. If you change the loader, run `.\install.ps1` and restart Deezer. Local builds record the current Git commit even if you have uncommitted changes.
