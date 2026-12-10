import type { GameEvent, PlayerView } from '../../app';
import type { Speed } from '../../app/controller';
import { quietTable, type Atmosphere } from '../../app/atmosphere';
import { playEventAudio, nearKillLine } from '../audio/events';
import { playSfx, playVoice, type SfxKey, type VoiceKey } from '../audio/bus';
import { player, type Playback } from '../audio/player';

import { voiceRank } from '../audio/policy';
import { addVoiceAccent } from './clock';
import { cardMotion, type CardMotion } from './flights';

export interface Beat {
  key: SfxKey;
  at: number;
  hitMs: number;
  playback?: Playback;
  voice?: VoiceKey;
  accentAt?: number;
  observedFrame?: number;
  ready?: Promise<void>;
  offset?: number;

  flight?: number;
}
export interface Scene {
  start: number;
  beats: Beat[];
  previousTop?: PlayerView['topCard'];
  deal?: {seats: number[]; step: number; flight: number};
  motion?: CardMotion;
  abort: AbortController;
}
export const scenes = new WeakMap<GameEvent, Scene>();

export function createScore() {
  const debug = typeof window !== 'undefined' && new URLSearchParams(window.location?.search).get('debug') === '1';
  function bind(beat: Beat, playback: Playback) {
    beat.playback = playback;
    beat.hitMs = playback.hitMs;
    beat.at = playback.outputStart+playback.hitMs+(beat.offset ?? 0);
    if (debug) window.dispatchEvent(new Event('table-audio-peak'));
  }
  let near = false;
  let previousTop: PlayerView['topCard'] | undefined;
  let current: Scene | undefined;
  let presentationGroup = new AbortController();
  const present = (event: GameEvent, view: PlayerView, speed: Speed, base: number, atmosphere: Atmosphere = quietTable) => {
    const acquiredPower = atmosphere.powerCardIds.length > 0;
    player.adapt(atmosphere.intensity, atmosphere.mood, acquiredPower && 'stinger',speed);
    const scene: Scene = {start:performance.now(), beats:[], abort:new AbortController()};
    const signal = AbortSignal.any([scene.abort.signal,presentationGroup.signal]);
    scene.previousTop = previousTop;
    previousTop = view.topCard;
    current = scene;
    scenes.set(event, scene);
    let duration = base;
    function beat(key: SfxKey, offset: number, voice?: VoiceKey, flight?: number) {
      const hitMs = player.hitMs(key);
      const requested = scene.start + Math.max(offset, hitMs + player.latencyMs + 40);
      const at = voice && base ? player.voiceImpactAt(voice,requested,speed) : requested;
      const b: Beat = {key, at, hitMs, voice, ...(flight !== undefined && {flight})};
      scene.beats.push(b);
      b.ready = playSfx(key, at, signal).then(playback => {
        if (playback) bind(b,playback);
        if (voice && !signal.aborted) playVoice(voice,{
          impactAt:b.at,speed,signal,
          onAccent:debug ? accentAt => {
            b.accentAt = accentAt;
            if (b.observedFrame !== undefined) addVoiceAccent(b);
          } : undefined,
        });
      });

      const tail = key === 'kill.laststand' ? 620
        : key === 'kill.moment' || key === 'kill.warning' ? 320 : Math.min(260,base*.35);
      if (base) duration = Math.max(duration,Math.ceil(at-scene.start+tail));
    }
    if (event.type === 'gameStarted') {
      const seats: number[] = [];

      const rounds = Math.max(...view.seats.map(s => s.handCount));
      for (let i = 0; i < rounds; i++)
        view.seats.forEach((s,n) => { if (i < s.handCount) seats.push(n); });
      const instant = speed === 'instant';
      const step = instant ? 2 : Math.max(22, base / 8);
      const flight = instant ? 220 : Math.max(250,base * .65);
      scene.deal = {seats,step,flight};
      const first = scene.start + flight;
      scene.beats = seats.map((_,i) => ({key:'card.draw',at:first+step*i,hitMs:player.hitMs('card.draw'),offset:i*step}));
      const ready = playSfx('card.draw',first,signal,{count:seats.length,step}).then(playback => {
        if (!playback) return;
        for (const [i,b] of scene.beats.entries()) {
          b.offset = i*(playback.beatSpacing ?? step);
          bind(b,playback);
        }
      });
      scene.beats.forEach(b => { b.ready = ready; });
      return instant ? 490 : flight + step*seats.length + 380;
    }
    const cues: {key:SfxKey; voice?:VoiceKey}[] = [];
    playEventAudio(event, view, near, (key,voice) => { cues.push({key,voice}); }, atmosphere.eggs);

    if (event.type === 'cardPlayed' && ['wild10','wild6','parry8'].includes(event.card.kind) && cues[0]) cues[0].voice = 'vo.power';
    if (acquiredPower) {

      if (!cues.length) cues.push({key:'card.draw'});
      const impact = cues[0];
      if (!impact.voice || voiceRank(impact.voice) < voiceRank('vo.power')) impact.voice = 'vo.power';
    }

    const motion = base > 0 ? cardMotion(event, view, base) : null;
    if (motion) scene.motion = motion;
    const replaced = new Set<SfxKey>(motion?.replaces ?? []);
    let motionVoice: VoiceKey | undefined;
    const remaining: typeof cues = [];
    for (const cue of cues) {
      if (replaced.has(cue.key)) {
        if (cue.voice && (!motionVoice || voiceRank(cue.voice) > voiceRank(motionVoice))) motionVoice = cue.voice;
      } else remaining.push(cue);
    }
    const speaker = remaining.reduce<typeof cues[number] | undefined>((best,cue) =>
      cue.voice && (!best?.voice || voiceRank(cue.voice) > voiceRank(best.voice)) ? cue : best,undefined);
    for (const cue of remaining) {
      const key = cue.key;
      const offset = key === 'card.play' || key === 'card.play.alt' ? base * (event.type === 'cardPlayed' && event.carry ? .35 : .65)
        : key === 'card.carry' ? base * .8
        : ['chain.flip','number.reveal','kill.eye','kill.moment','game.victory','game.defeat','card.shuffle'].includes(key) ? base * .55 : 0;
      beat(key, offset, cue === speaker ? cue.voice : undefined);
    }
    if (motion) {

      const groups = new Map<SfxKey, number[]>();
      motion.flights.forEach((flight, i) => {
        const list = groups.get(flight.sound) ?? [];
        list.push(i);
        groups.set(flight.sound, list);
      });
      for (const [key, indices] of groups) {
        const step = motion.stagger;
        const first = indices[0];
        const offset = motion.flightMs + first * step;
        if (indices.length === 1) { beat(key, offset, first === 0 ? motionVoice : undefined, first); continue; }
        const hitMs = player.hitMs(key);
        const requested = scene.start + Math.max(offset, hitMs + player.latencyMs + 40);
        const voice = first === 0 ? motionVoice : undefined;
        const at = voice && base ? player.voiceImpactAt(voice, requested, speed) : requested;
        const motionBeats = indices.map((flightIndex, n) => {
          const b: Beat = {key, at:at + n*step, hitMs, flight:flightIndex, ...(n === 0 && voice ? {voice} : {})};
          scene.beats.push(b);
          return b;
        });
        const ready = playSfx(key, at, signal, {count:indices.length, step}).then(playback => {
          if (!playback) return;
          for (const [n, b] of motionBeats.entries()) {
            b.offset = n * (playback.beatSpacing ?? step);
            bind(b, playback);
          }
          if (voice && !signal.aborted) playVoice(voice,{
            impactAt:at,speed,signal,
            onAccent:debug ? accentAt => {
              motionBeats[0].accentAt = accentAt;
              if (motionBeats[0].observedFrame !== undefined) addVoiceAccent(motionBeats[0]);
            } : undefined,
          });
        });
        for (const b of motionBeats) b.ready = ready;
        if (base) {
          const tail = Math.min(260, base*.35);
          duration = Math.max(duration, Math.ceil(motionBeats.at(-1)!.at - scene.start + tail));
        }
      }
    }
    if (event.type === 'shuffleDone') beat('card.shuffle', scene.beats[0].at-scene.start);
    near = nearKillLine(view);
    return duration;
  };
  return {present, cancel:() => {
    presentationGroup.abort();
    current?.abort.abort();
    player.cancelPresentationAudio();
    presentationGroup = new AbortController();
  }};
}
