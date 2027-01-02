  /* ---------- Pure Deterministic Flow+ Scoring & Metrics ---------- */
  (function () {
    const RecoEngine = window.CleanDeezerRecoEngine;
    if (!RecoEngine) return;

    /**
     * Deterministic Mulberry32 PRNG for reproducible offline benchmarks & tests.
     * @param {number} seed
     * @returns {() => number}
     */
    function createRng(seed = 1) {
      let a = (Number(seed) >>> 0) || 1;
      return function next() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    /**
     * Pure offline quality metrics for a generated Flow+ tracklist.
     * @param {Array<{ id: string, artistId?: string, artist?: string }>} tracks
     * @param {{ tracks?: Map<string, any>, artists?: Map<string, any> }} [profile]
     */
    function evaluateMixMetrics(tracks, profile = null) {
      const list = Array.isArray(tracks) ? tracks : [];
      const n = list.length;
      if (!n) {
        return {
          count: 0,
          uniqueTracks: 0,
          uniqueArtists: 0,
          artistDiversity: 0,
          maxArtistCount: 0,
          minArtistGap: Infinity,
          discoveryRatio: 0,
          skippedOverlap: 0
        };
      }
      const seenTracks = new Set();
      const artistCounts = new Map();
      const lastArtistPos = new Map();
      let minArtistGap = Infinity;
      let discoveryCount = 0;
      let skippedOverlap = 0;

      for (let i = 0; i < n; i++) {
        const t = list[i];
        const tid = String(t?.id || "");
        if (tid) seenTracks.add(tid);
        const aid = String(t?.artistId || t?.artist || "").toLowerCase();
        if (aid) {
          artistCounts.set(aid, (artistCounts.get(aid) || 0) + 1);
          if (lastArtistPos.has(aid)) {
            minArtistGap = Math.min(minArtistGap, i - lastArtistPos.get(aid));
          }
          lastArtistPos.set(aid, i);
        }
        const profTrack = profile?.tracks?.get?.(tid);
        const isKnown = Boolean(profTrack && (profTrack.plays > 0 || profTrack.likes > 0));
        if (!isKnown) discoveryCount++;
        if (profTrack && profTrack.skips > 0 && profTrack.likes === 0) skippedOverlap++;
      }

      const maxArtistCount = artistCounts.size ? Math.max(...artistCounts.values()) : 0;
      return {
        count: n,
        uniqueTracks: seenTracks.size,
        uniqueArtists: artistCounts.size,
        artistDiversity: artistCounts.size / n,
        maxArtistCount,
        minArtistGap,
        discoveryRatio: discoveryCount / n,
        skippedOverlap
      };
    }

    Object.assign(RecoEngine, {
      createRng,
      evaluateMixMetrics
    });
  })();
