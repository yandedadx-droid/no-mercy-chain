import { useEffect, useState, useSyncExternalStore } from 'react';
import { onFrame, observe, readings } from './clock';
import { audioCopy } from '../tableCopy';
import { recentCalls, subscribeAudio } from '../audio/bus';
import type { GameController } from '../../app/controller';
import { useI18n } from '../../i18n';
import type { Mood } from '../../app/atmosphere';

function TableReadings({game}:{game:GameController}) {
  const {t} = useI18n();
  const {atmosphere:a} = useSyncExternalStore(game.store.subscribe,game.store.getSnapshot,game.store.getSnapshot);
  const x = (i:number) => (48-a.curve.length+i)*4;
  const points = a.curve.map((sample,i) => x(i)+','+(34-sample.intensity*32)).join(' ');
  const moodColors: Record<Mood,string> = {bright:'#dd9e2c',neutral:'#8994a0',dark:'#73487d'};
  return <section aria-label={t('fx.diagnostics')}>
    <strong>{t('fx.intensity')} {a.intensity.toFixed(2)} · {t(`fx.${a.mood}`)} ({a.mood})</strong>
    <svg viewBox="0 0 192 43" width="192" height="43" role="img" aria-label={t('fx.curve')} style={{display:'block'}}>
      <title>{t('fx.curveInfo')}</title>
      <path d="M0 34H192M0 18H192M0 2H192" stroke="currentColor" opacity=".2"/>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2"/>
      {a.curve.map((sample,i)=><rect key={i} x={x(i)} y="38" width="4" height="4" fill={moodColors[sample.mood]}/>)}
    </svg>
    <strong>{t('fx.eggs')} · {a.eggHistory.length}</strong>
    <ol>{a.eggHistory.map(({kind,turn})=><li key={kind}>{t('fx.turnNo',{turn})} · {t(`fx.${kind}`)}</li>)}</ol>
  </section>;
}

function Readings() {
  const {t} = useI18n();
  const calls = useSyncExternalStore(subscribeAudio, recentCalls);
  const hits = useSyncExternalStore(observe, readings, readings);
  return <>
    <ol>{calls.map((key, i) => <li key={i}>{key}</li>)}</ol><table><caption>{t('fx.sync')}</caption><thead><tr><th>{t('fx.sfx')}</th><th>{t('fx.sourceStart')}</th><th>{t('fx.outputStart')}</th><th>{t('fx.hitFrame')}</th><th>{t('fx.peak')}</th><th>{audioCopy.accent}</th><th>{audioCopy.accentOffset}</th></tr></thead>
    <tbody>{hits.map((hit,i) => <tr key={i}><td>{hit.key}</td><td>{(hit.contextStart*1000).toFixed(1)}</td><td>{hit.onset.toFixed(1)}</td><td>{hit.frame.toFixed(1)}</td><td>{hit.delta.toFixed(1)}</td><td title={hit.voice}>{hit.accentAt?.toFixed(1) ?? '—'}</td><td>{hit.accentAt === undefined ? '—' : (hit.accentAt-hit.frame).toFixed(1)}</td></tr>)}</tbody></table></>;
}

export function AudioHistory({game}:{game:GameController|null}) {
  const {t} = useI18n();
  const [open,setOpen] = useState(false);
  return <details className="fx-readings" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t('fx.summary')}</summary>
    {open && <>{game && <TableReadings game={game}/>}<Readings/></>}
  </details>;
}

export function FpsMeter() {
  const {t} = useI18n();
  const [fps, setFps] = useState<number | null>(null);
  useEffect(() => {
    let start = performance.now(), frames = 0;
    return onFrame(sample);
    function sample(now: number) {
      frames++;
      if (now - start >= 500) {
        setFps(Math.round(frames * 1000 / (now - start)));
        frames = 0;
        start = now;
      }
    }
  }, []);
  return <output className="fx-fps">{t('fx.fps')} {fps ?? '…'} FPS</output>;
}
