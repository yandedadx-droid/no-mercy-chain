import { adaptIntensity, loadSettings, saveSettings, type AudioSettings, type Pack } from '../../app/audioSettings';
import type { Mood } from '../../app/atmosphere';
import type { SfxKey, VoiceKey } from './bus';
import type { Speed } from '../../app/settings';
import { acceptSfx, speech, voiceDelay, voiceRank } from './policy';
import { Radio, type Station, type Stinger } from './radio';

type Clip = {file: string; hitMs: number; seconds?: number};
export interface VoiceOptions {
  impactAt?: number;
  speed?: Speed;
  humanPrompt?: boolean;
  signal?: AbortSignal;
  onStart?: (accentAt: number) => void;
  onAccent?: (accentAt: number) => void;
}
interface Line extends VoiceOptions {
  key: VoiceKey;
  clip: Clip;
  rank: number;
  buffer?: AudioBuffer;
}
type Clips<K extends string> = Record<Pack, Partial<Record<K, Clip>>>;
interface Catalog { stations: Station[]; sfx: Clips<SfxKey>; voice: Clips<VoiceKey> }
const maxSfx = 8;
const fallbackSfx: Partial<Record<SfxKey, SfxKey>> = {
  'card.play.alt':'card.play',
  'chain.plus.alt':'chain.plus',
};
export interface Playback {
  contextStart: number;
  outputStart: number;
  hitMs: number;
  beatSpacing?: number;
}

class AudioPlayer {
  settings = loadSettings();
  catalog?: Catalog;
  radio?: Radio;
  error = '';
  private ready?: Promise<void>;
  private ctx?: AudioContext;
  private gains?: Record<'master' | 'music' | 'sfx' | 'voice', GainNode>;
  private musicFilter?: BiquadFilterNode;
  private listeners = new Set<() => void>();
  private version = 0;
  private cache = new Map<string, Promise<AudioBuffer>>();
  private times = new Map<string, number>();
  private starts = new Map<string, number>();
  private activeSfx = new Set<AudioBufferSourceNode>();
  private generation = 0;
  private inGame = false;
  private paused = false;
  private ducked = false;
  private voice?: {key: VoiceKey; source: AudioBufferSourceNode; gain: GainNode; rank: number; endsAt: number};
  private voiceSources = new Set<AudioBufferSourceNode>();
  private accentTimers = new Map<AudioBufferSourceNode,{timer:number; at:number}>();
  private queue: Line[] = [];
  private spoken = new Map<VoiceKey, number>();
  private fastOrdinary = 0;
  private pace: Speed = 'medium';
  private lastMusicLevel?: number;
  private lastVoice = -Infinity;
  private voiceTimer?: number;
  private voiceGeneration = 0;
  private intensity = .35;
  private mood: Mood = 'neutral';
  private pendingAtmosphere?: {intensity: number; mood: Mood};
  private pendingPower: boolean | 'stinger' = false;
  private preparedStingers = new Map<string, AudioBuffer>();
  private preparedVoices = new Map<string, AudioBuffer>();
  private activeStingers = new Set<AudioBufferSourceNode>();
  private musicFadeTimer?: number;
  private musicFadeActive = false;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.version;
  private notify = () => { this.version++; this.listeners.forEach(fn => fn()); };
  private get pack(): Pack {
    if (this.settings.pack !== 'auto') return this.settings.pack;
    return typeof document !== 'undefined' && document.documentElement.dataset.skin === 'vintage' ? 'glass' : 'alloy';
  }
  get station() { return this.catalog?.stations.find(s => s.id === this.settings.station); }
  unlock = () => {
    if (typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext({latencyHint:'interactive'});
      const master = ctx.createGain();
      master.connect(ctx.destination);
      const music = ctx.createGain();
      const makeFilter = (ctx as AudioContext & {createBiquadFilter?: () => BiquadFilterNode}).createBiquadFilter;
      if (makeFilter) {
        this.musicFilter = makeFilter.call(ctx);
        this.musicFilter.type = 'highshelf';
        this.musicFilter.frequency.value = 2200;
        music.connect(this.musicFilter).connect(master);
      } else music.connect(master);
      this.gains = {master, music, sfx:ctx.createGain(), voice:ctx.createGain()};
      this.gains.sfx.connect(master);
      this.gains.voice.connect(master);
      this.radio = new Radio(ctx, this.gains.music, this.notify, () => {
        this.error = '音乐播放失败，可再次播放。';
        this.update({playing:false});
      }, () => this.clearStingers());
      this.mix();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    this.ready ??= this.loadCatalog().catch(() => {
      this.ready = undefined;
      this.error = '音频清单加载失败，点击重试。';
      this.notify();
    });
  };
  private async loadCatalog() {
    const res = await fetch(import.meta.env.BASE_URL + 'audio/manifest.json');
    if (!res.ok) throw Error('manifest');
    const catalog: Catalog = await res.json();
    this.catalog = catalog;
    this.error = '';
    const stations = catalog.stations;
    const station = this.station ?? stations[crypto.getRandomValues(new Uint32Array(1))[0] % stations.length];
    this.settings = {...this.settings, station:station.id};
    saveSettings(this.settings);
    this.radio!.select(station, this.settings.playing);
    if (this.pendingAtmosphere) {
      const atmosphere = this.pendingAtmosphere;
      const cue = (stinger: Stinger) => { void this.playStinger(stinger); };
      this.radio!.adapt(atmosphere.intensity, atmosphere.mood, cue, stinger => this.prepareStinger(stinger));
      this.pendingAtmosphere = undefined;
    }
    if (this.pendingPower) this.triggerPower();
  }
  update(patch: Partial<AudioSettings>) {
    const prev = this.settings;
    this.settings = {...prev, ...patch};
    saveSettings(this.settings);
    if (prev.pack !== this.settings.pack) {
      this.resetClips();
      this.cache.clear();
      this.preparedVoices.clear();
      if (this.inGame) void this.preload();
    } else if (patch.muted || patch.voiceEnabled === false) this.clearVoice();
    this.mix(true);
    if (patch.station && this.station) this.radio?.select(this.station, this.settings.playing);
    else if (patch.playing === true) { this.error = ''; this.radio?.resume(); }
    else if (patch.playing === false) {
      this.cancelMusicFade();
      this.clearStingers();
      this.radio?.pause();
      this.mix(true);
    }
    if (patch.station) this.clearStingers();
    this.notify();
  }
  pauseMusic(on: boolean) {
    this.paused = on;
    if (on) {
      this.clearStingers();
      this.radio?.cancelAdaptive();
    }
    this.mix(true);
  }
  hitMs(key: SfxKey) {
    const clip = this.clip(key);
    return clip?.hitMs ?? 0;
  }
  get detectedLatencyMs() { return 1000 * ((this.ctx?.outputLatency || 0) + (this.ctx?.baseLatency || 0)); }
  get latencyMs() { return this.detectedLatencyMs + this.settings.calibrationMs; }
  private outputClock() {
    const ctx = this.ctx!;
    const contextNow = ctx.currentTime;
    const stamp = ctx.getOutputTimestamp?.();
    const outputNow = stamp?.contextTime && stamp.performanceTime !== undefined
      ? stamp.performanceTime + (contextNow - stamp.contextTime)*1000 + this.settings.calibrationMs
      : performance.now() + this.latencyMs;
    return {contextNow,outputNow};
  }

  calibrationTick(target: number, signal: AbortSignal) {
    const ctx = this.ctx;
    if (!ctx || !this.gains || signal.aborted) return false;
    const {contextNow,outputNow} = this.outputClock();
    const when = contextNow + Math.max(0,target-outputNow)/1000;
    const tone = ctx.createOscillator(), gain = ctx.createGain();
    tone.frequency.value = 1100;
    tone.connect(gain).connect(this.gains.sfx);
    gain.gain.setValueAtTime(.25,when);
    gain.gain.exponentialRampToValueAtTime(.001,when+.035);
    tone.start(when);
    tone.stop(when+.04);
    const stop = () => tone.stop();
    signal.addEventListener('abort',stop,{once:true});
    tone.onended = () => {
      signal.removeEventListener('abort',stop);
      tone.disconnect();
      gain.disconnect();
    };
    return true;
  }
  duck(on: boolean) { this.ducked = on; this.mix(true); }

  adapt(intensity: number, mood: Mood, power: boolean | 'stinger' = false, pace: Speed = 'medium') {
    this.pace = pace;

    const mode = this.settings.musicAdaptive;
    this.intensity = Math.max(0, Math.min(1, adaptIntensity(intensity, mode)));
    if (mode === 'off') { mood = 'neutral'; power = false; }
    this.mood = mood;
    const cue = (stinger: Stinger) => { void this.playStinger(stinger, this.generation); };
    const prepare = (stinger: Stinger) => this.prepareStinger(stinger);
    this.pendingAtmosphere = {intensity:this.intensity,mood};
    if (this.radio?.hasStation) {
      this.radio.adapt(this.intensity, mood, cue, prepare);
      this.pendingAtmosphere = undefined;
    }
    if (power) {
      this.pendingPower = power;
      this.triggerPower();
    }
    this.mix();
  }
  private triggerPower() {
    if (!this.radio?.hasStation) return;
    const radioVoice = this.pendingPower === true;
    if (radioVoice) this.prepareVoice('vo.power');
    const cue = (stinger?: Stinger) => {
      if (stinger) void this.playStinger(stinger, this.generation);
      if (radioVoice && this.preparedVoices.has(this.voiceCacheKey('vo.power'))) void this.speak('vo.power').catch(() => {});
    };
    this.radio.power(cue, stinger => this.prepareStinger(stinger));
    this.pendingPower = false;
  }
  private clip(key: SfxKey) {
    const clips = this.catalog?.sfx[this.pack];
    return clips?.[key] ?? (fallbackSfx[key] ? clips?.[fallbackSfx[key]!] : undefined);
  }
  private prepareStinger(stinger: Stinger) {
    if (this.preparedStingers.has(stinger.file)) return;
    void this.buffer(stinger.file).then(buffer => this.preparedStingers.set(stinger.file, buffer)).catch(() => {});
  }
  private prepareVoice(key: VoiceKey) {
    const clip = this.catalog?.voice[this.pack]?.[key];
    const cacheKey = this.voiceCacheKey(key);
    if (!clip || this.preparedVoices.has(cacheKey)) return;
    void this.buffer(clip.file).then(buffer => this.preparedVoices.set(cacheKey, buffer)).catch(() => {});
  }
  private voiceCacheKey(key: VoiceKey) { return this.pack + ':' + key; }
  private playStinger(stinger: Stinger, generation = this.generation) {
    if (!this.ctx || this.settings.muted || !this.settings.playing) return;
    const buffer = this.preparedStingers.get(stinger.file);
    if (!buffer || !this.gains || this.settings.muted || generation !== this.generation) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gains.music);
    this.activeStingers.add(source);
    source.onended = () => { this.activeStingers.delete(source); source.disconnect(); };
    source.start(this.ctx.currentTime);
  }
  private mix(forceMusic = false) {
    if (!this.gains || !this.ctx) return;
    for (const channel of ['master','music','sfx','voice'] as const) {
      let value = this.settings[channel];
      if (channel === 'master' && this.settings.muted) value = 0;
      if (channel === 'music') {
        value = this.musicLevel();
        if (this.musicFadeActive && !forceMusic || value === this.lastMusicLevel) continue;
        this.lastMusicLevel = value;
      }
      if (channel === 'voice' && !this.settings.voiceEnabled) value = 0;

      const gain = this.gains[channel].gain;
      gain.cancelScheduledValues(this.ctx.currentTime);
      gain.setTargetAtTime(value, this.ctx.currentTime, .025);
    }
    if (this.musicFilter) {
      const gain = this.musicFilter.gain;
      gain.cancelScheduledValues(this.ctx.currentTime);
      gain.setTargetAtTime(this.mood === 'dark' ? -3 : 0, this.ctx.currentTime, .08);
    }
  }
  game(on: boolean) {
    this.inGame = on;
    this.resetClips();
    if (!on) {
      this.cancelMusicFade();
      this.pendingAtmosphere = undefined;
      this.pendingPower = false;
      this.mood = 'neutral';
      this.radio?.resetAdaptive();
      this.mix(true);
    }
    if (on) {
      window.clearTimeout(this.musicFadeTimer);
      this.musicFadeActive = true;
      if (this.ctx && this.gains) {
        const gain = this.gains.music.gain, now = this.ctx.currentTime;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(this.settings.music * .2, now);
        gain.linearRampToValueAtTime(this.settings.music, now + 1.2);
        this.musicFadeTimer = window.setTimeout(() => {
          this.musicFadeActive = false;
          this.mix();
        }, 1200);
      }
      return this.ready?.then(() => this.preload());
    }
  }
  private resetClips() {
    this.generation++;
    this.radio?.cancelAdaptive();
    this.clearStingers();
    this.times.clear();
    this.starts.clear();
    this.activeSfx.forEach(source => source.stop());
    this.activeSfx.clear();
    this.clearVoice();
    this.spoken.clear();
    this.fastOrdinary = 0;
  }
  cancelPresentationAudio() {
    this.pendingPower = false;
    this.pendingAtmosphere = undefined;
    this.radio?.cancelAdaptive();
    this.clearStingers();
    this.clearVoice(false);
  }
  private clearVoice(resetGap = true) {
    this.voiceGeneration++;
    clearTimeout(this.voiceTimer);
    this.queue = [];
    for (const source of this.voiceSources) this.stopVoice(source,this.ctx!.currentTime);
    this.voiceSources.clear();
    this.lastVoice = resetGap ? -Infinity : Math.min(this.lastVoice,(this.ctx?.currentTime ?? 0)*1000);
    if (this.voice) {
      this.voice = undefined;
      this.rampMusic(this.ctx!.currentTime, speech.releaseMs);
    }
  }
  private clearStingers() {
    this.activeStingers.forEach(source => source.stop());
    this.activeStingers.clear();
  }
  private cancelMusicFade() {
    if (typeof window !== 'undefined') window.clearTimeout(this.musicFadeTimer);
    if (!this.musicFadeActive || !this.ctx || !this.gains) return;
    this.musicFadeActive = false;
    this.gains.music.gain.cancelScheduledValues(this.ctx.currentTime);
  }
  private async preload() {
    if (!this.catalog) return;
    const pack = this.pack, generation = this.generation;
    const clips = [...Object.values(this.catalog.sfx[pack]), ...Object.values(this.catalog.voice[pack])]
      .filter((clip): clip is Clip => !!clip);
    for (let i = 0; i < clips.length; i += 6) {
      if (generation !== this.generation || pack !== this.pack) return;
      await Promise.allSettled(clips.slice(i,i+6).map(({file}) => this.buffer(file)));
    }
  }
  private buffer(file: string) {
    let decoding = this.cache.get(file);
    if (!decoding) {
      decoding = fetch(import.meta.env.BASE_URL + file).then(async res => {
        if (!res.ok) throw Error(file);
        return this.ctx!.decodeAudioData(await res.arrayBuffer());
      });
      this.cache.set(file, decoding);
      void decoding.catch(() => { if (this.cache.get(file) === decoding) this.cache.delete(file); });
    }
    return decoding;
  }

  synth(build: (ctx: AudioContext, out: AudioNode, at: number) => void) {

    if (!this.settings.sfxEnabled) return;
    if (!this.ctx || !this.gains || this.settings.muted || this.ctx.state !== 'running') return;
    build(this.ctx, this.gains.sfx, this.ctx.currentTime + 0.004);
  }

  async sfx(key: SfxKey, peakAt?: number, signal?: AbortSignal, train?: {count:number; step:number}) {
    const generation = this.generation;

    if (!this.settings.sfxEnabled) return;
    if (!this.ctx || this.settings.muted || !acceptSfx(this.times,key,performance.now())) return;
    await this.ready;
    if (!this.catalog || generation !== this.generation) return;
    const clip = this.clip(key);
    if (!clip) return;
    let buffer = await this.buffer(clip.file);
    if (generation !== this.generation || this.settings.muted || !this.settings.sfxEnabled ||
      signal?.aborted || this.activeSfx.size >= maxSfx) return;
    if (!acceptSfx(this.starts, key, performance.now())) return;

    let beatSpacing: number | undefined;
    if (train) {
      const stride = Math.max(1, Math.round(buffer.sampleRate * train.step / 1000));
      beatSpacing = stride / buffer.sampleRate * 1000;
      const mix = this.ctx.createBuffer(buffer.numberOfChannels, buffer.length + stride*(train.count-1),buffer.sampleRate);
      const gain = Math.min(1,Math.sqrt(stride / buffer.length));
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const input = buffer.getChannelData(channel), output = mix.getChannelData(channel);
        for (let n = 0; n < train.count; n++) {
          for (let i = 0; i < input.length; i++) output[n*stride+i] += gain*input[i];
        }
      }
      buffer = mix;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gains!.sfx);
    this.activeSfx.add(source);
    const {contextNow,outputNow} = this.outputClock();
    const lead = peakAt === undefined ? 0 : Math.max(0,peakAt - clip.hitMs - outputNow);
    const when = contextNow + lead/1000;
    source.start(when);
    const cancel = () => source.stop();
    signal?.addEventListener('abort', cancel, {once:true});
    source.onended = () => {
      signal?.removeEventListener('abort', cancel);
      this.activeSfx.delete(source);
      source.disconnect();
    };
    return {contextStart:when, outputStart:outputNow+lead, hitMs:clip.hitMs, beatSpacing} satisfies Playback;
  }
  private musicLevel() {
    const db = this.ducked ? 9 : this.voice || this.paused ? 6 : 0;
    return this.settings.music * 10 ** (-db/20);
  }
  private rampMusic(when: number, durationMs: number) {
    if (!this.gains || !this.ctx) return;
    this.cancelMusicFade();
    const gain = this.gains.music.gain;
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(when);
    else {
      gain.cancelScheduledValues(when);
      gain.setValueAtTime(gain.value,when);
    }
    this.lastMusicLevel = this.musicLevel();
    gain.linearRampToValueAtTime(this.lastMusicLevel, when + durationMs/1000);
  }

  voiceImpactAt(key: VoiceKey, requested: number, speed: Speed) {
    const clip = this.catalog?.voice[this.pack]?.[key];
    if (!this.ctx || !clip || this.settings.muted || !this.settings.voiceEnabled) return requested;
    const rank = voiceRank(key);
    if (!this.admit(key,rank,speed)) return requested;
    const {contextNow,outputNow} = this.outputClock();
    const now = contextNow*1000;
    const gap = Math.max(now, this.lastVoice + speech.gapMs);
    const earliest = this.voice && this.voice.endsAt > gap
      ? rank > this.voice.rank ? gap + speech.fadeMs : this.voice.endsAt
      : gap;
    return Math.max(requested, outputNow + earliest - now + (clip.hitMs ?? 0) - speech.accentMs + 24);
  }

  private admit(key: VoiceKey, rank: number, speed: Speed) {
    const now = this.ctx!.currentTime*1000;
    if (now - (this.spoken.get(key) ?? -Infinity) < speech.repeatMs ||
      this.queue.some(line => line.key === key)) return false;
    if (speed === 'instant') return rank >= 3;
    return speed !== 'fast' || rank !== 1 || this.fastOrdinary % 2 === 0;
  }
  promptSave() {

    if (this.voice?.key === 'vo.killmoment') { this.voice.rank = voiceRank('vo.killmoment',true); return; }
    const waiting = this.queue.find(line => line.key === 'vo.killmoment');
    if (waiting) { waiting.rank = voiceRank(waiting.key,true); this.dispatchVoice(); return; }
    if (this.voice?.key === 'vo.yourturn') { this.voice.rank = voiceRank('vo.yourturn',true); return; }
    const turn = this.queue.find(line => line.key === 'vo.yourturn');
    if (turn) { turn.rank = voiceRank(turn.key,true); this.dispatchVoice(); return; }
    void this.speak('vo.yourturn',{humanPrompt:true}).catch(() => {});
  }

  async speak(key: VoiceKey, options: VoiceOptions = {}) {
    const generation = this.voiceGeneration;
    if (!this.ctx || this.settings.muted || !this.settings.voiceEnabled) return;
    await this.ready;
    if (!this.catalog || generation !== this.voiceGeneration || options.signal?.aborted) return;
    const clip = this.catalog.voice[this.pack]?.[key];
    if (!clip) return;
    const cacheKey = this.voiceCacheKey(key);
    const rank = voiceRank(key,options.humanPrompt);
    const speed = options.speed ?? this.pace;
    const accept = this.admit(key,rank,speed);
    if (speed === 'fast' && rank === 1) this.fastOrdinary++;

    if (!accept) { this.prepareVoice(key); return; }
    const line: Line = {...options,key,clip,rank};
    this.queue.push(line);
    if (this.queue.length > speech.queueLimit) {
      const lowest = Math.min(...this.queue.map(item => item.rank));
      this.queue.splice(this.queue.findIndex(item => item.rank === lowest),1);
    }
    if (!this.queue.includes(line)) return;
    try {
      line.buffer = this.preparedVoices.get(cacheKey) ?? await this.buffer(clip.file);
      if (generation !== this.voiceGeneration) return;
      this.preparedVoices.set(cacheKey,line.buffer);
    } catch (error) {
      this.queue = this.queue.filter(item => item !== line);
      throw error;
    } finally {
      if (generation === this.voiceGeneration) this.dispatchVoice();
    }
  }

  private dispatchVoice() {
    clearTimeout(this.voiceTimer);
    this.queue = this.queue.filter(line => !line.signal?.aborted);
    if (!this.queue.length || !this.ctx || !this.gains) return;
    const line = this.queue.reduce((best,item) => item.rank > best.rank ? item : best);
    if (!line.buffer) return;
    const {contextNow,outputNow} = this.outputClock();
    const now = contextNow*1000;
    const old = this.voice;
    const delay = voiceDelay(line.rank, old?.rank ?? 0, now-this.lastVoice);
    if (delay === Infinity) return;
    if (delay > .001) {
      this.voiceTimer = window.setTimeout(() => this.dispatchVoice(),Math.ceil(delay));
      return;
    }
    this.queue.splice(this.queue.indexOf(line),1);
    const accentMs = line.clip.hitMs ?? 0;
    const requestedStart = line.impactAt === undefined ? outputNow : line.impactAt + speech.accentMs - accentMs;
    const lead = Math.max(0, requestedStart-outputNow, old ? speech.fadeMs : 0);
    const when = contextNow + lead/1000;
    if (old) {
      const fadeEnd = contextNow + speech.fadeMs/1000;
      old.gain.gain.setValueAtTime(old.gain.gain.value,contextNow);
      old.gain.gain.linearRampToValueAtTime(0,fadeEnd);
      this.stopVoice(old.source,fadeEnd);
    }
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    source.buffer = line.buffer;
    source.connect(gain);
    gain.connect(this.gains.voice);
    this.voiceSources.add(source);
    this.voice = {key:line.key,rank:line.rank,source,gain,endsAt:when*1000 + (line.buffer.duration ?? line.clip.seconds ?? 0)*1000};
    this.lastVoice = when*1000;
    this.spoken.set(line.key,this.lastVoice);
    const stop = () => this.stopVoice(source,this.ctx!.currentTime);
    line.signal?.addEventListener('abort',stop,{once:true});
    source.onended = () => {
      line.signal?.removeEventListener('abort',stop);
      source.disconnect();
      gain.disconnect?.();
      this.voiceSources.delete(source);
      if (this.voice?.source !== source) return;
      this.voice = undefined;
      this.rampMusic(this.ctx!.currentTime,speech.releaseMs);
      this.dispatchVoice();
    };
    source.start(when);
    this.rampMusic(when,speech.attackMs);
    const accentAt = outputNow+lead+accentMs;
    line.onStart?.(accentAt);
    if (line.onAccent) {
      const notify = line.onAccent;
      const timer = window.setTimeout(() => {
        this.accentTimers.delete(source);
        notify(accentAt);
      },Math.max(0,accentAt-performance.now()));
      this.accentTimers.set(source,{timer,at:when+accentMs/1000});
    }
    if (this.queue.length) this.dispatchVoice();
  }
  private stopVoice(source: AudioBufferSourceNode, when: number) {

    const accent = this.accentTimers.get(source);
    if (accent && when < accent.at) {
      clearTimeout(accent.timer);
      this.accentTimers.delete(source);
    }
    source.stop(when);
  }
}
export const player = new AudioPlayer();
