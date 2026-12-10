import type { Skin } from '../../app/settings';

export interface LoadingCue {
  file: string;
  hitMs: number;
}

export interface LoadingManifest {
  loading?: Partial<Record<Skin, Partial<LoadingCue>>>;
  sfx?: Partial<Record<'alloy' | 'glass', Record<string, {file?: unknown}>>>;
}

export interface LoadingPreloadOptions {
  skin: Skin;
  baseUrl?: string;
  manifestUrl?: string;
  loadingCue?: LoadingCue;
  audioPack?: 'alloy' | 'glass';
  onCue?: (cue: LoadingCue, url: string) => void;
  signal?: AbortSignal;
  backgroundUrls?: readonly string[];
  cardUrls?: readonly string[];
  fontFamilies?: readonly string[];
  timeoutMs?: number;
  onProgress?: (progress: LoadingPreloadProgress) => void;
}

export interface LoadingPreloadProgress {
  completed: number;
  total: number;
  percent: number;
}

export interface LoadingPreloadResult extends LoadingPreloadProgress {
  cue: LoadingCue;
  cueUrl: string;
  failures: number;
}

const fallbackCues: Record<Skin, LoadingCue> = {
  comic: {file: 'audio/music/_loading/comic.m4a', hitMs: 1757},
  vintage: {file: 'audio/music/_loading/vintage.m4a', hitMs: 1878},
};

export const defaultLoadingCue = (skin: Skin) => ({...fallbackCues[skin]});

export function assetUrl(baseUrl: string, file: string) {
  if (/^(?:[a-z]+:)?\/\//i.test(file) || file.startsWith('data:')) return file;
  const base = baseUrl.endsWith('/') || baseUrl.length === 0 ? baseUrl : baseUrl + '/';
  return base + file.replace(/^\/+/, '');
}

export function loadingCueFromManifest(manifest: LoadingManifest | null | undefined, skin: Skin) {
  const raw = manifest?.loading?.[skin];
  if (typeof raw?.file === 'string' && typeof raw.hitMs === 'number' && Number.isFinite(raw.hitMs)) {
    return {file:raw.file, hitMs:Math.max(0, raw.hitMs)};
  }
  return defaultLoadingCue(skin);
}

async function loadImage(url: string) {
  if (typeof Image === 'undefined') return;
  const image = new Image();
  image.src = url;
  await image.decode();
}

async function warmFile(url: string, signal?: AbortSignal) {
  const response = await fetch(url, {signal});
  if (!response.ok) throw Error(String(response.status));
  await response.arrayBuffer();
}

async function readManifest(url: string, timeoutMs: number): Promise<LoadingManifest | undefined> {
  if (typeof fetch !== 'function') return undefined;
  const controller = typeof AbortController === 'undefined' ? undefined : new AbortController();
  const timer = controller ? globalThis.setTimeout(() => controller.abort(), Math.max(50, timeoutMs)) : undefined;
  try {
    const response = await fetch(url, controller ? {signal:controller.signal} : undefined);
    if (!response.ok) return undefined;
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') return undefined;
    return data as LoadingManifest;
  } catch {
    return undefined;
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

export async function preloadLoadingAssets(options: LoadingPreloadOptions): Promise<LoadingPreloadResult> {
  const timeoutMs = Math.max(100, options.timeoutMs ?? 900);
  const baseUrl = options.baseUrl ?? '';
  const manifest = options.loadingCue ? undefined : await readManifest(
    options.manifestUrl ?? assetUrl(baseUrl, 'audio/manifest.json'), timeoutMs);
  const cue = options.loadingCue ?? loadingCueFromManifest(manifest, options.skin);
  const images = [...(options.backgroundUrls ?? []), ...(options.cardUrls ?? [])];
  const url = (file: string) => assetUrl(baseUrl, file);
  const cueUrl = url(cue.file);
  options.onCue?.(cue, cueUrl);
  const clips = Object.values(manifest?.sfx?.[options.audioPack ?? 'alloy'] ?? {});
  const sfxFiles = clips.flatMap(clip => typeof clip.file === 'string' ? [clip.file] : []);
  const fonts = options.fontFamilies ?? ['16px "Smiley Sans"', '16px "Noto Sans SC"'];
  const total = images.length + fonts.length + sfxFiles.length + 1;
  let completed = 0;
  let failures = 0;
  const progress = () => {
    completed += 1;
    options.onProgress?.({completed, total, percent:Math.round(completed / total * 100)});
  };
  const settle = async (task: Promise<void>) => {
    try { await task; } catch { failures += 1; } finally { progress(); }
  };
  if (options.signal?.aborted) return {completed, total, percent:0, cue, cueUrl, failures};
  const warmSfx = async () => {
    for (let i = 0; i < sfxFiles.length && !options.signal?.aborted; i += 6) {
      await Promise.all(sfxFiles.slice(i, i + 6).map(file => settle(warmFile(url(file), options.signal))));
    }
  };
  await Promise.all([
    ...images.map(file => settle(loadImage(url(file)))),
    ...fonts.map(font => settle(typeof document !== 'undefined' ? document.fonts.load(font).then(() => {}) : Promise.resolve())),
    settle(warmFile(cueUrl, options.signal)),
    warmSfx(),
  ]);
  return {completed, total, percent:Math.round(completed / total * 100), cue, cueUrl, failures};
}
