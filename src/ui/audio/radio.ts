import type { Mood } from '../../app/atmosphere';

export interface Stinger { file: string; seconds?: number; hitMs: number }
export interface Track {
  title: string;
  file: string;
  seconds: number;
  bpm?: number;
  key?: string;
  beatsPerBar?: number;
  layers?: {pulse?: string};
  stingers?: Partial<Record<'major' | 'minor' | 'power', Stinger>>;
}
export interface Station { id: string; name: string; description: string; tracks: Track[] }
const fadeSeconds = 2.5;
export const fadeDelay = (duration: number, position: number) => Math.max(0, duration - position - fadeSeconds) * 1000;
export const nextIndex = (index: number, step: number, length: number) => (index + step + length) % length;
const defaultBpm = 120;
const defaultBeatsPerBar = 4;
export const rateForIntensity = (intensity: number) => .94 + Math.max(0, Math.min(1, intensity)) * .16;
export const nextBeatDelay = (position: number, bpm = defaultBpm) => {
  const beat = 60 / Math.max(1, bpm);
  return (Math.ceil((Math.max(0, position) + 1e-6) / beat) * beat - Math.max(0, position)) * 1000;
};
export const nextBarDelay = (position: number, bpm = defaultBpm, beatsPerBar = defaultBeatsPerBar) => {
  const bar = beatsPerBar * 60 / Math.max(1, bpm);
  return (Math.ceil((Math.max(0, position) + 1e-6) / bar) * bar - Math.max(0, position)) * 1000;
};
export const playbackDelay = (timelineMs: number, playbackRate = 1) => timelineMs / Math.max(.01, playbackRate);

interface Deck {
  media: HTMLAudioElement;
  gain: GainNode;
  pulse?: HTMLAudioElement;
  pulseGain?: GainNode;
}

function deck(ctx: AudioContext, output: GainNode): Deck {
  const media = new Audio();
  const gain = ctx.createGain();
  ctx.createMediaElementSource(media).connect(gain).connect(output);
  return {media, gain};
}

export class Radio {
  private decks;
  private current = 0;
  private generation = 0;
  private cleanup?: number;
  private fadeTimer?: number;
  private station?: Station;
  private intensity = .35;
  private rateTimer?: number;
  private moodTimer?: number;
  private powerTimer?: number;
  private boostTimer?: number;
  private boostActive = false;
  private mood: Mood = 'neutral';
  private playing = false;
  index = 0;

  get hasStation() { return !!this.station; }

  constructor(private ctx: AudioContext, output: GainNode, private changed: () => void, private failed: () => void,
    private cancelAccents?: () => void) {
    this.decks = [deck(ctx, output), deck(ctx, output)];
    this.decks.forEach(({media}, i) => {
      const advance = () => { if (i === this.current) this.step(1); };
      media.onended = advance;
      const schedule = () => {
        this.syncPulse(i);
        if (i !== this.current || media.paused || !Number.isFinite(media.duration)) return;
        window.clearTimeout(this.fadeTimer);
        const delay = fadeDelay(media.duration, media.currentTime);
        const following = this.station?.tracks[nextIndex(this.index, 1, this.station.tracks.length)];
        if (delay < 8000 && following) this.load(1-i, following);
        if (delay === 0) advance();
        else this.fadeTimer = window.setTimeout(schedule, Math.max(30, delay));
      };
      media.ontimeupdate = schedule;
      media.onplaying = schedule;
    });
  }
  private load(slot: number, track: Track) {
    const deck = this.decks[slot];
    const media = deck.media;
    const url = import.meta.env.BASE_URL + track.file;
    if (media.getAttribute('src') !== url) {
      media.preload = 'auto';
      media.src = url;
    }
    this.configurePulse(slot, track.layers?.pulse);
  }
  private configurePulse(slot: number, file?: string) {
    const deck = this.decks[slot];
    if (!file) {
      deck.pulse?.pause();
      if (deck.pulse && 'removeAttribute' in deck.pulse) deck.pulse.removeAttribute('src');
      return;
    }
    if (!deck.pulse) {
      const pulse = new Audio();
      const pulseGain = this.ctx.createGain();
      this.ctx.createMediaElementSource(pulse).connect(pulseGain).connect(this.decks[slot].gain);
      pulse.preload = 'auto';
      deck.pulse = pulse;
      deck.pulseGain = pulseGain;
    }
    const pulse = deck.pulse;
    const url = import.meta.env.BASE_URL + file;
    if (pulse.getAttribute('src') !== url) pulse.src = url;
    this.setPulseGain(deck, this.intensity, this.ctx.currentTime);
  }
  private setPulseGain(deck: Deck, intensity: number, now = this.ctx.currentTime) {
    const gain = deck.pulseGain;
    if (!gain) return;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(Math.max(0, Math.min(1, intensity)) * .7, now, .055);
  }
  private syncPulse(slot: number) {
    const deck = this.decks[slot];
    if (!deck.pulse || deck.media.paused || deck.pulse.paused) return;
    if (Math.abs(deck.pulse.currentTime - deck.media.currentTime) > .03) {
      deck.pulse.currentTime = deck.media.currentTime;
    }
  }
  private setRate(rate: number) {
    this.decks.forEach(({media, pulse}) => {
      media.playbackRate = rate;
      media.preservesPitch = true;
      if (pulse) {
        pulse.playbackRate = rate;
        pulse.preservesPitch = true;
      }
    });
  }
  private setDeckPosition(deck: Deck, position: number) {
    deck.media.currentTime = position;
    if (deck.pulse) deck.pulse.currentTime = position;
  }
  private playPulse(deck: Deck) {
    if (!deck.pulse || !deck.pulse.getAttribute('src')) return Promise.resolve();
    this.setDeckPosition(deck, deck.media.currentTime);
    deck.pulse.playbackRate = deck.media.playbackRate || 1;
    deck.pulse.preservesPitch = true;
    return deck.pulse.play().catch(() => {});
  }
  private currentTrack() { return this.station?.tracks[this.index]; }
  private scheduleAtBeat(callback: () => void, bar: boolean, kind: 'mood' | 'power') {
    const track = this.currentTrack();
    const media = this.decks[this.current].media;
    const playbackRate = Math.max(.01, media.playbackRate || 1);
    const delay = playbackDelay((bar
      ? nextBarDelay(media.currentTime, track?.bpm, track?.beatsPerBar)
      : nextBeatDelay(media.currentTime, track?.bpm)), playbackRate);
    const timer = kind === 'mood' ? this.moodTimer : this.powerTimer;
    window.clearTimeout(timer);
    const next = window.setTimeout(callback, Math.max(0, delay));
    if (kind === 'mood') this.moodTimer = next;
    else this.powerTimer = next;
    return delay;
  }

  adapt(intensity: number, mood: Mood, onStinger?: (stinger: Stinger) => void,
    prepareStinger?: (stinger: Stinger) => void) {
    this.intensity = Math.max(0, Math.min(1, intensity));
    const pulseIntensity = this.boostActive ? Math.min(1, this.intensity + .2) : this.intensity;
    this.decks.forEach(deck => this.setPulseGain(deck, pulseIntensity));
    const track = this.currentTrack();
    if (!track || !this.playing) return;
    window.clearTimeout(this.rateTimer);
    if (!this.boostActive) {
      const media = this.decks[this.current].media;
      const rate = rateForIntensity(this.intensity);
      const delay = playbackDelay(nextBarDelay(media.currentTime, track.bpm, track.beatsPerBar), media.playbackRate || 1);
      this.rateTimer = window.setTimeout(() => this.setRate(rate), Math.max(0, delay));
    }
    if (mood === 'neutral') window.clearTimeout(this.moodTimer);
    if (mood !== this.mood && (mood === 'bright' || mood === 'dark')) {
      const kind = mood === 'bright' ? 'major' : 'minor';
      const stinger = track.stingers?.[kind];
      if (stinger && onStinger) {
        prepareStinger?.(stinger);
        this.scheduleAtBeat(() => onStinger(stinger), true, 'mood');
      }
    }
    this.mood = mood;
  }

  power(onStinger?: (stinger?: Stinger) => void, prepareStinger?: (stinger: Stinger) => void) {
    const track = this.currentTrack();
    const stinger = track?.stingers?.power;
    if (!track || !onStinger || !this.playing) return;
    if (stinger) prepareStinger?.(stinger);
    this.scheduleAtBeat(() => {
      onStinger(stinger);
      this.boostActive = true;
      const boosted = Math.min(1.1, rateForIntensity(this.intensity) + .035);
      this.setRate(boosted);
      this.decks.forEach(deck => this.setPulseGain(deck, Math.min(1, this.intensity + .2)));
      window.clearTimeout(this.boostTimer);
      this.boostTimer = window.setTimeout(() => {
        this.boostActive = false;
        this.setRate(rateForIntensity(this.intensity));
        this.decks.forEach(deck => this.setPulseGain(deck, this.intensity));
      }, 700);
    }, false, 'power');
  }
  select(station: Station, playing: boolean) {
    this.cancelAccents?.();
    this.pause();
    this.station = station;
    this.mood = 'neutral';
    this.playing = playing;
    this.index = 0;
    this.load(this.current, station.tracks[0]);
    this.setRate(1);
    this.setDeckPosition(this.decks[this.current], 0);
    if (playing) this.resume();
    this.changed();
  }
  pause() {
    this.cancelAccents?.();
    this.generation++;
    this.playing = false;
    window.clearTimeout(this.cleanup);
    window.clearTimeout(this.fadeTimer);
    window.clearTimeout(this.rateTimer);
    window.clearTimeout(this.moodTimer);
    window.clearTimeout(this.powerTimer);
    window.clearTimeout(this.boostTimer);
    if (this.boostActive) this.clearBoost();
    this.setRate(1);
    this.decks.forEach(({media, gain}, i) => {
      media.pause();
      this.decks[i].pulse?.pause();
      gain.gain.cancelScheduledValues(this.ctx.currentTime);
      gain.gain.setValueAtTime(Number(i === this.current), this.ctx.currentTime);
      this.decks[i].pulseGain?.gain.setValueAtTime(Number(i === this.current) * this.intensity * .7, this.ctx.currentTime);
    });
  }
  cancelAdaptive() {
    window.clearTimeout(this.rateTimer);
    window.clearTimeout(this.moodTimer);
    window.clearTimeout(this.powerTimer);
    window.clearTimeout(this.boostTimer);
    this.clearBoost();
  }
  private clearBoost() {
    this.boostActive = false;
    this.setRate(rateForIntensity(this.intensity));
    this.decks.forEach(deck => this.setPulseGain(deck, this.intensity));
  }
  resetAdaptive() {
    this.cancelAdaptive();
    this.intensity = 0;
    this.mood = 'neutral';
    this.setRate(1);
    this.decks.forEach(deck => this.setPulseGain(deck, 0));
  }
  resume() {
    const generation = ++this.generation;
    this.playing = true;
    const deck = this.decks[this.current];
    this.setDeckPosition(deck, deck.media.currentTime);
    if (deck.pulse) deck.pulse.playbackRate = deck.media.playbackRate || 1;
    void deck.media.play().then(() => {
      if (generation !== this.generation || !this.playing || deck !== this.decks[this.current]) return;
      return this.playPulse(deck);
    }).catch(() => {
      if (generation === this.generation) { this.playing = false; this.failed(); }
    });
  }
  step(direction: number) {
    if (!this.station) return;
    this.cancelAccents?.();
    const old = this.decks[this.current];
    const playing = !old.media.paused || old.media.ended;
    const incoming = 1 - this.current;
    const fresh = this.decks[incoming];
    this.playing = playing;
    const generation = ++this.generation;
    window.clearTimeout(this.cleanup);
    window.clearTimeout(this.fadeTimer);
    window.clearTimeout(this.rateTimer);
    window.clearTimeout(this.moodTimer);
    window.clearTimeout(this.powerTimer);
    window.clearTimeout(this.boostTimer);
    if (this.boostActive) this.clearBoost();
    fresh.media.pause();
    fresh.pulse?.pause();
    this.index = nextIndex(this.index, direction, this.station.tracks.length);
    this.load(incoming, this.station.tracks[this.index]);
    this.setRate(old.media.playbackRate || 1);
    this.setDeckPosition(fresh, 0);
    this.current = incoming;
    this.changed();
    const now = this.ctx.currentTime;
    fresh.gain.gain.cancelScheduledValues(now);
    fresh.gain.gain.setValueAtTime(playing ? 0 : 1, now);
    if (!playing) return;
    void fresh.media.play().then(() => {
      if (generation !== this.generation) return;
      const at = this.ctx.currentTime;
      const level = old.gain.gain.value;
      old.gain.gain.cancelScheduledValues(at);
      old.gain.gain.setValueAtTime(level, at);
      old.gain.gain.linearRampToValueAtTime(0, at + fadeSeconds);
      fresh.gain.gain.setValueAtTime(0, at);
      fresh.gain.gain.linearRampToValueAtTime(1, at + fadeSeconds);
      void this.playPulse(fresh);
      fresh.pulseGain?.gain.setValueAtTime(0, at);
      fresh.pulseGain?.gain.linearRampToValueAtTime(this.intensity * .7, at + fadeSeconds);
      old.pulseGain?.gain.cancelScheduledValues(at);
      old.pulseGain?.gain.setValueAtTime(old.pulseGain.gain.value, at);
      old.pulseGain?.gain.linearRampToValueAtTime(0, at + fadeSeconds);
      this.cleanup = window.setTimeout(() => { old.media.pause(); old.pulse?.pause(); }, fadeSeconds * 1000);
    }).catch(() => { if (generation === this.generation) this.failed(); });
  }
}
