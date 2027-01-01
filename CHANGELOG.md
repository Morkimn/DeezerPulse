# Changelog

## 2.7.2

### Fixed

- Fixed broken light theme on the Flow / Flow+ page and sidebar: `syncTheme()` now toggles `body.cd-light-theme` (and `.cd-light` on `#cd-dislike-menu`), `flow.open()` syncs theme immediately, and Flow styles now include complete light-theme overrides for sidebar navigation, pills, shortcuts, cards, queue rows, and the Customize modal.

### Development

- Added `AGENTS.md` with SemVer release versioning rules and release checklist.

## 2.7.1

### Added

- Idle-based auto-update monitor using Electron's `powerMonitor.getSystemIdleTime()` (`/idle-time` bridge endpoint) combined with app/playback activity: automatic installation now only triggers after 1 hour of true OS + app inactivity while paused and with no settings panel open.
- Related-artist graph clustering in Flow+ so `change_style` and `auto_pivot` switch between distinct musical clusters instead of shifting a flat slice.
- Collapsible blocked-tracks management list in the Flow+ tab with per-track unblock and Deezer sync.
- `.gitattributes` for consistent LF/CRLF line endings and `.github/workflows/release.yml` for automated GitHub Releases on `v*` tags.

### Changed

- Background update polling interval relaxed from 10 minutes to 6 hours (plus an 8-second boot check).
- Confirmed server unbans now delete stale `dislike` entries from `RecoStore` and prune `reco:unblockedTracks` / `reco:unblockedArtists` so future remote dislikes import cleanly.
- Split `test/runtime.test.mjs` into domain suites (`audio`, `reco`, `flow-lyrics`, `runtime`) with shared `test/helpers/runtime.mjs`.

### Fixed

- Fixed runaway Flow visualizer rotation/morphing speed after long sessions by integrating `u_mid` per frame in JS instead of multiplying accumulated `u_time * u_mid` in the WebGL fragment shader (`precision highp float`).
- Added `CD.diag` logging and automatic fallback to `dz.queue` if `dz.queueNext` throws in the player.

### Upgrading from 2.7.0

Use the Updates tab or run `.\install.ps1` from the updated source directory, then reopen Deezer. The loader hook changed in this version to expose `/idle-time`.

## 2.7.0

### Added

- Unified Flow / Flow+ dislike popover on the player bar with quick actions: more favorite tracks, change style, block track, block artist, and direct navigation to Deezer's exclusions page (Shift+click or right-click triggers instant track dislike).
- Bidirectional exclusions sync between Flow+ and Deezer via the mounted Apollo GraphQL client with `gw-light.php` fallback, serialized write queue, echo suppression, passive fetch/popover observation, and manual sync diagnostics in the Flow+ tab.
- Live session adaptation in Flow+: tracks likes, completions, skips, and dislikes in real time, boosts favorite artists, rotates seed clusters on style changes, and automatically pivots upcoming queue tracks via `dz.queueNext` after consecutive fast skips.

### Changed

- Auto-skip for blocked tracks and artists now defaults to enabled.
- Cloud history sync now fetches larger history and favorites slices, imports favorite artists, and reports per-section sync status without storing credentials.

### Fixed

- Unblocking a track or artist restores its ranking and eligibility in Flow+ mixes and survives repeated exclusion imports.
- Single dislike actions (including hotkey, panel, and mini-player dislikes) never double-count their track transition as an additional skip.
- Mini-player dislike skips directly instead of opening the main player dislike popover; artist ban without `reco` waits for the native menu action before advancing.

### Upgrading from 2.6.0

Use the Updates tab or run `.\install.ps1` from the updated source directory, then reopen Deezer. Existing settings and listening history require no migration.

## 2.6.0

### Added

- Search Deezer genres and save extra choices alongside the four default Flow genres.
- Start native Flow through Deezer radio when the Home button is unavailable. The selected mode stays on Flow if playback cannot start.

### Fixed

- Pausing through the mod cancels pending Flow, Flow+ and sorted playlist starts. Resuming a genre mix keeps its queue.
- Switching between Silk and Orbs keeps the lyrics background on the visible canvas. Flow resumes its visualizer after the window becomes visible again.
- The LRCLIB-only setting skips karaoke providers. Failed karaoke requests can be retried.
- Discord RPC serializes settings writes within the service, preserves malformed configuration files and cancels metadata lookups when disabled.
- Reinstalling skips unchanged loader code and reuses the archive tail when the old script occupies it exclusively.
- The DevTools button now checks whether the Electron bridge is available independently of sleep prevention.

### Performance

- Limit the shared JSON cache to 256 entries, discard expired responses on writes and share identical pending requests.
- Back off after failed artist requests in Flow. Empty results wait for a manual refresh or a change in listening data.
- Stop repeated syllable updates while paused. Flow uses the shared player snapshot and falls back to 2D after WebGL initialization fails.

### Development

- Split settings, Flow, lyrics, recommendations and appearance into 13 additional client files. The existing builder loads them automatically.
- Extend regression coverage for playback, archive integrity, RPC, caching, animations and bundle loading.

### Upgrading from 2.5.0

Use the Updates tab or run `.\install.ps1` from the updated source directory, then reopen Deezer. The loader changed in this version. Existing settings and listening history require no migration. Earlier archive growth is not reclaimed automatically.
