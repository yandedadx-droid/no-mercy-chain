import { player, type VoiceOptions } from './player';
export type SfxKey =
  | `ui.${'click' | 'confirm' | 'cancel' | 'hover'}`
  | `card.${'draw' | 'play' | 'carry' | 'shuffle' | 'discard'}`
  | `chain.${'start' | 'plus' | 'pass' | 'counter' | 'parry' | 'dodge' | 'lock' | 'verdict' | 'flip' | 'take'}`
  | `kill.${'warning' | 'moment' | 'eye' | 'laststand' | 'backlash' | 'eliminated'}`
  | 'killline.drop' | `coin.${'mercy' | 'malice' | 'payout'}`
  | `number.${'duel' | 'reveal' | 'swap' | 'shuffle'}` | 'turn.yours' | 'uno.call' | 'game.victory' | 'game.defeat'

  | `egg.${'combo' | 'overkill' | 'revenge' | 'photofinish'}`
  | 'card.play.alt' | 'chain.plus.alt';
export type VoiceKey = `vo.${'chain' | 'plus2' | 'plus4' | 'plus6' | 'plus10' | 'counter' | 'parry' |
  'dodge' | 'lock' | 'verdict' | 'take' | 'killmoment' | 'deatheye' | 'laststand' | 'eliminated' |
  'uno' | 'mercy' | 'malice' | 'duel' | 'swap' | 'bigshuffle' | 'victory' | 'defeat' | 'yourturn' |
  'power' | 'overkill' | 'revenge' | 'combo' | 'photofinish'}`;

let calls: readonly (SfxKey | VoiceKey)[] = [];
const listeners = new Set<() => void>();
export const recentCalls = () => calls;
export function subscribeAudio(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function record(key: SfxKey | VoiceKey) {
  calls = [...calls.slice(-19), key];
  listeners.forEach(listener => listener());
}
export function playSfx(key: SfxKey, peakAt?: number, signal?: AbortSignal, train?: {count:number; step:number}) {
  record(key);
  return player.sfx(key, peakAt, signal, train).catch(() => {  });
}
export function playVoice(key: VoiceKey, options?: VoiceOptions) {
  record(key);
  void player.speak(key,options).catch(() => {  });
}
export const readMuted = () => player.settings.muted;
export const storeMuted = (muted: boolean) => player.update({muted});
