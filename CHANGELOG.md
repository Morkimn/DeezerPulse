# Changelog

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
