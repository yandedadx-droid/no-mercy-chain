type Tick = (frame: number) => void;
const listeners = new Set<Tick>();
let pending = 0;

const intervals: number[] = [];
let lastFrame: number | undefined;
export function impactBoundary(peak: number, interval: number) { return peak - interval/2; }
export function refreshInterval() {
  if (intervals.length < 5) return 1000/60;
  return [...intervals].sort((a,b) => a-b)[Math.floor(intervals.length/2)];
}
function pump(frame: number) {
  if (lastFrame !== undefined) {
    intervals.push(frame-lastFrame);
    if (intervals.length > 21) intervals.shift();
  }
  lastFrame = frame;
  pending = 0;
  for (const tick of [...listeners]) tick(frame);
  if (listeners.size && !pending) pending = requestAnimationFrame(pump);
}
export function onFrame(tick: Tick) {
  listeners.add(tick);
  if (!pending) pending = requestAnimationFrame(pump);
  return () => {
    listeners.delete(tick);
    if (!listeners.size) { cancelAnimationFrame(pending); pending = 0; lastFrame = undefined; }
  };
}

export function sampleRefreshRate() {
  let count = 0;
  const stop = onFrame(() => { if (++count >= 22) stop(); });
  return stop;
}
export interface Impact { voice?: string; accentAt?: number; key: string; onset: number; contextStart: number; hitMs: number; frame: number; delta: number }
let history: Impact[] = [];
const changes = new Set<() => void>();
export const readings = () => history;
export const observe = (f: () => void) => { changes.add(f); return () => { changes.delete(f); }; };
export function measure(key: string, onset: number, hitMs: number, frame: number, contextStart: number) {
  const row = {key, onset, hitMs, frame, contextStart, delta:frame-onset-hitMs};
  history = [...history.slice(-19), row];
  changes.forEach(f => f());
  window.dispatchEvent(new CustomEvent('table-impact', {detail:row}));
}
export function addVoiceAccent(beat: {key:string; voice?:string; accentAt?:number; observedFrame?:number}) {
  const {voice,accentAt,observedFrame:frame} = beat;
  if (accentAt === undefined || frame === undefined) return;
  history = history.map(row => row.frame === frame && row.key === beat.key ? {...row, voice, accentAt} : row);
  changes.forEach(f => f());
  window.dispatchEvent(new CustomEvent('table-voice-impact',{detail:{key:beat.key,voice,frame,accentAt,delay:accentAt-frame}}));
}
