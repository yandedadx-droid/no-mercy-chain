import type { VoiceKey } from './bus';

export function acceptSfx(times: Map<string, number>, key: string, now: number) {
  if (now - (times.get(key) ?? -Infinity) < 60) return false;
  times.set(key, now);
  return true;
}
export const speech = {gapMs:600, repeatMs:8000, fadeMs:80, accentMs:115, attackMs:120, releaseMs:400, queueLimit:2} as const;
export function voiceRank(key: VoiceKey, humanPrompt = false) {
  if (humanPrompt) return 6;
  switch (key) {
    case 'vo.victory': case 'vo.defeat': return 5;
    case 'vo.eliminated': return 4;
    case 'vo.killmoment': case 'vo.deatheye': case 'vo.laststand': return 3;
    case 'vo.power': case 'vo.overkill': case 'vo.revenge': case 'vo.combo': case 'vo.photofinish': return 2;
    default: return 1;
  }
}
export function voiceDelay(rank: number, active: number, elapsedMs: number) {
  return rank <= active ? Infinity : Math.max(0, speech.gapMs - elapsedMs);
}
