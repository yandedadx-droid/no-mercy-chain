import { afterEach, expect, it, vi } from 'vitest';
import manifest from '../../public/audio/manifest.json';
import { nextBeatDelay } from '../../src/ui/audio/radio';

type FixtureTrack = {
  title: string; file: string; seconds: number; bpm?: number; beatsPerBar?: number;
  layers?: {pulse?: string};
  stingers?: Partial<Record<'major' | 'minor' | 'power', {file: string; hitMs: number}>>;
};
type Fixture = {
  stations: {id: string; name: string; description: string; tracks: FixtureTrack[]}[];
  sfx: Record<'alloy' | 'glass', Record<string, {file: string; hitMs: number}>>;
  voice: Record<'alloy' | 'glass', Record<string, {file: string; hitMs: number}>>;
};

class Gain {
  gain = {value:1, cancelScheduledValues:vi.fn(), setTargetAtTime:vi.fn(), setValueAtTime:vi.fn(), linearRampToValueAtTime:vi.fn()};
  connect = vi.fn((target: Gain) => target);
}
class Stream {
  static all: Stream[] = [];
  src = '';
  currentTime = 0;
  duration = 60;
  playbackRate = 1;
  preservesPitch = false;
  paused = true;
  ontimeupdate?: () => void;
  onplaying?: () => void;
  onended?: () => void;
  constructor() { Stream.all.push(this); }
  getAttribute() { return this.src; }
  removeAttribute() { this.src = ''; }
  play() { this.paused = false; this.onplaying?.(); return Promise.resolve(); }
  pause() { this.paused = true; }
}
class Source {
  start = vi.fn(); stop = vi.fn(); connect = vi.fn(); disconnect = vi.fn();
  onended?: () => void;
  buffer?: ArrayBuffer;
}
class Context {
  static all: Context[] = [];
  state = 'running';
  destination = {};
  gains: Gain[] = [];
  sources: Source[] = [];
  constructor() { Context.all.push(this); }
  get currentTime() { return performance.now() / 1000; }
  createGain() { const gain = new Gain(); this.gains.push(gain); return gain; }
  createMediaElementSource() { return new Gain(); }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  decodeAudioData = vi.fn(async (data: ArrayBuffer) => data);
  resume() { return Promise.resolve(); }
}

function fixture(withPower = true): Fixture {
  const value = JSON.parse(JSON.stringify(manifest)) as Fixture;
  const track = {...value.stations[0].tracks[0], bpm:120, beatsPerBar:4};
  value.stations = [{...value.stations[0], tracks:[track]}];
  if (withPower) {
    track.stingers ??= {};
    track.stingers.power ??= {file:'audio/music/test.power.m4a',hitMs:12};
  }
  if (!withPower) for (const station of value.stations) for (const current of station.tracks) delete current.stingers?.power;
  value.voice.alloy['vo.power'] = {file:'audio/voice/alloy/vo.power.m4a',hitMs:0};
  value.voice.glass['vo.power'] = {file:'audio/voice/glass/vo.power.m4a',hitMs:0};
  return value;
}

async function setup(value: Fixture) {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', Context);
  vi.stubGlobal('Audio', Stream);
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', {documentElement:{dataset:{skin:'comic'}}});
  vi.stubGlobal('localStorage', {getItem:() => null, setItem:vi.fn()});
  const fetchFile = vi.fn(async (url: string) => url.endsWith('manifest.json')
    ? {ok:true, json:async () => value}
    : {ok:true, arrayBuffer:async () => new ArrayBuffer(1)});
  vi.stubGlobal('fetch', fetchFile);
  const {player} = await import('../../src/ui/audio/player');
  player.unlock();
  await vi.advanceTimersByTimeAsync(0);
  return {player, fetchFile, context:Context.all[0]};
}

afterEach(() => {
  Stream.all = [];
  Context.all = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('T-017 invokes power voice on the next beat even when the optional power stinger is absent', async () => {
  const {player, context} = await setup(fixture(false));
  const main = Stream.all[0];
  main.currentTime = .1;
  player.adapt(.5, 'neutral', true);
  await vi.advanceTimersByTimeAsync(nextBeatDelay(main.currentTime, 120) + 20);
  expect(context.sources).toHaveLength(1);
  player.game(false);
});

it('T-017 does not schedule phrases while the radio is paused and resets rate and pulse on menu return', async () => {
  const {player, context} = await setup(fixture());
  player.game(true);
  player.adapt(.9, 'dark');
  expect(context.gains[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(player.settings.music, 1.2);
  player.update({playing:false});
  player.adapt(.9, 'bright', true);
  await vi.advanceTimersByTimeAsync(2000);
  expect(context.sources).toHaveLength(0);
  const main = Stream.all[0];
  expect(main.playbackRate).toBe(1);
  player.game(false);
  expect(main.playbackRate).toBe(1);
  expect(context.gains.some(gain => gain.gain.setTargetAtTime.mock.lastCall?.[0] === 0)).toBe(true);
});

it('T-017 selects the voice file for the current auto pack after a skin switch', async () => {
  const {player, fetchFile} = await setup(fixture());
  await player.speak('vo.power');
  await vi.advanceTimersByTimeAsync(0);
  document.documentElement.dataset.skin = 'vintage';
  await player.speak('vo.power');
  expect(fetchFile.mock.calls.flat()).toContain('/audio/voice/alloy/vo.power.m4a');
  expect(fetchFile.mock.calls.flat()).toContain('/audio/voice/glass/vo.power.m4a');
});

it.each(['drew','chainEnded'] as const)('T-024 binds a newly acquired power card to the %s impact and keeps its stinger on the radio beat', async type => {
  const catalog = fixture();
  catalog.voice.alloy['vo.power'].hitMs = 340;
  const {player,context} = await setup(catalog);
  const {createScore,scenes} = await import('../../src/ui/fx/score');
  const {quietTable} = await import('../../src/app/atmosphere');
  const {createGame,toPlayerView} = await import('../../src/engine');
  const score = createScore(), view = toPlayerView(createGame({players:4,seed:65}),0);
  const event = type === 'drew' ? {type,seat:0,count:1} as const : {type,taker:0} as const;
  Stream.all[0].currentTime = .1;
  const voices = vi.spyOn(player,'speak');
  score.present(event,view,'medium',450,{...quietTable,powerCardIds:[86]});
  const beat = scenes.get(event)!.beats.find(b => b.voice === 'vo.power');
  expect(beat?.key).toBe('card.draw');
  await beat!.ready;
  await vi.advanceTimersByTimeAsync(0);
  expect(voices).toHaveBeenCalledExactlyOnceWith('vo.power',expect.objectContaining({impactAt:beat!.at}));
  expect(context.sources).toHaveLength(2);
  expect(context.sources[1].start.mock.lastCall?.[0]*1000+340-beat!.at).toBeCloseTo(115,6);
  await vi.advanceTimersByTimeAsync(399);
  expect(context.sources).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(context.sources).toHaveLength(3);
  expect(context.sources[2].start.mock.lastCall?.[0]).toBeCloseTo(.4);
  expect(voices).toHaveBeenCalledTimes(1);
  score.cancel();
  player.game(false);
});
