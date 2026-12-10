import { expect, it } from 'vitest';
import { createGame, toPlayerView, type Card } from '../../src/engine';
import { nextBarDelay, nextBeatDelay, playbackDelay, rateForIntensity } from '../../src/ui/audio/radio';
import { playEventAudio, type AudioEgg } from '../../src/ui/audio/events';
import { voiceRank } from '../../src/ui/audio/policy';
import { player } from '../../src/ui/audio/player';

it('T-017 maps intensity to the documented 0.94x–1.10x range and quantises beats', () => {
  expect(rateForIntensity(0)).toBeCloseTo(.94);
  expect(rateForIntensity(.5)).toBeCloseTo(1.02);
  expect(rateForIntensity(1)).toBeCloseTo(1.10);
  expect(nextBeatDelay(.5, 120)).toBeCloseTo(500);
  expect(nextBarDelay(1, 120, 4)).toBeCloseTo(1000);
  expect(playbackDelay(1000, 1.1)).toBeCloseTo(1000 / 1.1);
});

it('T-017 emits optional alt cues and one-shot egg cues without hiding the base event', () => {
  const view = toPlayerView(createGame({seed: 17, players: 4}), 0);
  const card: Card = {id: 11, kind:'num', color:'R', value:3};
  const calls: [string,string?][] = [];
  const eggs: readonly AudioEgg[] = ['playAlt','combo','photofinish'];
  playEventAudio({type:'cardPlayed',seat:0,card,carry:null}, view, false,
    (sfx, voice) => calls.push([sfx,voice]), eggs);
  expect(calls).toEqual([
    ['card.play.alt',undefined],
    ['egg.combo','vo.combo'],
    ['egg.photofinish','vo.photofinish'],
  ]);
});

it('T-017 uses one alt cue when one chain step carries two add cards', () => {
  const view = toPlayerView(createGame({seed: 18, players: 4}), 0);
  const plus2: Card = {id: 21, kind:'plus2', color:'R', value:null};
  const plus4: Card = {id: 22, kind:'plus4', color:'R', value:null};
  const calls: string[] = [];
  playEventAudio({type:'chainStarted',chain:{total:6,target:1,deliverer:0,initiator:0,lastAdder:0,locked:false,verdictColor:null,protected:[],steps:[{seat:0,card:plus2,carry:plus4}]}}, view, false,
    sfx => calls.push(sfx), ['plusAlt']);
  expect(calls.filter(key => key === 'chain.plus.alt')).toHaveLength(1);
  expect(calls.filter(key => key === 'chain.plus')).toHaveLength(1);
});

it('T-017 protects photofinish and power commentary over ordinary chatter', () => {
  expect(voiceRank('vo.photofinish')).toBeGreaterThan(voiceRank('vo.chain'));
  expect(voiceRank('vo.power')).toBe(2);
  expect(voiceRank('vo.combo')).toBe(voiceRank('vo.power'));
  expect(['vo.plus2','vo.combo','vo.killmoment','vo.eliminated','vo.victory'].map(
    key => voiceRank(key as Parameters<typeof voiceRank>[0]))).toEqual([1,2,3,4,5]);
  expect(voiceRank('vo.killmoment',true)).toBeGreaterThan(voiceRank('vo.victory'));
});

it('T-017 falls back to the base cue when a late manifest omits an optional alt clip', () => {
  const previous = player.catalog;
  player.catalog = {
    stations: [],
    sfx: {alloy: {'card.play': {file:'audio/sfx/alloy/card.play.m4a', hitMs:7}}, glass: {}},
    voice: {alloy: {}, glass: {}},
  };
  expect(player.hitMs('card.play.alt')).toBe(7);
  player.catalog = previous;
});
