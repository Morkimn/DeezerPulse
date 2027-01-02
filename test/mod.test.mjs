import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import {
  buildHookSnippet,
  buildPatchedAsarBuffer,
  getMainSource,
  hasCleanDeezerHook,
  readAsarBuffer,
  stripCleanDeezerHook
} from "../mod/asar.mjs";
import { buildBundle } from "../mod/build.mjs";

function makeSyntheticAsar(mainContent) {
  const mainBuf = Buffer.from(mainContent, "utf8");
  const header = {
    files: {
      build: {
        files: {
          "main.js": {
            offset: "0",
            size: mainBuf.length
          }
        }
      }
    }
  };
  const jsonBuf = Buffer.from(JSON.stringify(header), "utf8");
  const paddedLen = Math.ceil(jsonBuf.length / 4) * 4;
  const padLen = paddedLen - jsonBuf.length;
  const payloadSize = 4 + paddedLen;
  const headerSize = 4 + payloadSize;
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(headerSize, 4);
  prefix.writeUInt32LE(payloadSize, 8);
  prefix.writeUInt32LE(jsonBuf.length, 12);
  return Buffer.concat([prefix, jsonBuf, Buffer.alloc(padLen), mainBuf]);
}

test("ASAR patcher roundtrip: inject hook, verify SHA-256 integrity, and strip cleanly", () => {
  const originalMain = 'console.log("deezer main");\n';
  const asarBuf = makeSyntheticAsar(originalMain);
  const asar = readAsarBuffer(asarBuf);
  assert.equal(getMainSource(asar), originalMain);
  assert.equal(hasCleanDeezerHook(originalMain), false);

  const hook = buildHookSnippet("C:\\DeezerPulse\\mod\\dist\\bundle.js", "C:\\DeezerPulse\\mod\\plugins");
  const patchedBuf = buildPatchedAsarBuffer(asar, originalMain + hook);
  const patched = readAsarBuffer(patchedBuf);
  const patchedMain = getMainSource(patched);

  assert.equal(hasCleanDeezerHook(patchedMain), true);
  assert.equal(patched.header.files.build.files["main.js"].integrity.algorithm, "SHA256");
  assert.equal(patched.header.files.build.files["main.js"].integrity.hash.length, 64);

  const stripped = stripCleanDeezerHook(patchedMain);
  assert.equal(stripped.removed, true);
  assert.equal(stripped.source, originalMain);
});

test("reinstalling and removing the hook reuses the ASAR tail without touching shared data", () => {
  const original = "console.log('original');";
  const hook = buildHookSnippet("bundle.js", "plugins");
  for (const shared of [false, true]) {
    const asar = readAsarBuffer(makeSyntheticAsar(original));
    if (shared) asar.header.files.other = { files: { copy: { offset: "0", size: original.length } } };
    const first = buildPatchedAsarBuffer(asar, original + hook);
    let current = readAsarBuffer(first);
    for (let i = 0; i < 5; i++) {
      const source = stripCleanDeezerHook(getMainSource(current)).source;
      const next = buildPatchedAsarBuffer(current, source + hook);
      assert.equal(next.length, first.length);
      current = readAsarBuffer(next);
      assert.equal(getMainSource(current), original + hook);
    }
    const removed = readAsarBuffer(buildPatchedAsarBuffer(current, original));
    assert.equal(getMainSource(removed), original);
    assert.equal(removed.buffer.length - removed.dataStart, original.length * (shared ? 2 : 1));
    if (shared) {
      const copy = removed.header.files.other.files.copy;
      const start = removed.dataStart + Number(copy.offset);
      assert.equal(removed.buffer.toString("utf8", start, start + copy.size), original);
    }
  }
});

test("Bundle builder produces syntactically valid JS and registers all modules", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cleandeezer-"));
  try {
    const outPath = join(dir, "bundle.js");
    const res = await buildBundle({ outPath });
    assert.ok(res.bytes > 10000);
    assert.ok(res.modules >= 12);

    const code = await readFile(outPath, "utf8");
    // Load the actual bundle with DOMContentLoaded deferred, as during a slow startup.
    const window = { __CD_BRIDGE__: { rpcPort: 48000 } };
    new vm.Script(code).runInNewContext({ window, document: { addEventListener() {} } });
    const cd = window.CleanDeezer;
    const modules = cd.modules;
    assert.equal(modules.get("discord-rpc")._port, 48000);
    const expected = {
      core: ["_injectCoreStyles", "renderPanel", "registerTab", "createScope", "getModuleHealth"],
      flow: ["_startVisualizer", "_openCustomize", "_startNativeFlow", "_renderHistory", "_renderArtistsSection", "_injectStyles"],
      visuals: ["_markFlowFirst", "_startHomeDrag", "_syncCoverAnim"],
      lyrics: ["_animateSyllables", "_toggleFloatWin", "_injectLyricsStyles"],
      reco: ["generateMix", "syncCloudHistory", "getHistorySummary", "saveMixToPlaylist", "openExportedPlaylist"]
    };
    assert.ok(window.__CD_STYLES__?.tokens?.includes("--cd-accent"));
    assert.ok(window.__CD_STYLES__?.core?.includes("#cd-panel"));
    assert.ok(window.__CD_STYLES__?.flow?.includes(".cd-flow-modal"));
    assert.ok(window.__CD_STYLES__?.lyrics?.includes("#cd-player-lyrics-btn"));
    for (const [id, methods] of Object.entries(expected)) {
      const owner = id === "core" ? cd : modules.get(id);
      for (const method of methods) assert.equal(typeof owner?.[method], "function", id + "." + method);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("AudioMath computes smooth equal-power crossfade, normalization gain, and codec label", async () => {
  const audioCode = await readFile(new URL("../mod/client/modules/audio.js", import.meta.url), "utf8");
  const sandbox = { window: { CleanDeezer: { register() {} } } };
  vm.runInNewContext(audioCode, sandbox);
  const A = sandbox.window.CleanDeezerAudioMath;
  assert.ok(A);

  // At midpoint (0.5), equal-power curve stays higher (~0.707) than linear (0.5)
  assert.ok(A.fadeOutFactor(0.5, true) > 0.7);
  assert.equal(A.fadeOutFactor(0.5, false), 0.5);
  assert.ok(A.fadeInFactor(0.5, true) > 0.7);

  // Normalization attenuates loud tracks (negative GAIN) and boosts quiet ones
  assert.ok(A.normalizationMultiplier(-6, -14) < 0.6);
  assert.ok(A.normalizationMultiplier(2, -14) > 1.1);

  assert.equal(A.detectCodecLabel({ filesizeFlac: 1000 }, "FLAC"), "FLAC · Lossless");
  assert.equal(A.detectCodecLabel({ filesizeMp3_320: 1000 }, ""), "MP3 · 320 kbps");
});

test("LyricsMatcher picks best synced LRCLIB candidate in extended mode", async () => {
  const lyrCode = await readFile(new URL("../mod/client/modules/lyrics.js", import.meta.url), "utf8");
  const sandbox = { window: { CleanDeezer: { register() {} } } };
  vm.runInNewContext(lyrCode, sandbox);
  const M = sandbox.window.CleanDeezerLyricsMatcher;
  assert.ok(M);

  const song = { title: "Instant Crush (feat. Julian Casablancas)", artist: "Daft Punk", duration: 337 };
  const picked = M.pickBest(
    [
      { trackName: "Instant Crush", artistName: "Cover Band", duration: 337, syncedLyrics: "[00:01.00]x" },
      { trackName: "Instant Crush", artistName: "Daft Punk", duration: 338, syncedLyrics: "[00:01.00]y" },
      { trackName: "Instant Crush", artistName: "Daft Punk", duration: 338, plainLyrics: "no sync" }
    ],
    song
  );
  assert.equal(picked?.artistName, "Daft Punk");
  assert.equal(M.pickBest([{ trackName: "Unrelated", artistName: "Other", duration: 337,
    syncedLyrics: "dummy" }], song), null);
  assert.ok(picked?.syncedLyrics);
});

test("Discord RPC activity supports locale, showAlbum, showVersion, showButtons and detects button label changes", async () => {
  const { sameActivity, toActivity } = await import("../discord-rpc/activity.mjs");
  const baseMedia = {
    status: "Playing",
    title: "Around the World",
    artist: "Daft Punk",
    album: "Homework",
    duration: 429,
    position: 10,
    metadata: { version: "(Radio Edit)", trackUrl: "https://www.deezer.com/track/1" }
  };
  const act = toActivity(baseMedia, 1_700_000_000_000, { locale: "en", showAlbum: false, showVersion: true, showButtons: false });
  assert.equal(act.details, "Around the World (Radio Edit)");
  assert.equal(act.buttons, undefined);
  assert.ok(act.assets.large_text.includes("Playing"));
  assert.equal(act.assets.large_text.includes("Homework"), false);

  const actRu = toActivity(baseMedia, 1_700_000_000_000, { locale: "ru", showButtons: true });
  const actEn = toActivity(baseMedia, 1_700_000_000_000, { locale: "en", showButtons: true });
  assert.equal(sameActivity(actRu, actEn), false);
});

test("StatsEngine aggregates plays, minutes, and top artists/tracks by period", async () => {
  const statsCode = await readFile(new URL("../mod/client/modules/stats.js", import.meta.url), "utf8");
  const sandbox = { window: { CleanDeezer: { register() {} } } };
  vm.runInNewContext(statsCode, sandbox);
  const S = sandbox.window.CleanDeezerStatsEngine;
  assert.ok(S);

  const now = 1_700_000_000_000;
  const day = 24 * 60 * 60 * 1000;
  const res = S.aggregate(
    [
      { trackId: "1", title: "One More Time", artistId: "10", artist: "Daft Punk", playedSec: 300, outcome: "complete", at: now - 2 * day },
      { trackId: "1", title: "One More Time", artistId: "10", artist: "Daft Punk", playedSec: 300, outcome: "complete", at: now - 1 * day },
      { trackId: "2", title: "Old Track", artistId: "20", artist: "Other", playedSec: 200, outcome: "complete", at: now - 40 * day },
      { trackId: "3", title: "Skipped", artistId: "30", artist: "Skipper", playedSec: 5, outcome: "skip", at: now - 1 * day }
    ],
    { sinceMs: now - 7 * day, topN: 5 }
  );
  assert.equal(res.totalPlays, 2);
  assert.equal(res.totalMinutes, 10);
  assert.equal(res.uniqueArtists, 1);
  assert.equal(res.topArtists[0].name, "Daft Punk");
  assert.equal(res.topTracks[0].title, "One More Time");
});

test("RecoEngine scores recency, penalizes skips, respects blocklists, and diversifies artists", async () => {
  const recoCode = await readFile(new URL("../mod/client/modules/reco.js", import.meta.url), "utf8");
  const sandbox = {
    window: {
      CleanDeezer: { register() {} }
    }
  };
  vm.runInNewContext(recoCode, sandbox);
  const E = sandbox.window.CleanDeezerRecoEngine;
  assert.ok(E);

  const now = 1_700_000_000_000;
  const day = 24 * 60 * 60 * 1000;
  const records = [
    { trackId: "1", title: "A1", artistId: "10", artist: "FavArtist", outcome: "complete", at: now - 2 * day },
    { trackId: "2", title: "A2", artistId: "10", artist: "FavArtist", outcome: "complete", at: now - 3 * day },
    { trackId: "3", title: "B1", artistId: "20", artist: "SkippedArtist", outcome: "skip", at: now - 1 * day },
    { trackId: "4", title: "B2", artistId: "20", artist: "SkippedArtist", outcome: "skip", at: now - 1 * day }
  ];

  const profile = E.buildProfile(records, now);
  const top = E.topArtists(profile, 5);
  assert.equal(top.length, 1);
  assert.equal(top[0].id, "10");

  const candidates = [
    { id: "101", title: "T1", artistId: "10", artist: "FavArtist", baseScore: 1.5 },
    { id: "102", title: "T2", artistId: "10", artist: "FavArtist", baseScore: 1.4 },
    { id: "103", title: "T3", artistId: "10", artist: "FavArtist", baseScore: 1.3 },
    { id: "201", title: "BlockedTrack", artistId: "30", artist: "NewA", baseScore: 5.0 },
    { id: "202", title: "New1", artistId: "30", artist: "NewA", baseScore: 1.2 },
    { id: "301", title: "BlockedArtistTrack", artistId: "40", artist: "BadArtist", baseScore: 5.0 },
    { id: "401", title: "New2", artistId: "50", artist: "NewB", baseScore: 1.1 }
  ];

  const ranked = E.rankCandidates(candidates, {
    profile,
    blockedTracks: new Set(["201"]),
    blockedArtists: new Set(["40"]),
    discovery: 0.4,
    limit: 6,
    now,
    rnd: () => 0.5
  });

  // Blocked items must not appear
  assert.equal(ranked.some((t) => t.id === "201"), false);
  assert.equal(ranked.some((t) => t.artistId === "40"), false);

  // Consecutive same artist should be avoided when alternatives exist
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i].artistId === "10" && ranked[i - 1].artistId === "10") {
      assert.fail("Two tracks from FavArtist appeared back-to-back despite other artists in pool");
    }
  }
});

test("AudioMath EQ presets and sanitizeEqGains clamp values safely", async () => {
  const audioCode = await readFile(new URL("../mod/client/modules/audio.js", import.meta.url), "utf8");
  const sandbox = { window: { CleanDeezer: { register() {} } } };
  vm.runInNewContext(audioCode, sandbox);
  const A = sandbox.window.CleanDeezerAudioMath;
  assert.equal(A.EQ_FREQS.length, 10);
  assert.equal(A.EQ_PRESETS.bass.gains.length, 10);
  const clamped = A.sanitizeEqGains([20, -25, "bad", 3.4]);
  assert.equal(clamped[0], 12);
  assert.equal(clamped[1], -12);
  assert.equal(clamped[2], 0);
  assert.equal(clamped[3], 3.5);
  assert.equal(clamped.length, 10);

  // Logarithmic volume curve
  assert.equal(A.curveVolume(0, 2.5), 0);
  assert.equal(A.curveVolume(1, 2.5), 1);
  assert.ok(A.curveVolume(0.5, 2.5) > 0.15 && A.curveVolume(0.5, 2.5) < 0.2);
  assert.ok(A.curveVolume(0.25, 2.5) < 0.05);
});

test("PlaylistTools.findDuplicates detects duplicate tracks across editions", async () => {
  const plCode = await readFile(new URL("../mod/client/modules/playlist-sort.js", import.meta.url), "utf8");
  const sandbox = { window: { CleanDeezer: { register() {} } } };
  vm.runInNewContext(plCode, sandbox);
  const P = sandbox.window.CleanDeezerPlaylistTools;
  const dups = P.findDuplicates([
    { id: 1, title: "Harder, Better, Faster, Stronger", artist: { name: "Daft Punk" } },
    { id: 2, title: "Around the World", artist: { name: "Daft Punk" } },
    { id: 3, title: "Harder, Better, Faster, Stronger (Remastered)", artist: { name: "Daft Punk" } }
  ]);
  assert.equal(dups.length, 1);
  assert.equal(dups[0].track.id, 3);
});

test("scaffoldPlugin creates manifest.json and index.js and rejects invalid ids", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { scaffoldPlugin } = await import("../mod/patcher.mjs");
  const dir = await mkdtemp(join(tmpdir(), "cd-plug-"));
  try {
    await assert.rejects(() => scaffoldPlugin("../evil", dir));
    const created = await scaffoldPlugin("demo-plugin", dir);
    const manifest = JSON.parse(await readFile(join(created, "manifest.json"), "utf8"));
    assert.equal(manifest.id, "demo-plugin");
    const idx = await readFile(join(created, "index.js"), "utf8");
    assert.ok(idx.includes('id: "demo-plugin"'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ASAR hook snippet is syntactically valid and wires titlebar settings + miniplayer buttons", () => {
  const hook = buildHookSnippet("C:\\DeezerPulse\\mod\\dist\\bundle.js", "C:\\DeezerPulse\\mod\\plugins");
  assert.doesNotThrow(() => new vm.Script(hook));
  assert.ok(hook.includes("/titlebar-action"));
  assert.ok(hook.includes("rpcConfig.controlPort"));
  assert.ok(hook.includes("rpcPort:rpcPort"));
  assert.ok(hook.includes("cd-tb-settings"));
  assert.ok(hook.includes("cd-tb-miniplayer"));
  assert.ok(hook.includes("cd-titlebar-actions"));
  assert.ok(hook.includes("setWindowOpenHandler"));
  assert.ok(hook.includes('details.url==="about:blank"'));
});
