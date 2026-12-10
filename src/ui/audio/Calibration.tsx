import { useEffect, useRef, useState } from 'react';
import { clampCalibration } from '../../app/audioSettings';
import { audioCopy as copy } from '../tableCopy';
import { player } from './player';

const intervalMs = 640;
const tapsRequired = 8;
type Mode = 'metronome' | 'tap';

export function AudioCalibration() {
  const [mode,setMode] = useState<Mode|null>(null);
  const [count,setCount] = useState(0);
  const [status,setStatus] = useState('');
  const lamp = useRef<HTMLSpanElement>(null);
  const first = useRef(0);
  const samples = useRef<{beat:number; error:number}[]>([]);
  const correction = player.settings.calibrationMs;
  const muted = player.settings.muted || !player.settings.master || !player.settings.sfx;

  useEffect(() => {
    if (!mode || muted) return;
    const abort = new AbortController();
    let timer = 0;
    let flash: Animation | undefined;

    first.current = performance.now() + Math.max(350, player.latencyMs+100);
    function schedule(n: number) {
      const target = first.current + n*intervalMs;
      if (!player.calibrationTick(target,abort.signal)) {
        setStatus(copy.unavailable);
        setMode(null);
        return;
      }
      if (mode === 'metronome' && lamp.current) {
        flash?.cancel();
        flash = lamp.current.animate([{opacity:1},{opacity:.12}],{duration:120,fill:'none'});
        flash.startTime = target;
      }
      const next = target + intervalMs - Math.max(250,player.latencyMs+80);
      timer = window.setTimeout(() => schedule(n+1),Math.max(1,next-performance.now()));
    }
    schedule(0);
    return () => {abort.abort(); window.clearTimeout(timer); flash?.cancel();};
  }, [mode,muted]);

  function start(next: Mode) {
    player.unlock();
    samples.current = [];
    setStatus('');
    setCount(0);
    setMode(next);
  }
  function tap() {
    const now = performance.now();
    const beat = Math.round((now-first.current)/intervalMs);
    if (beat < 0 || beat <= (samples.current.at(-1)?.beat ?? -1)) return;
    samples.current.push({beat,error:now-first.current-beat*intervalMs});
    setCount(samples.current.length);
    if (samples.current.length !== tapsRequired) return;
    const mean = samples.current.reduce((sum,t) => sum+t.error,0)/tapsRequired;
    const calibrationMs = clampCalibration(correction+mean);
    player.update({calibrationMs});
    setMode(null);
    setStatus(copy.saved(calibrationMs));
  }

  return <fieldset className="audio-calibration">
    <legend>{copy.sync}</legend>
    <p>{copy.detected(player.detectedLatencyMs)}{player.detectedLatencyMs > 80 && ' · '+copy.high}</p>
    <label>{copy.adjust} <output>{correction} ms</output>
      <input type="range" min="-200" max="200" step="1" value={correction} disabled={mode === 'tap'}
        onChange={e => player.update({calibrationMs:Number(e.target.value)})}/></label>
    {muted && <p>{copy.muted}</p>}
    {!mode ? <div>
      <button type="button" disabled={muted} onClick={() => start('metronome')}>{copy.metronome}</button>
      <button type="button" disabled={muted} onClick={() => start('tap')}>{copy.tapTest}</button>
    </div> : <>
      <p>{mode === 'tap' ? copy.tapTip : copy.alignTip}</p>
      {mode === 'metronome' ? <span className="calibration-light" ref={lamp} aria-hidden="true"/> :
        <button type="button" data-calibration-tap disabled={muted} onPointerDown={e => {
          if (e.isPrimary && e.button === 0) tap();
        }} onClick={e => { if (e.detail === 0) tap(); }}>{copy.tap} {count}/{tapsRequired}</button>}
      <button type="button" onClick={() => setMode(null)}>{copy.stop}</button>
    </>}
    {status && <p role="status">{status}</p>}
  </fieldset>;
}
