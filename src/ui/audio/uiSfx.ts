import { player } from './player';

export type UiSound = 'start' | 'primary' | 'tap' | 'toggleOn' | 'toggleOff' | 'segment' | 'fold' | 'back' | 'select';

const cents = () => (Math.random() * 2 - 1) * 40;
const shift = (hz: number, detune = cents()) => hz * 2 ** (detune / 1200);

function tone(ctx: AudioContext, out: AudioNode, at: number, {type = 'sine', from, to = from, dur, gain = .18, delay = 0}:
  {type?: OscillatorType; from: number; to?: number; dur: number; gain?: number; delay?: number}) {
  const osc = ctx.createOscillator(), amp = ctx.createGain(), t = at + delay;
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

let noise: AudioBuffer | undefined;
function burst(ctx: AudioContext, out: AudioNode, at: number, {dur, gain = .12, freq = 2500, q = .8, delay = 0}:
  {dur: number; gain?: number; freq?: number; q?: number; delay?: number}) {
  if (!noise || noise.sampleRate !== ctx.sampleRate) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), amp = ctx.createGain(), t = at + delay;
  src.buffer = noise;
  band.type = 'bandpass'; band.frequency.value = freq; band.Q.value = q;
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(band).connect(amp).connect(out);
  src.start(t, Math.random() * 0.2);
  src.stop(t + dur + 0.02);
}

const builders: Record<UiSound, (ctx: AudioContext, out: AudioNode, at: number, step: number) => void> = {

  start: (ctx, out, at) => {
    burst(ctx, out, at, {dur: .22, gain: .1, freq: 900, q: .6});
    tone(ctx, out, at, {type: 'triangle', from: shift(523), dur: .32, gain: .16, delay: .1});
    tone(ctx, out, at, {type: 'triangle', from: shift(784), dur: .36, gain: .13, delay: .14});
    tone(ctx, out, at, {type: 'sine', from: shift(1568), dur: .2, gain: .05, delay: .16});
  },

  primary: (ctx, out, at) => {
    tone(ctx, out, at, {type: 'sine', from: shift(220), to: 110, dur: .12, gain: .24});
    burst(ctx, out, at, {dur: .05, gain: .08, freq: 4200, q: 1.4});
    tone(ctx, out, at, {type: 'sine', from: shift(1760), dur: .09, gain: .04, delay: .03});
  },

  tap: (ctx, out, at) => {
    tone(ctx, out, at, {type: 'triangle', from: shift(660), to: 520, dur: .06, gain: .12});
    burst(ctx, out, at, {dur: .03, gain: .05, freq: 3200, q: 2});
  },
  toggleOn: (ctx, out, at) => tone(ctx, out, at, {type: 'sine', from: shift(520), to: 880, dur: .11, gain: .14}),
  toggleOff: (ctx, out, at) => tone(ctx, out, at, {type: 'sine', from: shift(760), to: 420, dur: .11, gain: .12}),

  segment: (ctx, out, at, step) => {
    const scale = [392, 440, 523, 587, 659, 784];
    tone(ctx, out, at, {type: 'triangle', from: shift(scale[Math.max(0, Math.min(scale.length - 1, step))], cents() / 3), dur: .09, gain: .13});
  },
  fold: (ctx, out, at) => burst(ctx, out, at, {dur: .09, gain: .07, freq: 1800, q: .5}),
  back: (ctx, out, at) => tone(ctx, out, at, {type: 'sine', from: shift(300), to: 140, dur: .14, gain: .2}),
  select: (ctx, out, at) => tone(ctx, out, at, {type: 'square', from: shift(1200), dur: .025, gain: .04}),
};

export function playUiSound(kind: UiSound, step = 0) {
  player.synth((ctx, out, at) => builders[kind](ctx, out, at, step));
}

export function uiSoundFor(button: Element): {kind: UiSound; step: number} {
  if (button.matches('.start-menu__launch')) return {kind: 'start', step: 0};
  if (button.matches('[data-cancel]')) return {kind: 'back', step: 0};
  if (button.hasAttribute('aria-pressed')) {
    const group = button.parentElement;
    if (group && group.querySelectorAll(':scope > button[aria-pressed]').length > 2)
      return {kind: 'segment', step: [...group.children].indexOf(button)};
    return {kind: button.getAttribute('aria-pressed') === 'true' ? 'toggleOff' : 'toggleOn', step: 0};
  }
  if (button.matches('.primary, [data-confirm]')) return {kind: 'primary', step: 0};
  return {kind: 'tap', step: 0};
}
