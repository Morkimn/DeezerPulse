import vm from "node:vm";
import { readFileSync } from "node:fs";

function loadRecoEngine() {
  const ctx = vm.createContext({
    window: { CleanDeezer: { register() {} } },
    document: {},
    console,
    Date,
    Math
  });
  for (const rel of ["../mod/client/modules/reco.js", "../mod/client/modules/reco/scorer.js"]) {
    const url = new URL(rel, import.meta.url);
    vm.runInContext(readFileSync(url, "utf8"), ctx, { filename: url.href });
  }
  return ctx.window.CleanDeezerRecoEngine;
}

function makeSyntheticDataset(now) {
  const day = 86400000;
  const records = [];
  const candidates = [];
  // 20 artists: 1..10 liked/completed, 11..15 occasionally played, 16..20 skipped
  for (let a = 1; a <= 20; a++) {
    for (let t = 1; t <= 6; t++) {
      const tid = `${a}0${t}`;
      candidates.push({
        id: tid,
        artistId: String(a),
        artist: `Artist ${a}`,
        title: `Track ${a}-${t}`,
        rank: 500000 - a * 15000 + t * 1000,
        reason: a <= 10 && t % 2 === 0 ? `Из радио Seed ${((a % 3) + 1)}` : `Похоже на Seed ${a}`,
        baseScore: 1
      });
    }
    if (a <= 10) {
      records.push({ trackId: `${a}01`, artistId: String(a), artist: `Artist ${a}`, outcome: "like", at: now - (40 - a) * day });
      records.push({ trackId: `${a}02`, artistId: String(a), artist: `Artist ${a}`, outcome: "complete", at: now - (25 - a) * day });
      records.push({ trackId: `${a}03`, artistId: String(a), artist: `Artist ${a}`, outcome: "complete", at: now - (5 + (a % 4)) * day });
      // Future holdout positives
      records.push({ trackId: `${a}04`, artistId: String(a), artist: `Artist ${a}`, outcome: "like", at: now - (2 - (a % 2)) * day });
      records.push({ trackId: `${a}05`, artistId: String(a), artist: `Artist ${a}`, outcome: "complete", at: now - 12 * 3600000 });
    } else if (a <= 15) {
      records.push({ trackId: `${a}01`, artistId: String(a), artist: `Artist ${a}`, outcome: "partial", at: now - 20 * day });
      records.push({ trackId: `${a}02`, artistId: String(a), artist: `Artist ${a}`, outcome: "complete", at: now - 18 * 3600000 });
    } else {
      records.push({ trackId: `${a}01`, artistId: String(a), artist: `Artist ${a}`, outcome: "skip", at: now - 10 * day });
      records.push({ trackId: `${a}01`, artistId: String(a), artist: `Artist ${a}`, outcome: "skip", at: now - 5 * day });
    }
  }
  return { records, candidates };
}

function loadFromFile(filePath) {
  const raw = JSON.parse(readFileSync(filePath, "utf8"));
  const records = Array.isArray(raw) ? raw : (Array.isArray(raw?.records) ? raw.records : []);
  const byId = new Map();
  for (const r of records) {
    const id = String(r?.trackId || r?.id || "");
    if (!id || byId.has(id)) continue;
    byId.set(id, {
      id,
      artistId: String(r.artistId || ""),
      artist: String(r.artist || ""),
      title: String(r.title || ""),
      rank: Number(r.rank) || 0,
      baseScore: 1
    });
  }
  return { records, candidates: [...byId.values()] };
}

const engine = loadRecoEngine();
const argPath = process.argv[2];
const now = 1700000000000;
const { records, candidates } = argPath ? loadFromFile(argPath) : makeSyntheticDataset(now);
const sorted = records.slice().sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
const splitIdx = Math.max(1, Math.floor(sorted.length * 0.8));
const train = sorted.slice(0, splitIdx);
const testSet = sorted.slice(splitIdx);
const evalNow = (Number(testSet.at(-1)?.at) || now) + 7 * 3600000;

const profile = engine.buildProfile(train, evalNow);
const relevant = new Set(
  testSet
    .filter((r) => r.outcome === "like" || r.outcome === "complete")
    .map((r) => String(r.trackId))
);

const ranked = engine.rankCandidates(candidates, {
  profile,
  limit: 50,
  artistLimit: 4,
  discovery: 0.35,
  balanceDiscovery: true,
  now: evalNow,
  rnd: engine.createRng(42)
});

const ir = engine.evaluateRankingQuality(ranked, relevant, 50);
const mix = engine.evaluateMixMetrics(ranked, profile);

console.log(`Flow+ Offline Eval (${argPath ? argPath : "synthetic dataset"})`);
console.log(`  Train / Test records : ${train.length} / ${testSet.length} (relevant: ${ir.relevantCount})`);
console.log(`  Recall@${ir.k}             : ${(ir.recallAtK * 100).toFixed(1)}% (${ir.hits}/${ir.relevantCount})`);
console.log(`  NDCG@${ir.k}               : ${ir.ndcgAtK.toFixed(4)}`);
console.log(`  Artist diversity     : ${(mix.artistDiversity * 100).toFixed(1)}% (${mix.uniqueArtists} artists in ${mix.count} tracks)`);
console.log(`  Discovery ratio      : ${(mix.discoveryRatio * 100).toFixed(1)}%`);
console.log(`  Skipped overlap      : ${mix.skippedOverlap}`);
