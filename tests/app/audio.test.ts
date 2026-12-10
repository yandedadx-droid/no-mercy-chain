import { expect, it } from 'vitest';
import { fadeDelay, nextIndex } from '../../src/ui/audio/radio';
import { acceptSfx, voiceDelay, voiceRank } from '../../src/ui/audio/policy';
import { loadSettings, saveSettings } from '../../src/app/audioSettings';
import { playEventAudio } from '../../src/ui/audio/events';
import { recentCalls } from '../../src/ui/audio/bus';
import { createGame, toPlayerView } from '../../src/engine';

it('G-15 wraps the playlist both ways and overlaps the last 2.5 seconds', () => {
  expect(nextIndex(2, 1, 3)).toBe(0);
  expect(nextIndex(0, -1, 3)).toBe(2);
  expect(fadeDelay(304, 300)).toBe(1500);
  expect(fadeDelay(304, 303)).toBe(0);
});

it('G-11 suppresses the same effect inside 60 ms independently of other keys', () => {
  const times = new Map<string,number>();
  expect(acceptSfx(times, 'card.play', 0)).toBe(true);
  expect(acceptSfx(times, 'card.play', 59)).toBe(false);
  expect(acceptSfx(times, 'card.draw', 59)).toBe(true);
  expect(acceptSfx(times, 'card.play', 60)).toBe(true);
});

it('G-11 urgent speech can interrupt after 600 ms and protects the outcome', () => {
  const low = voiceRank('vo.plus6'), kill = voiceRank('vo.killmoment'), end = voiceRank('vo.victory');
  expect(voiceDelay(kill, low, 200)).toBe(400);
  expect(voiceDelay(kill, low, 601)).toBe(0);
  expect(voiceDelay(low, end, 800)).toBe(Infinity);
  expect(voiceDelay(end, kill, 590)).toBe(10);
  expect(voiceDelay(low, 0, 100)).toBe(500);
});

it('G-15 restores legacy mute and round trips validated preferences', () => {
  const values = new Map([['nomercy.audio.muted','true']]);
  const storage = {getItem:(key:string) => values.get(key) ?? null, setItem:(k:string,v:string) => {values.set(k,v);}};
  const settings = loadSettings(storage);
  expect(settings.muted).toBe(true);
  const changed = {...settings, music:0.12, voiceEnabled:false, pack:'glass' as const, station:'bund-after-dark', playing:false};
  saveSettings(changed,storage);
  expect(loadSettings(storage)).toEqual(changed);
});

it('T-033 persists the sound-effects switch and rejects invalid values', () => {
  const values = new Map<string,string>();
  const storage = {getItem:(key:string) => values.get(key) ?? null, setItem:(k:string,v:string) => {values.set(k,v);}};
  expect(loadSettings(storage).sfxEnabled).toBe(true);
  saveSettings({...loadSettings(storage), sfxEnabled:false}, storage);
  expect(loadSettings(storage).sfxEnabled).toBe(false);
  const saved = JSON.parse(values.get('nomercy.audio.settings') ?? '{}') as Record<string, unknown>;
  saved.sfxEnabled = 'off';
  values.set('nomercy.audio.settings', JSON.stringify(saved));
  expect(loadSettings(storage).sfxEnabled).toBe(true);
});

it('G-11 maps public number events to both audio packs’ keys', () => {
  const view = toPlayerView(createGame({seed:7, players:4}),0);
  playEventAudio({type:'duelStarted',seat:0,target:1},view,false);
  playEventAudio({type:'duelRevealed',seat:0,target:1,actorCard:null,targetCard:null},view,false);
  playEventAudio({type:'swapDone',seat:0,target:1},view,false);
  playEventAudio({type:'shuffleDone',seats:[0,1]},view,false);
  expect(recentCalls().slice(-7)).toEqual(['number.duel','vo.duel','number.reveal','number.swap','vo.swap','number.shuffle','vo.bigshuffle']);
});
