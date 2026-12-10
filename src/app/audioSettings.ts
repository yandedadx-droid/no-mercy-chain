export type Pack = 'alloy' | 'glass';
export type AudioSettings = {
  master: number; music: number; sfx: number; voice: number;
  calibrationMs: number;
  pack: Pack | 'auto'; voiceEnabled: boolean; muted: boolean; playing: boolean;

  sfxEnabled: boolean;

  musicAdaptive: MusicAdaptive;
  station: string;
};
export type MusicAdaptive = 'off' | 'subtle' | 'full';
const defaults: AudioSettings = {
  calibrationMs: 0, master: .75, music: .45, sfx: .85, voice: 1, pack: 'auto',
  voiceEnabled: true, muted: false, playing: true, sfxEnabled: true, musicAdaptive: 'full', station: '',
};
const key = 'nomercy.audio.settings';
type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;
export function loadSettings(storage?: StorageAccess): AudioSettings {
  const result = {...defaults};
  try {
    if (!storage && typeof window === 'undefined') return result;
    storage ??= window.localStorage;
    result.muted = storage.getItem('nomercy.audio.muted') === 'true';
    const data = JSON.parse(storage.getItem(key) ?? '{}') as Partial<AudioSettings>;
    for (const field of ['master','music','sfx','voice'] as const) {
      const value = data[field];
      if (typeof value === 'number' && Number.isFinite(value)) result[field] = Math.max(0, Math.min(1, value));
    }
    for (const field of ['voiceEnabled','muted','playing','sfxEnabled'] as const) {
      const value = data[field];
      if (typeof value === 'boolean') result[field] = value;
    }
    if (Number.isFinite(data.calibrationMs)) result.calibrationMs = clampCalibration(data.calibrationMs!);
    if (data.pack === 'alloy' || data.pack === 'glass') result.pack = data.pack;
    if (typeof data.station === 'string') result.station = data.station;
    if (data.musicAdaptive === 'off' || data.musicAdaptive === 'subtle' || data.musicAdaptive === 'full') result.musicAdaptive = data.musicAdaptive;
  } catch {}
  return result;
}
export function saveSettings(settings: AudioSettings, storage?: StorageAccess) {
  try { (storage ?? localStorage).setItem(key, JSON.stringify(settings)); } catch {}
}

export function clampCalibration(ms: number) { return Math.max(-200, Math.min(200, Math.round(ms))); }

export const nativeIntensity = .375;
export function adaptIntensity(intensity: number, mode: MusicAdaptive) {
  if (mode === 'off') return nativeIntensity;
  if (mode === 'subtle') return nativeIntensity + (intensity - nativeIntensity) * .5;
  return intensity;
}
