const DEEZER_SEARCH_URL = "https://api.deezer.com/search";
const DEFAULT_TIMEOUT_MS = 2500;
const DEFAULT_MAX_CACHE = 250;

export function normalizeQueryPart(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\((?:feat|ft|with)\.?[^)]*\)/gi, " ")
    .replace(/\[(?:feat|ft|with)\.?[^\]]*\]/gi, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function splitArtists(value) {
  if (typeof value !== "string") return [];
  return value
    .split(/(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b|\bx\b)/i)
    .map((part) => normalizeQueryPart(part))
    .filter(Boolean);
}

function scoreCandidate(item, query) {
  if (!item || typeof item !== "object") return -1;
  const itemTitle = normalizeQueryPart(item.title || item.title_short || "");
  const itemTitleShort = normalizeQueryPart(item.title_short || "");
  const itemArtist = normalizeQueryPart(item.artist?.name || "");
  const itemAlbum = normalizeQueryPart(item.album?.title || "");

  const wantTitle = normalizeQueryPart(query.title || "");
  const wantArtist = normalizeQueryPart(query.artist || "");
  const wantArtists = splitArtists(query.artist || "");
  const wantAlbum = normalizeQueryPart(query.album || "");

  let score = 0;

  if (wantTitle) {
    if (itemTitle === wantTitle || itemTitleShort === wantTitle) score += 100;
    else if (itemTitle.includes(wantTitle) || wantTitle.includes(itemTitle)) score += 55;
  }

  if (wantArtist) {
    if (itemArtist === wantArtist) score += 80;
    else if (wantArtists.includes(itemArtist)) score += 65;
    else if (itemArtist.includes(wantArtist) || wantArtist.includes(itemArtist)) score += 45;
    else if (wantArtists.some((a) => itemArtist.includes(a) || a.includes(itemArtist))) score += 35;
  }

  if (wantAlbum && itemAlbum) {
    if (itemAlbum === wantAlbum) score += 30;
    else if (itemAlbum.includes(wantAlbum) || wantAlbum.includes(itemAlbum)) score += 15;
  }

  if (Number.isFinite(query.duration) && query.duration > 35 && Number.isFinite(item.duration)) {
    const diff = Math.abs(item.duration - query.duration);
    if (diff <= 3) score += 25;
    else if (diff <= 10) score += 10;
  }

  if (item.album?.cover_big || item.album?.cover_medium || item.album?.cover_xl) {
    score += 5;
  }

  return score;
}

function toHttpsUrl(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed.startsWith("https://")) return undefined;
  return trimmed;
}

function extractTrackMetadata(item) {
  if (!item || typeof item !== "object") return null;
  const coverUrl = toHttpsUrl(
    item.album?.cover_big ||
    item.album?.cover_xl ||
    item.album?.cover_medium ||
    item.artist?.picture_big
  );
  const trackUrl = toHttpsUrl(item.link) || (item.id ? `https://www.deezer.com/track/${item.id}` : undefined);
  const artistUrl = toHttpsUrl(item.artist?.link) || (item.artist?.id ? `https://www.deezer.com/artist/${item.artist.id}` : undefined);
  const albumUrl = item.album?.id ? `https://www.deezer.com/album/${item.album.id}` : undefined;

  return {
    id: item.id ?? undefined,
    title: typeof item.title === "string" ? item.title : undefined,
    version: typeof item.title_version === "string" && item.title_version.trim() ? item.title_version.trim() : undefined,
    artist: typeof item.artist?.name === "string" ? item.artist.name : undefined,
    album: typeof item.album?.title === "string" ? item.album.title : undefined,
    coverUrl,
    trackUrl,
    artistUrl,
    albumUrl,
    duration: Number.isFinite(item.duration) && item.duration > 0 ? item.duration : undefined
  };
}

export function pickBestTrack(items, query) {
  if (!Array.isArray(items) || items.length === 0) return null;
  let best = null;
  let bestScore = -1;
  for (const item of items) {
    const score = scoreCandidate(item, query);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  if (!best || bestScore < 40) return null;
  return extractTrackMetadata(best);
}

async function fetchSearch(queryText, { fetchImpl, timeoutMs, signal }) {
  const url = `${DEEZER_SEARCH_URL}?q=${encodeURIComponent(queryText)}&limit=5`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Deezer API timeout")), timeoutMs);
  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return [];
    const payload = await response.json();
    return Array.isArray(payload?.data) ? payload.data : [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function lookupTrackMetadata(media, {
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal
} = {}) {
  const title = typeof media?.title === "string" ? media.title.trim() : "";
  const artist = typeof media?.artist === "string" ? media.artist.trim() : "";
  if (!title) return null;

  const queries = [];
  if (artist) queries.push(`${artist} ${title}`);
  const primaryArtist = artist.split(/[,;&/]/)[0]?.trim();
  if (primaryArtist && primaryArtist !== artist) {
    queries.push(`${primaryArtist} ${title}`);
  }
  if (!artist) queries.push(title);

  for (const queryText of queries) {
    if (signal?.aborted) return null;
    try {
      const items = await fetchSearch(queryText, { fetchImpl, timeoutMs, signal });
      const match = pickBestTrack(items, media);
      if (match) return match;
    } catch {
      return null;
    }
  }

  return null;
}

export function trackCacheKey(media) {
  const title = normalizeQueryPart(media?.title || "");
  if (!title) return "";
  const artist = normalizeQueryPart(media?.artist || "");
  const album = normalizeQueryPart(media?.album || "");
  return `${artist}::${title}::${album}`;
}

export function createMetadataResolver({
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxCache = DEFAULT_MAX_CACHE,
  now = Date.now
} = {}) {
  const cache = new Map();
  const inFlight = new Map();

  function setCache(key, value) {
    if (cache.has(key)) cache.delete(key);
    // The media reader polls every 250 ms. Back off briefly on misses.
    cache.set(key, { value, expires: value ? Infinity : now() + 15000 });
    if (cache.size > maxCache) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }

  return {
    getCached(media) {
      const key = trackCacheKey(media);
      if (!key || !cache.has(key)) return undefined;
      const entry = cache.get(key);
      cache.delete(key);
      if (entry.expires <= now()) return undefined;
      cache.set(key, entry);
      return entry.value;
    },

    async resolve(media, { signal } = {}) {
      const key = trackCacheKey(media);
      if (!key) return null;
      const cached = this.getCached(media);
      if (cached !== undefined) return cached;

      const pending = inFlight.get(key);
      if (pending && !pending.signal?.aborted) return pending.promise;

      const promise = lookupTrackMetadata(media, { fetchImpl, timeoutMs, signal })
        .then((result) => {
          if (!signal?.aborted) setCache(key, result);
          return result;
        })
        .catch(() => null)
        .finally(() => {
          if (inFlight.get(key)?.promise === promise) inFlight.delete(key);
        });

      inFlight.set(key, { promise, signal });
      return promise;
    }
  };
}

export function createMetadataLookup(resolver, onReady, graceMs) {
  let active;
  return {
    get waitUntil() { return active?.waitUntil ?? 0; },
    update(media, enabled) {
      const playable = media?.status === "Playing" || media?.status === "Paused";
      const key = enabled && playable ? trackCacheKey(media) : "";
      if (key && key === active?.key) return;
      active?.controller.abort();
      active = null;
      if (!key || resolver.getCached(media) !== undefined) return;

      const controller = new AbortController();
      const job = active = { key, controller, waitUntil: Date.now() + graceMs };
      return resolver.resolve(media, { signal: controller.signal }).then(() => {
        if (active !== job) return;
        active = null;
        onReady();
      });
    }
  };
}
