# DeezerPulse Architecture

DeezerPulse is a zero-dependency modular desktop modification for Deezer Desktop (Electron). It compiles 18 client modules, shared design-system CSS tokens, and optional user plugins into a single self-contained bundle injected via a reversible, SHA-256-verified ASAR patch.

## High-Level System Overview

```mermaid
flowchart LR
  subgraph Electron["Electron Main Process (ASAR Hook)"]
    Bridge["Local HTTP Bridge\n(127.0.0.1 + Ephemeral Token)"]
    Asar["Safe ASAR Patcher\n(Backup + SHA-256 + Rollback)"]
  end

  subgraph Renderer["Deezer Renderer (bundle.js)"]
    Core["CleanDeezer Core\nEvent Bus · Settings · Scopes"]
    Adapter["DeezerAdapter (CD.dz)\ndzPlayer · DOM Selectors · Health"]
    AudioEv["Event-Driven <audio> Hooks\n(play / pause / ended / volume)"]
    Styles["Design System CSS\ntokens.css + Validated Module CSS"]

    subgraph Modules["18 Isolated Feature Modules"]
      Flow["Flow & Flow+ Hub\nWebGL / 2D Visualizer"]
      Reco["Flow+ RecoEngine\nCluster Bandit · IndexedDB"]
      Audio["Audio DSP\n10-Band EQ · Shadow Crossfade"]
      Lyrics["Synced Lyrics\nLRCLIB · Spicy Lyrics"]
      UI["Miniplayer · Panel · Visuals\nHotkeys · Hide Promos"]
    end
  end

  subgraph External["Local & External Services"]
    RPC["Discord RPC Daemon\n(IPC + Media Session)"]
    IDB[("IndexedDB\nListening History")]
    APIs["Deezer / LRCLIB / Spicy APIs\n(Strict Host Allowlist)"]
  end

  Bridge <--> Core
  AudioEv --> Core
  Adapter <--> Core
  Styles --> Core
  Core <--> Modules
  Reco <--> IDB
  Reco & Lyrics --> APIs
  UI <--> RPC
```

## Key Architectural Decisions

### 1. Isolated DeezerAdapter (`mod/client/core/adapter.js`)
All direct reads/writes against Deezer's internal `window.dzPlayer` and fragile DOM selectors live in one adapter (`CD.dz` / `CD.adapter`) with a `health()` probe. When Deezer updates its client DOM, fixes stay localized to a single boundary.

### 2. Hybrid Event-Driven Player State (`mod/client/core.js`)
Instead of relying solely on periodic polling, `core.js` binds passive listeners (`play`, `pause`, `ended`, `volumechange`, `loadedmetadata`, `emptied`) to every `<audio>` element via a `WeakSet`, coalescing updates with `_scheduleSample()`. This delivers 0 ms UI state transitions across Flow, Miniplayer, Lyrics, and Discord RPC while keeping a lightweight `250 ms` timer for playback position updates.

### 3. Scoped Disposables & Module Error Boundaries (`mod/client/core/scope.js`)
Every module receives a `scope` (`on`, `every`, `listen`, `timeout`, `interval`, `style`, `add`) on `setup(CD, scope)`. Callbacks are wrapped in per-module error boundaries (`recordModuleError`, `getModuleHealth`), and `scope.dispose()` runs LIFO cleanup automatically on stop or failed boot — verified by the 18-module lifecycle invariant test (`0` leaked listeners, `0` leaked styles, `0` active scope handles).

### 4. True Overlap Crossfade via Shadow Deck (`mod/client/modules/audio/crossfade.js`)
Deezer's native player only exposes a single active deck. To achieve true equal-power overlap crossfade without cutting off the outgoing track, the audio module clones the outgoing media stream into a hidden shadow `<audio>` deck routed through the same Web Audio EQ graph, fades A out while B buffers and starts, and immediately aborts the shadow copy on explicit pause or seek.

### 5. Flow+ Recommendation Engine & Offline Metrics (`mod/client/modules/reco/`)
Flow+ combines exponential time-decayed play/skip/like weights in IndexedDB with a related-artist session cluster bandit, artist repeat caps (30-track window), and bidirectional cloud dislike sync. Pure deterministic utilities (`RecoEngine.createRng`, `RecoEngine.evaluateMixMetrics`) allow reproducible offline quality benchmarks inside `npm test`.

### 6. Build-Time Validated CSS Pipeline (`mod/build.mjs`)
Shared design tokens (`mod/client/styles/tokens.css`) and module stylesheets (`core/styles.css`, `flow/styles.css`, `lyrics/styles.css`) are real `.css` files validated for balanced braces, compacted, and injected into `window.__CD_STYLES__` with a 1 MiB bundle size budget check.

### 7. Safe ASAR Patching & Idle Auto-Updates (`mod/asar.mjs`, `mod/patcher.mjs`, `mod/update.mjs`)
ASAR archives are patched by appending only the modified entry while preserving untouched payload offsets, creating a backup before modification, verifying SHA-256 integrity, and supporting one-command rollback. Auto-updates only trigger after 1 hour of true OS + app idle while paused.
