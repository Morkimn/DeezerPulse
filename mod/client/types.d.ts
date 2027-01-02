/**
 * Ambient TypeScript definitions for CleanDeezer / DeezerPulse runtime contracts.
 */

interface CDSong {
  id: string;
  title: string;
  version: string;
  artistId: string;
  artist: string;
  albumId: string;
  album: string;
  cover: string;
  duration: number;
  explicit: boolean;
  gain: number | null;
  filesizeFlac: number;
  filesizeMp3_320: number;
  filesizeMp3_128: number;
  rawQuality: string | number | null;
}

interface CDPlayerState {
  song: CDSong | null;
  position: number;
  duration: number;
  playing: boolean;
  volume: number | null;
  audioFormat: string | number | null;
  index: number;
  count: number;
}

interface CDAdapterHealth {
  ok: boolean;
  player: boolean;
  control: boolean;
  audio: boolean;
  playerBar: boolean;
  sidebar: boolean;
}

interface CDDeezerAdapter {
  readonly SELECTORS: Readonly<Record<string, string>>;
  raw(): any | null;
  findAudio(): HTMLAudioElement | null;
  health(): CDAdapterHealth;
  song(rawSong: any): CDSong | null;
  coverUrl(md5: string, size?: number): string;
  state(): CDPlayerState | null;
  beginPlayback(): symbol;
  play(ids: Array<string | number>, index?: number): boolean;
  queue(ids: Array<string | number>): boolean;
  queueNext(ids: Array<string | number>, onFallback?: () => void): boolean;
  pause(): boolean;
  togglePlay(): boolean;
  prev(): boolean;
  next(): boolean;
  setVolume(val: number): boolean;
  seek(seconds: number): boolean;
}

interface CDScope {
  readonly ownerId: string;
  readonly disposed: boolean;
  readonly size: number;
  add(cleanup: () => void): () => void;
  guard<T extends (...args: any[]) => any>(label: string, fn: T): T;
  on(event: string, fn: (payload?: any) => void): () => void;
  every(ms: number, fn: (state?: CDPlayerState | null) => void, visual?: boolean): () => void;
  listen(target: EventTarget | null, event: string, fn: EventListener, opts?: AddEventListenerOptions | boolean): () => void;
  timeout(fn: () => void, ms: number): () => void;
  interval(fn: () => void, ms: number): () => void;
  style(id: string, css: string): () => void;
  dispose(): void;
}

interface CDModuleHealth {
  active: boolean;
  status: "active" | "stopped" | "error";
  setupMs: number;
  scopeSize: number;
  errors: number;
  lastError: { at: number; context: string; message: string } | null;
}

interface CDModule {
  id: string;
  title: string;
  description?: string;
  defaultEnabled?: boolean;
  active?: boolean;
  _scope?: CDScope | null;
  setup?(cd: CleanDeezerAPI, scope?: CDScope | null): void;
  teardown?(cd: CleanDeezerAPI): void;
}

interface CleanDeezerAPI {
  version: string;
  revision: string;
  modules: Map<string, CDModule>;
  tabs: Map<string, any>;
  listeners: Map<string, Set<Function>>;
  dz: CDDeezerAdapter;
  adapter: CDDeezerAdapter;
  log(...args: any[]): void;
  diag(...args: any[]): void;
  esc(str: unknown): string;
  getSetting<T>(key: string, fallback: T): T;
  setSetting(key: string, value: unknown): void;
  on(event: string, fn: (payload?: any) => void): () => void;
  emit(event: string, payload?: any): void;
  every(ms: number, fn: (state?: CDPlayerState | null) => void, visual?: boolean): () => void;
  addStyle(id: string, css: string): HTMLStyleElement | undefined;
  removeStyle(id: string): void;
  toast(message: string, durationMs?: number): void;
  register(mod: CDModule): void;
  createScope(ownerId?: string): CDScope;
  recordModuleError(id: string, context: string, err: unknown): void;
  getModuleHealth(): Record<string, CDModuleHealth>;
  enhanceSelect(sel: HTMLSelectElement, opts?: { flex?: boolean; compact?: boolean } | null): HTMLElement | null;
}

interface Window {
  CleanDeezer: CleanDeezerAPI;
  __CD_STYLES__?: Record<string, string>;
}
