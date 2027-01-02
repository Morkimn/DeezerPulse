# Changelog

## 2.11.0

### Added

- Flow+ "Shake" action (`adjustWave("shake")` / `reset_shake`) with neutral long-term profile handling: protects the current track from false `skip` penalties and negative online learning across all programmatic wave replacements (`shake`, `change_style`, `more_favorites`, filter updates) while preserving earned `complete` listens.
- Hierarchical active-state chip on the Flow / Flow+ **Customize** button (Artist mix → Activity → Character → Mood → Language → Shake) with smooth compact animation and a slide-out clear (`×`) button that resets only filters/wave direction without touching permanent Parameters.
- Interactive **Mixes for you** artist cards synchronized with Flow+ Play/Pause state (active border highlight, live `❚❚`/`▶` toggle, artist name shown in the Customize chip, and one-click pause/resume on the active card).
- Offline recommendation evaluation script (`scripts/reco-eval.mjs`, `npm run reco:eval`) with Recall@K and NDCG@K metrics (`evaluateRankingQuality`).

### Changed

- Unified the top-right Flow+ hero actions into a glass capsule matching the left `Flow | Flow+` segmented switcher in both dark and light themes, with a compact-on-active Shake button and hover-expanding playlist export / open controls.
- Replaced hard clearing of session positive artists on `shake` / `change_style` with smooth session positive damping (`positiveScale`) that recovers on new likes and completions.
- Strengthened Flow+ Activity and Mood filters with a larger tagged playlist candidate pool, stronger tag weights (`+2.2` / `-1.4` soft penalty for untagged tracks when tagged candidates exist), and disabled `balanceDiscovery` override when an Activity or Mood filter is active.

### Fixed

- Hardened Deezer "Next track / Open" queue toast hiding (`hide-promos.js`) with deeper action-button ancestor traversal, broader text matching, `[data-state="open"]` scanning, and a debounced post-mutation sweep.
- Cancelling a Shake via the hero clear (`×`) button now resets `clusterOffset`, `positiveScale`, and `pivotAvoidCluster`, regenerates the normal Flow+ wave, and shows confirmation feedback.

## 2.10.0

### Added

- Scoped module lifecycle (`mod/client/core/scope.js`) with LIFO disposable cleanup, per-module error boundaries (`recordModuleError`, `getModuleHealth`), and zero-leak lifecycle invariant tests across all 18 modules.
- Isolated `DeezerAdapter` (`mod/client/core/adapter.js`, `CD.dz` / `CD.adapter`) with `health()` diagnostics and event-driven `<audio>` hooks (`play`, `pause`, `ended`, `volumechange`, `loadedmetadata`, `emptied`) for instant 0 ms UI state sync.
- Build-time validated `.css` pipeline with shared design tokens (`mod/client/styles/tokens.css`, `core/styles.css`, `flow/styles.css`, `lyrics/styles.css`) and a 1 MiB bundle size budget check in `mod/build.mjs`.
- Pure deterministic Flow+ scoring helpers (`mod/client/modules/reco/scorer.js`: `createRng`, `evaluateMixMetrics`) with an offline recommendation quality benchmark in `test/reco.test.mjs`.
- Ambient runtime type definitions (`mod/client/types.d.ts`, `jsconfig.json`) and system architecture documentation (`ARCHITECTURE.md`).
- Custom animated dropdowns (`CD.enhanceSelect`) replacing native OS `<select>` popups in Mod Settings and the Quick Audio/EQ popover.

### Changed

- Redesigned Flow / Flow+ Customize modal into two smoothly sliding tabs (**Filters** & **Parameters**) with auto-applying changes (500 ms debounce, silent stream refresh, no Launch button required), hidden scrollbars, and locked background scroll.
- Unified Mod Settings panel and Quick Audio/EQ popover under the new design system (pill buttons, capsule sliders with live progress fill, unified `--cd-accent` theming, and 1-to-1 native Deezer switch styling in the audio popover).
- Replaced unicode Flow hero Play/Pause glyphs with optically matched animated SVGs and moved the "Building personal stream…" status into a compact floating pill toast.

### Fixed

- Eliminated Flow Play/Pause input lag by subscribing to `player:playing` and applying optimistic icon state on click.
- Hardened Deezer "Next track / Open" queue toast hiding (`hide-promos.js`) with CSS attribute enforcement, nested action-button traversal, and a 3 s post-`queueNext` sweep window.
- Prevented dynamic cover accent from recoloring switches inside Deezer's native audio popover, fixed card row spacing for API key fields, and closed floating dropdowns cleanly on tab switch or window resize.

## 2.9.0

### Added

- Persistent related-artist graph (`reco:artistRelated`, up to 200 artists) saved locally so Flow+ style clusters work immediately after restarting Deezer.
- Session cluster bandit in Flow+: likes and completions reinforce the current musical direction, skips and dislikes cool it down and spread to related artists, and `auto_pivot` / `change_style` switch away from the previous cluster when another cluster is available.
- Toggle in Hide Promos (`hide-promos:hideQueueToast`, enabled by default) to hide Deezer's native "Next track / Added to queue" popup banners triggered during Flow+ refills and pivots.

### Changed

- Included ordinary positively-scored listens (`score > 0`, 6-hour cooldown) in Flow+'s familiar pool and prioritized familiar artists ahead of unknown artists when filling familiar slots.
- Tracked active playback time separately from pauses so fast manual skips (`>= 400 ms` of actual playback, even under 1 second) are caught reliably without false triggers after pauses or timer jitter.

### Fixed

- Restored liked/completed artist bonuses, neighbor weights, and the skip-streak counter accurately on dislike undo, scoped by a per-launch `skipStreakId` so old dislikes never affect a new session or streak.
- Updated filled related-artist lists with fresh API results first and recalculated session neighbor weights right after graph updates.

## 2.8.1

### Added

- Copyable diagnostic report button in the System tab summarizing mod version, active modules, player/sidebar/Apollo/WebGL/sync status, and the last 25 log lines with tokens and cookies stripped.

### Fixed

- Split `RecoStore.prune()` into separate quotas for likes (up to 30% of the cap) and plays/skips so a large likes library can never evict recent plays or skips used by Flow+.

## 2.8.0

### Added

- Four Flow visualizer modes (**Classic Cloud**, **Soft Cloud**, **Live Cloud**, and **Light Waves**) selectable both in Appearance settings and inside the Flow / Flow+ Customize modal, with matching 2D fallbacks and lower idle/eco frame budgets.
- Quick Flow+ controls (discovery level, artist diversity, infinite wave) inside the Flow+ Customize modal, reset together with filters via the reset button.
- Flow+ playlist export: save or update the current Flow+ queue as a cloud Deezer playlist for mobile listening, and open the saved playlist directly from Flow.
- Inline Discord Application ID setup and clearer startup error feedback directly in the Discord RPC settings tab.
- Offline repair and uninstall options in `DeezerPulse-Installer.bat` for existing installations, plus `npm run reinstall` for local development.
- Toggle (`playlist-sort:showBar`, off by default) for the floating playlist sort bar, automatically hidden while the Flow tab is open.

### Changed

- Improved Flow+ recommendation quality: balanced discovery ratio across full and sparse queues, enforced the 30-track artist repeat cap across refills and mid-queue insertions, favored related artists on close transitions, decayed track skip and play weights over time, prioritized week-old listens in Rediscover, and hardened instrumental/language filtering.
- Aligned the Flow sidebar navigation item dynamically against Deezer's native Home link (pill margins, icon position and size, text gap, height, and typography).
- Added periodic IndexedDB history pruning (`RecoStore.prune`, 5000-record cap) that drops the oldest non-like plays first so cloud-loved entries stay intact.

### Fixed

- Preserved the original `seedArtist` across refills, `more_favorites`, and queue refresh in artist seed mixes.
- Prevented `favoriteBoost` and the `favorite` character filter from overriding discovery ratios in Discovery mode, and switched `more_favorites` from Discovery to `foryou`.
- Fixed queue synchronization when `dz.queueNext` falls back to `dz.queue`, along with generation and playlist export edge cases.

### Upgrading from 2.7.2

Use the Updates tab or run `.\install.ps1` from the updated source directory, then reopen Deezer. The loader hook changed in this version to accept an optional Discord Application ID and surface startup errors on `/rpc-service`.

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
