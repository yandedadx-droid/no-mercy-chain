import { afterEach, expect, it, vi } from 'vitest';
import manifest from '../../public/audio/manifest.json';

const legacyManifest = JSON.parse(JSON.stringify(manifest)) as typeof manifest;
type MutableManifest = {
  stations: {tracks: Record<string, unknown>[]}[];
  sfx: Record<string, Record<string, unknown>>;
  voice: Record<string, Record<string, unknown>>;
};
const legacy = legacyManifest as unknown as MutableManifest;
for (const station of legacy.stations) for (const track of station.tracks) {
  delete track.beatsPerBar;
  delete track.layers;
  delete track.stingers;
}
for (const pack of ['alloy','glass']) {
  for (const key of ['card.play.alt','chain.plus.alt','egg.combo','egg.overkill','egg.revenge','egg.photofinish'])
    delete legacy.sfx[pack][key];
  for (const key of ['vo.power','vo.overkill','vo.revenge','vo.combo','vo.photofinish'])
    delete legacy.voice[pack][key];
}

class Gain {
  gain = {value:1, cancelScheduledValues:vi.fn(), setTargetAtTime:vi.fn(), setValueAtTime:vi.fn(), linearRampToValueAtTime:vi.fn()};
  connect = vi.fn();
}
class Stream {
  static all: Stream[] = [];
  src = '';
  currentTime = 0;
  duration = 304;
  paused = true;
  ontimeupdate?: () => void;
  constructor() { Stream.all.push(this); }
  getAttribute() { return this.src; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}
class Source {
  start = vi.fn(); stop = vi.fn(); connect = vi.fn(); disconnect = vi.fn();
  buffer?: ArrayBuffer;
}
class Context {
  static all: Context[] = [];
  state = 'running';
  get currentTime() { return performance.now()/1000; }
  gains: Gain[] = [];
  sources: Source[] = [];
  constructor() { Context.all.push(this); }
  createGain() { const g = new Gain(); this.gains.push(g); return g; }
  createMediaElementSource() { return {connect:(gain:Gain) => gain}; }
  createBufferSource() { const source = new Source(); this.sources.push(source); return source; }
  decodeAudioData = vi.fn(async (data:ArrayBuffer) => data);
}

afterEach(() => {
  Stream.all = [];
  Context.all = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup(catalog = legacyManifest) {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext',Context);
  vi.stubGlobal('Audio',Stream);
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('document',{documentElement:{dataset:{}}});
  vi.stubGlobal('localStorage',{getItem:() => null,setItem:vi.fn()});
  const fetchFile = vi.fn(async (url:string) => url.endsWith('manifest.json') ?
    {ok:true, json:async () => catalog} : {ok:true,arrayBuffer:async () => new ArrayBuffer(1)});
  vi.stubGlobal('fetch',fetchFile);
  const {player} = await import('../../src/ui/audio/player');
  expect(Context.all).toHaveLength(0);
  player.unlock();
  player.unlock();
  await vi.advanceTimersByTimeAsync(0);
  return {player, fetchFile, ctx:Context.all[0]};
}

it('G-15 shares the context and decoded pack across games, streams on two decks and ducks the music bus', async () => {
  const {player,fetchFile,ctx} = await setup();
  player.game(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(61);
  player.game(false);
  player.game(true);
  await player.sfx('card.play');
  await player.sfx('card.play');
  expect(ctx.sources).toHaveLength(1);
  await Promise.all((Object.keys(manifest.sfx.alloy) as (keyof typeof manifest.sfx.alloy)[]).map(key => player.sfx(key)));
  expect(ctx.sources).toHaveLength(8);
  expect(fetchFile.mock.calls.filter(([url]) => url.endsWith('/alloy/card.play.m4a'))).toHaveLength(1);
  expect(Context.all).toHaveLength(1);
  expect(fetchFile.mock.calls.some(([url]) => url.includes('/music/'))).toBe(false);
  expect(Stream.all).toHaveLength(2);
  player.duck(true);
  expect(ctx.gains[1].gain.setTargetAtTime.mock.lastCall?.[0]).toBeCloseTo(player.settings.music * 10 ** (-9/20));
  player.duck(false);
  expect(ctx.gains[1].gain.setTargetAtTime.mock.lastCall?.[0]).toBe(player.settings.music);
  const [first,second] = Stream.all;
  first.currentTime = first.duration - 2.5;
  first.ontimeupdate!();
  await vi.advanceTimersByTimeAsync(0);
  expect(player.radio?.index).toBe(1);
  expect(ctx.gains[4].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0,2.5);
  expect(ctx.gains[5].gain.linearRampToValueAtTime).toHaveBeenCalledWith(1,2.5);
  expect(first.paused || second.paused).toBe(false);
  await vi.advanceTimersByTimeAsync(2500);
  expect(first.paused).toBe(true);
  expect(second.paused).toBe(false);
  player.update({playing:false});
  expect(second.paused).toBe(true);
  player.update({pack:'glass'});
  await vi.advanceTimersByTimeAsync(0);
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(122);
});

it('G-11 reserves a critical voice until the minimum gap and drops lower priority chatter', async () => {
  const {player,ctx} = await setup();
  await player.speak('vo.plus6');
  await vi.advanceTimersByTimeAsync(100);
  await player.speak('vo.killmoment');
  await player.speak('vo.yourturn');
  await vi.advanceTimersByTimeAsync(499);
  expect(ctx.sources).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(ctx.sources).toHaveLength(2);
  expect(ctx.sources[0].stop).toHaveBeenCalledOnce();
  player.update({voiceEnabled:false});
  expect(ctx.sources[1].stop).toHaveBeenCalledOnce();
  await player.speak('vo.defeat');
  expect(ctx.sources).toHaveLength(2);
});

it('T-015 schedules the clip peak on the output clock and ducks a paused game by 6 dB', async () => {
  const {player,ctx} = await setup();
  Object.assign(ctx,{baseLatency:.006,outputLatency:.014});
  const planned = performance.now()+700;
  const beat = await player.sfx('kill.moment',planned);
  const hitMs = manifest.sfx.alloy['kill.moment'].hitMs;
  expect(ctx.sources[0].start.mock.calls[0][0]).toBeCloseTo((planned-hitMs-20)/1000);
  expect(beat!.outputStart+hitMs).toBeCloseTo(planned);
  player.pauseMusic(true);
  expect(ctx.gains[1].gain.setTargetAtTime.mock.lastCall?.[0]).toBeCloseTo(player.settings.music*10**(-6/20));
  player.pauseMusic(false);
  expect(ctx.gains[1].gain.setTargetAtTime.mock.lastCall?.[0]).toBe(player.settings.music);
});

it('T-015 renders the deal rhythm at sample offsets on a single source', async () => {
  const {ctx,player} = await setup();
  function buffer(length:number) {
    const samples = new Float32Array(length);
    return {numberOfChannels:1, sampleRate:1000, length, getChannelData:() => samples};
  }
  const clip = buffer(4);
  clip.getChannelData()[2] = 1;
  ctx.decodeAudioData.mockImplementation(async () => clip as unknown as ArrayBuffer);
  Object.assign(ctx,{createBuffer:(_channels:number,length:number) => buffer(length)});
  await player.sfx('card.draw',250,undefined,{count:40,step:8});
  expect(ctx.sources).toHaveLength(1);
  const mixed = ctx.sources[0].buffer as unknown as ReturnType<typeof buffer>;
  const samples = [...mixed.getChannelData()];
  expect(samples.flatMap((x,i) => x ? [i] : [])).toEqual(Array.from({length:40},(_,i) => i*8+2));
});

it('T-015 maps one rendered audio timestamp to both the scheduled source and its observed peak', async () => {
  const {ctx,player} = await setup();
  await vi.advanceTimersByTimeAsync(2000);
  const stamp = vi.fn(() => ({contextTime:1.9,performanceTime:1925}));
  Object.assign(ctx,{getOutputTimestamp:stamp,baseLatency:.005,outputLatency:.009});
  const playback = await player.sfx('card.play',2400);
  const when = ctx.sources[0].start.mock.calls[0][0];
  expect(when).toBeCloseTo(1.9+(2400-4-1925)/1000);
  expect(playback!.outputStart+playback!.hitMs).toBeCloseTo(2400);
  expect(stamp).toHaveBeenCalledTimes(1);
});

it('G-12 auto pack loads the next sound from sfx/glass after a live skin change', async () => {
  const {player,fetchFile} = await setup();
  document.documentElement.dataset.skin = 'comic';
  await player.sfx('card.play');
  expect(fetchFile.mock.calls.flat()).toContain('/audio/sfx/alloy/card.play.m4a');
  await vi.advanceTimersByTimeAsync(1000);
  document.documentElement.dataset.skin = 'vintage';
  await player.sfx('card.play');
  expect(fetchFile.mock.calls.flat()).toContain('/audio/sfx/glass/card.play.m4a');
});

it('T-024 uses the voice accent, detected latency and signed manual correction on the output clock', async () => {
  const {player,ctx} = await setup();
  Object.assign(ctx,{baseLatency:.01,outputLatency:.14});
  player.update({calibrationMs:20});
  expect(player.latencyMs).toBeCloseTo(170);
  const planned = 1200;
  const onStart = vi.fn();
  await player.speak('vo.chain',{impactAt:planned,onStart});
  expect(ctx.sources[0].start.mock.calls[0][0]).toBeCloseTo((planned+115-manifest.voice.alloy['vo.chain'].hitMs-170)/1000);
  expect(onStart.mock.calls[0][0]).toBeCloseTo(planned+115);
  const immediate = await player.sfx('card.play');
  expect(immediate!.outputStart+immediate!.hitMs).toBeCloseTo(170+manifest.sfx.alloy['card.play'].hitMs);
});

it('T-024 spaces voices, fades an interruption for 80 ms, and ramps music down and back up', async () => {
  const {player,ctx} = await setup();
  await player.speak('vo.plus6');
  expect(ctx.gains[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(player.settings.music*10**(-6/20),.12);
  await vi.advanceTimersByTimeAsync(601);
  await player.speak('vo.killmoment');
  expect(ctx.sources[0].stop.mock.lastCall?.[0]).toBeCloseTo(.681,8);
  expect(ctx.sources[1].start.mock.lastCall?.[0]).toBeCloseTo(.681,8);
  expect(ctx.gains.at(-2)?.gain.linearRampToValueAtTime.mock.lastCall?.[0]).toBe(0);
  expect(ctx.gains.at(-2)?.gain.linearRampToValueAtTime.mock.lastCall?.[1]).toBeCloseTo(.681,8);
  await vi.advanceTimersByTimeAsync(1000);
  (ctx.sources[1] as Source & {onended:()=>void}).onended();
  expect(ctx.gains[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(player.settings.music,2.001);
});

it('T-024 eight-second key cooldown, half-density fast pace and urgent-only instant pace', async () => {
  const {player,ctx} = await setup();
  const play = async (key:'vo.chain'|'vo.plus2'|'vo.plus4'|'vo.killmoment',speed:'medium'|'fast'|'instant') => {
    const before = ctx.sources.length;
    await player.speak(key,{speed});
    const played = ctx.sources.length > before;
    if (played) (ctx.sources.at(-1) as Source & {onended:()=>void}).onended();
    return played;
  };
  expect(await play('vo.chain','fast')).toBe(true);
  await vi.advanceTimersByTimeAsync(900);
  expect(await play('vo.plus2','fast')).toBe(false);
  expect(await play('vo.plus4','instant')).toBe(false);
  expect(await play('vo.killmoment','instant')).toBe(true);
  await vi.advanceTimersByTimeAsync(7099);
  expect(await play('vo.chain','medium')).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await play('vo.chain','medium')).toBe(true);
});

it('T-024 keeps two waiting lines, discards the oldest ordinary one and drains survivors in order', async () => {
  const {player,ctx} = await setup();
  const spoken:string[] = [];
  const line = (key: Parameters<typeof player.speak>[0]) => player.speak(key,{onStart:() => spoken.push(key)});
  const end = () => (ctx.sources.at(-1) as Source & {onended:()=>void}).onended();
  await line('vo.plus2');
  await line('vo.chain');
  await line('vo.lock');
  await line('vo.dodge');
  await vi.advanceTimersByTimeAsync(1200);
  end();
  await vi.advanceTimersByTimeAsync(1200);
  end();
  expect(spoken).toEqual(['vo.plus2','vo.lock','vo.dodge']);
});

it('T-024 upgrades a queued kill when a real human save request arrives, ahead of a winning line', async () => {
  const {player,ctx} = await setup();
  const spoken:string[] = [];
  const line = (key: Parameters<typeof player.speak>[0]) => player.speak(key,{onStart:() => spoken.push(key)});
  await line('vo.plus2');
  await line('vo.killmoment');
  await line('vo.victory');
  player.promptSave();
  await vi.advanceTimersByTimeAsync(605);
  expect(spoken).toEqual(['vo.plus2','vo.killmoment']);
  expect(ctx.sources).toHaveLength(2);
});

it('T-024 clamps out-of-range calibration and accepts legacy settings', async () => {
  const {loadSettings} = await import('../../src/app/audioSettings');
  const load = (value: unknown) => loadSettings({getItem:() => JSON.stringify({calibrationMs:value}),setItem:() => {}});
  expect([300,-260,'145',undefined].map(value => load(value).calibrationMs)).toEqual([200,-200,0,0]);
});

it('T-027 §15 each priority interrupts the previous voice after its 80 ms fade', async () => {
  const {player,ctx} = await setup(manifest);
  const sequence = ['vo.plus2','vo.photofinish','vo.killmoment','vo.eliminated','vo.victory','vo.yourturn'] as const;
  for (const [i,key] of sequence.entries()) {
    if (i) await vi.advanceTimersByTimeAsync(900);
    await player.speak(key,{humanPrompt:key === 'vo.yourturn'});
    expect(ctx.sources).toHaveLength(i+1);
    if (!i) continue;
    const stop = ctx.sources[i-1].stop.mock.lastCall?.[0];
    expect(stop).toBeCloseTo((i*900+80)/1000,8);
    expect(ctx.sources[i].start.mock.lastCall?.[0]).toBe(stop);
  }
});

it('T-024 debugging omits a future accent when a scheduled scene is cancelled before it can sound', async () => {
  const {player} = await setup();
  const abort = new AbortController();
  const onAccent = vi.fn();
  await player.speak('vo.chain',{impactAt:1000,signal:abort.signal,onAccent});
  abort.abort();
  await vi.advanceTimersByTimeAsync(2000);
  expect(onAccent).not.toHaveBeenCalled();
});

it('T-024 fast-forward clears old and waiting lines but preserves the station and spoken cooldown', async () => {
  const {player,ctx} = await setup();
  const {createScore} = await import('../../src/ui/fx/score');
  const queueStarted = vi.fn();
  await player.speak('vo.plus2');
  await player.speak('vo.chain',{onStart:queueStarted});
  const station = player.station;
  const playing = Stream.all.map(deck => deck.paused);
  createScore().cancel();
  await vi.advanceTimersByTimeAsync(900);
  await player.speak('vo.plus2');
  expect(ctx.sources[0].stop).toHaveBeenCalled();
  expect(queueStarted).not.toHaveBeenCalled();
  expect(ctx.sources).toHaveLength(1);
  expect(player.station).toBe(station);
  expect(Stream.all.map(deck => deck.paused)).toEqual(playing);
});

it('T-033 sound-effects switch stops effect fetches and synthesized cues but keeps the radio running', async () => {
  const {player, fetchFile, ctx} = await setup();
  player.update({sfxEnabled:false});
  expect(fetchFile.mock.calls.some(([url]) => url.includes('/audio/sfx/'))).toBe(false);
  await player.sfx('card.play');
  expect(fetchFile.mock.calls.some(([url]) => url.includes('/audio/sfx/'))).toBe(false);
  let built = false;
  player.synth(() => { built = true; });
  expect(built).toBe(false);
  expect(ctx.sources).toHaveLength(0);
  expect(Stream.all.some(stream => !stream.paused)).toBe(true);
  player.update({sfxEnabled:true});
  const playback = await player.sfx('card.play');
  expect(playback).toBeDefined();
  expect(fetchFile.mock.calls.some(([url]) => url.includes('/audio/sfx/alloy/card.play.m4a'))).toBe(true);
});
