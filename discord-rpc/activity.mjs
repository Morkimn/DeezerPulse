const MAX_TEXT_LENGTH = 128;
const MAX_URL_LENGTH = 256;
const MAX_DURATION_SECONDS = 86400;
const DEEZER_HOME_URL = "https://www.deezer.com/";

export const STATUS_DISPLAY_TYPES = Object.freeze({
  app: 0,
  artist: 1,
  track: 2
});

export const DEFAULT_ICONS = Object.freeze({
  playing: "https://img.icons8.com/ios-filled/100/ffffff/play--v1.png",
  paused: "https://img.icons8.com/ios-filled/100/ffffff/pause--v1.png"
});

export function discordText(value, maxLength = MAX_TEXT_LENGTH) {
  if (typeof value !== "string") return "";
  const cleaned = value.replace(/[\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const chars = [...cleaned];
  if (chars.length === 1) return `${cleaned}\u3164`;
  if (chars.length <= maxLength) return cleaned;
  return `${chars.slice(0, maxLength - 1).join("")}…`;
}

function safeHttpsUrl(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed.startsWith("https://") || trimmed.length > MAX_URL_LENGTH) return undefined;
  return trimmed;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${minutes}:${pad(secs)}`;
}

function resolveStatusDisplayType(mode, { hasArtist, hasTitle }) {
  if (mode === "app") return STATUS_DISPLAY_TYPES.app;
  if (mode === "track") return hasTitle ? STATUS_DISPLAY_TYPES.track : STATUS_DISPLAY_TYPES.app;
  if (hasArtist) return STATUS_DISPLAY_TYPES.artist;
  return hasTitle ? STATUS_DISPLAY_TYPES.track : STATUS_DISPLAY_TYPES.app;
}

export function toActivity(media, now = Date.now(), options = {}) {
  const status = media?.status;
  if (status !== "Playing" && status !== "Paused") return null;

  const metadata = media.metadata ?? options.metadata ?? null;
  const locale = options.locale === "en" ? "en" : "ru";
  const L = locale === "en"
    ? { listen: "Listen on Deezer", paused: "Paused", playing: "Playing" }
    : { listen: "Слушать в Deezer", paused: "На паузе", playing: "Воспроизведение" };

  const showAlbum = options.showAlbum ?? true;
  const showVersion = options.showVersion ?? true;
  const showButtons = options.showButtons ?? true;

  let rawTitle = media.title || metadata?.title || "";
  const version = typeof metadata?.version === "string" ? metadata.version.trim() : "";
  if (showVersion && version && rawTitle && !rawTitle.toLowerCase().includes(version.toLowerCase())) {
    rawTitle = `${rawTitle} ${version}`;
  }
  const title = discordText(rawTitle);
  if (!title) return null;

  const artist = discordText(media.artist || metadata?.artist);
  const album = showAlbum ? discordText(media.album || metadata?.album) : "";
  const isPaused = status === "Paused";

  const rawDuration = Number.isFinite(media.duration) && media.duration > 0 && media.duration <= MAX_DURATION_SECONDS
    ? media.duration
    : (Number.isFinite(metadata?.duration) && metadata.duration > 0 && metadata.duration <= MAX_DURATION_SECONDS
        ? metadata.duration
        : undefined);

  const rawPosition = Number.isFinite(media.position) && media.position >= 0 &&
      (rawDuration === undefined || media.position <= rawDuration)
    ? media.position
    : undefined;

  const durationLabel = rawDuration !== undefined ? formatDuration(rawDuration) : "";
  const positionLabel = rawPosition !== undefined ? formatDuration(rawPosition) : "";

  const trackUrl = safeHttpsUrl(metadata?.trackUrl);
  const artistUrl = safeHttpsUrl(metadata?.artistUrl);
  const albumUrl = safeHttpsUrl(metadata?.albumUrl);
  const coverUrl = safeHttpsUrl(metadata?.coverUrl);

  const showSmallIcon = options.showSmallIcon ?? true;
  const playIcon = options.playIcon ?? DEFAULT_ICONS.playing;
  const pauseIcon = options.pauseIcon ?? DEFAULT_ICONS.paused;

  const activity = {
    type: 2,
    status_display_type: resolveStatusDisplayType(options.statusDisplay ?? "artist", {
      hasArtist: Boolean(artist),
      hasTitle: Boolean(title)
    }),
    details: title,
    ...(trackUrl && { details_url: trackUrl }),
    ...(artist && { state: artist }),
    ...(artist && artistUrl && { state_url: artistUrl }),
    ...(showButtons && { buttons: [{ label: L.listen, url: trackUrl ?? DEEZER_HOME_URL }] }),
    instance: false
  };

  let largeText;
  if (isPaused) {
    const timePart = positionLabel && durationLabel
      ? `${positionLabel} / ${durationLabel}`
      : durationLabel;
    const parts = [L.paused, timePart, album].filter(Boolean);
    largeText = discordText(parts.join(" · "));
  } else if (album) {
    largeText = album;
  } else if (durationLabel) {
    largeText = discordText(`${L.playing} · ${durationLabel}`);
  } else {
    largeText = "Deezer";
  }

  const assets = {};
  if (coverUrl) assets.large_image = coverUrl;
  if (largeText) assets.large_text = largeText;
  if (albumUrl) assets.large_url = albumUrl;

  if (showSmallIcon) {
    if (isPaused) {
      if (pauseIcon) assets.small_image = pauseIcon;
      const pauseParts = [L.paused, positionLabel && durationLabel ? `${positionLabel} / ${durationLabel}` : durationLabel].filter(Boolean);
      assets.small_text = discordText(pauseParts.join(" · "));
    } else {
      if (playIcon) assets.small_image = playIcon;
      const playParts = [L.playing, durationLabel].filter(Boolean);
      assets.small_text = discordText(playParts.join(" · "));
    }
  }

  if (Object.keys(assets).length > 0) {
    activity.assets = assets;
  }

  if (!isPaused && rawPosition !== undefined && rawDuration !== undefined && rawPosition < rawDuration) {
    const start = Math.round((now - rawPosition * 1000) / 1000);
    activity.timestamps = { start, end: start + Math.round(rawDuration) };
  }

  return activity;
}

export function sameActivity(previous, next) {
  if (!previous || !next) return previous === next;
  if (
    previous.type !== next.type ||
    previous.status_display_type !== next.status_display_type ||
    previous.details !== next.details ||
    previous.details_url !== next.details_url ||
    previous.state !== next.state ||
    previous.state_url !== next.state_url
  ) {
    return false;
  }

  const prevAssets = previous.assets ?? {};
  const nextAssets = next.assets ?? {};
  if (
    prevAssets.large_image !== nextAssets.large_image ||
    prevAssets.large_text !== nextAssets.large_text ||
    prevAssets.large_url !== nextAssets.large_url ||
    prevAssets.small_image !== nextAssets.small_image ||
    prevAssets.small_text !== nextAssets.small_text
  ) {
    return false;
  }

  const prevBtn = previous.buttons?.[0];
  const nextBtn = next.buttons?.[0];
  if (prevBtn?.url !== nextBtn?.url || prevBtn?.label !== nextBtn?.label) return false;

  if (!previous.timestamps || !next.timestamps) {
    return previous.timestamps === next.timestamps;
  }

  return Math.abs(previous.timestamps.start - next.timestamps.start) <= 2 &&
    Math.abs(previous.timestamps.end - next.timestamps.end) <= 2;
}
