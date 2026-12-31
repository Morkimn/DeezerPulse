(() => {
  const CACHE_KEY = "cd:spicy-lyrics:v1";
  const CACHE_TTL = 7 * 86400000;
  const MAX_CACHE = 40;

  function cleanStr(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/\((?:feat|ft|remaster|deluxe|radio|edit|live|version)[^)]*\)/gi, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function buildLineFromSyllables(rawSyls, fallbackStart, fallbackEnd, opposite = false) {
    const words = [];
    let curWord = null;
    const textParts = [];

    for (let i = 0; i < rawSyls.length; i++) {
      const s = rawSyls[i];
      if (!s || !s.text) continue;
      const start = Number(s.start);
      const end = Number(s.end);
      if (!Number.isFinite(start)) continue;
      const safeEnd = Number.isFinite(end) && end > start ? end : start + 0.18;
      const partText = String(s.text);
      const isPart = Boolean(s.isPartOfWord);
      const spaceAfter = Boolean(s.spaceAfter);

      if (!curWord) {
        curWord = { text: "", spaceAfter: false, start, end: safeEnd, syllables: [] };
        words.push(curWord);
      }
      curWord.syllables.push({ text: partText, start, end: safeEnd });
      curWord.text += partText;
      curWord.start = Math.min(curWord.start, start);
      curWord.end = Math.max(curWord.end, safeEnd);

      textParts.push(partText);
      if (!isPart) {
        if (spaceAfter || i < rawSyls.length - 1) {
          curWord.spaceAfter = spaceAfter;
          if (spaceAfter) textParts.push(" ");
        }
        curWord = null;
      }
    }

    const validWords = words.filter((w) => w.text.trim().length > 0);
    if (!validWords.length) return null;
    const start = Number.isFinite(fallbackStart) ? fallbackStart : validWords[0].start;
    const end = Number.isFinite(fallbackEnd) && fallbackEnd > start
      ? fallbackEnd
      : validWords[validWords.length - 1].end;
    return {
      time: start,
      endTime: end,
      text: textParts.join("").replace(/\s+/g, " ").trim(),
      opposite: Boolean(opposite),
      words: validWords
    };
  }

  function hasRealSyllables(lines) {
    if (!Array.isArray(lines) || lines.length < 2) return false;
    let richLines = 0;
    for (const line of lines) {
      let count = 0;
      let distinctStarts = new Set();
      for (const w of line.words || []) {
        for (const s of w.syllables || []) {
          count++;
          distinctStarts.add(Math.round(s.start * 100));
        }
      }
      if (count >= 2 && distinctStarts.size >= 2) richLines++;
    }
    return richLines >= 2;
  }

  function parseSpicyPayload(payload) {
    const body = payload?.Body || payload;
    if (!body || String(body.Type || "").toLowerCase() !== "syllable") return null;
    const content = Array.isArray(body.Content) ? body.Content : [];
    const lines = [];
    for (const item of content) {
      const lead = item?.Lead;
      const syls = Array.isArray(lead?.Syllables) ? lead.Syllables : [];
      if (!syls.length) continue;
      const mapped = [];
      for (let i = 0; i < syls.length; i++) {
        const s = syls[i];
        const rawText = String(s?.Text ?? "");
        const trimmed = rawText.trim();
        if (!trimmed) continue;
        const isPart = Boolean(s?.IsPartOfWord);
        mapped.push({
          text: trimmed,
          start: Number(s.StartTime),
          end: Number(s.EndTime),
          isPartOfWord: isPart,
          spaceAfter: !isPart && i < syls.length - 1
        });
      }
      const line = buildLineFromSyllables(
        mapped,
        Number(lead.StartTime),
        Number(lead.EndTime),
        Boolean(item?.OppositeAligned)
      );
      if (line) lines.push(line);
    }
    if (!hasRealSyllables(lines)) return null;
    return { mode: "syllable", source: "Spicy Lyrics", lines };
  }

  function parseLyricsPlusPayload(payload) {
    if (!payload || String(payload.type || "").toLowerCase() !== "word") return null;
    const rows = Array.isArray(payload.lyrics) ? payload.lyrics : [];
    const lines = [];
    let primarySinger = null;

    for (const row of rows) {
      const syllabus = Array.isArray(row?.syllabus) ? row.syllabus : [];
      if (!syllabus.length) continue;
      const singer = row?.element?.singer || null;
      if (singer && !primarySinger) primarySinger = singer;
      const opposite = Boolean(singer && primarySinger && singer !== primarySinger);

      const mapped = [];
      for (let i = 0; i < syllabus.length; i++) {
        const s = syllabus[i];
        const rawText = String(s?.text ?? "");
        const hasTrailingSpace = /\s$/.test(rawText);
        const trimmed = rawText.trim();
        if (!trimmed) continue;
        const start = Number(s.time) / 1000;
        const dur = Number(s.duration) / 1000;
        const isLast = i === syllabus.length - 1;
        const isPart = !hasTrailingSpace && !isLast;
        mapped.push({
          text: trimmed,
          start,
          end: start + (Number.isFinite(dur) && dur > 0 ? dur : 0.18),
          isPartOfWord: isPart,
          spaceAfter: hasTrailingSpace && !isLast
        });
      }

      const lineStart = Number(row.time) / 1000;
      const lineEnd = (Number(row.time) + (Number(row.duration) || 0)) / 1000;
      const line = buildLineFromSyllables(mapped, lineStart, lineEnd, opposite);
      if (line) lines.push(line);
    }

    if (!hasRealSyllables(lines)) return null;
    return { mode: "syllable", source: "Spicy / Apple Music", lines };
  }

  function matchesSong(meta, song) {
    if (!meta || !song) return true;
    const gotT = cleanStr(meta.title);
    const wantT = cleanStr(song.title);
    if (gotT && wantT && gotT !== wantT && !gotT.includes(wantT) && !wantT.includes(gotT)) {
      return false;
    }
    const gotA = cleanStr(meta.artist);
    const wantA = cleanStr(song.artist);
    if (gotA && wantA && gotA !== wantA && !gotA.includes(wantA) && !wantA.includes(gotA)) {
      return false;
    }
    return true;
  }

  function readCache(trackId) {
    try {
      const rows = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
      const fresh = rows.filter((r) => r && r.at > Date.now() - CACHE_TTL);
      return fresh.find((r) => r.id === String(trackId)) || null;
    } catch {
      return null;
    }
  }

  function writeCache(trackId, data) {
    try {
      const rows = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]")
        .filter((r) => r && r.at > Date.now() - CACHE_TTL && r.id !== String(trackId));
      rows.unshift({ id: String(trackId), at: Date.now(), data });
      const trimmed = rows.slice(0, MAX_CACHE);
      while (trimmed.length) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed));
          break;
        } catch {
          trimmed.pop();
        }
      }
    } catch {}
  }

  let _spToken = { value: "", exp: 0 };

  async function getSpotifyToken(CD) {
    const cid = String(CD.getSetting("lyrics:spotifyClientId", "") || "").trim();
    const sec = String(CD.getSetting("lyrics:spotifyClientSecret", "") || "").trim();
    if (!cid || !sec) return null;
    if (_spToken.value && Date.now() < _spToken.exp - 30000) return _spToken.value;
    try {
      const res = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        credentials: "omit",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: "Basic " + btoa(`${cid}:${sec}`)
        },
        body: "grant_type=client_credentials"
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (json?.access_token) {
        _spToken = { value: json.access_token, exp: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
        return _spToken.value;
      }
    } catch {}
    return null;
  }

  async function resolveSpotifyId(CD, song, isrc) {
    const token = await getSpotifyToken(CD);
    if (!token) return null;
    const queries = [];
    if (isrc) queries.push(`isrc:${isrc}`);
    if (song.title && song.artist) queries.push(`track:${song.title} artist:${song.artist}`);
    for (const q of queries) {
      try {
        const res = await fetch(
          `https://api.spotify.com/v1/search?type=track&limit=1&q=${encodeURIComponent(q)}`,
          { credentials: "omit", headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) continue;
        const json = await res.json();
        const id = json?.tracks?.items?.[0]?.id;
        if (id) return id;
      } catch {}
    }
    return null;
  }

  async function fetchFromSpicyApi(CD, song, apiKey) {
    let isrc = null;
    if (song.id) {
      const dz = await CD.net.json(`https://api.deezer.com/track/${encodeURIComponent(song.id)}`, {
        ttl: 24 * 60 * 60 * 1000
      }).catch(() => null);
      isrc = dz?.isrc || null;
    }
    const candidates = [];
    const spId = await resolveSpotifyId(CD, song, isrc);
    if (spId) candidates.push(spId);
    if (isrc) candidates.push(isrc);

    for (const id of candidates) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 7000);
        const res = await fetch(`https://api.spicylyrics.org/v1/lyrics/${encodeURIComponent(id)}`, {
          credentials: "omit",
          signal: ctrl.signal,
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        clearTimeout(t);
        if (!res.ok) continue;
        const json = await res.json();
        const parsed = parseSpicyPayload(json);
        if (parsed) return parsed;
      } catch {}
    }
    return null;
  }

  async function fetchFromLyricsPlus(CD, song) {
    if (!song?.title || !song?.artist) return null;
    const params = new URLSearchParams({
      title: song.title,
      artist: song.artist
    });
    if (song.album) params.set("album", song.album);
    if (song.duration) params.set("duration", String(Math.round(song.duration)));

    try {
      const json = await CD.net.json(
        `https://lyricsplus.binimum.org/v2/lyrics/get?${params.toString()}`,
        { ttl: 24 * 60 * 60 * 1000, timeoutMs: 3500 }
      );
      if (!json || !matchesSong(json.metadata, song)) return null;
      return parseLyricsPlusPayload(json);
    } catch {
      return null;
    }
  }

  const SpicyLyrics = {
    CACHE_KEY,
    parseSpicyPayload,
    parseLyricsPlusPayload,
    hasRealSyllables,

    async fetch(CD, song) {
      if (!song?.id) return null;
      const useCache = CD.getSetting("lyrics:cache", true) !== false;
      if (useCache) {
        const hit = readCache(song.id);
        if (hit) return hit.data; // null means negatively cached for this track
      }

      let result = null;
      const apiKey = String(CD.getSetting("lyrics:spicyApiKey", "") || "").trim();
      if (apiKey) {
        result = await fetchFromSpicyApi(CD, song, apiKey);
      }
      if (!result) {
        result = await fetchFromLyricsPlus(CD, song);
      }

      if (useCache) {
        writeCache(song.id, result);
      }
      return result;
    }
  };

  window.CleanDeezerSpicyLyrics = SpicyLyrics;
})();
