import { memo, type CSSProperties } from 'react';
import { useI18n } from '../i18n';
import { playerName, colorName } from '../i18n/tableCards';
import { Digits } from './fx/Motion';
import { Icon } from './icons/Icon';
import type { PlayerView } from '../app';
import type { LogEntry } from '../app/eventLog';
import type { KillMoment } from '../app/store';
import { EliminationFacts } from './Elimination';
import { describeTake, tableCopy } from './tableCopy';

const Tension = memo(function Tension({total,line,locked,color,source,from,to,preview,verdict}: {
  total:number; line:number; locked:boolean; color:PlayerView['currentColor'] | null;
  source:string; from:string; to:string; preview?:string; verdict?:string;
}) {
  const {t, locale} = useI18n();
  return <section className="chain" aria-label={t('chain.current')} data-near={total >= line-5 || verdict === 'certain'}
    data-danger={total >= line || verdict === 'certain'} data-locked={locked} data-verdict={verdict}
    style={{'--tension': Math.min(1, total / Math.max(1, line))} as CSSProperties}>
    <div className="chain-head">
      <div className="chain-count"><span><Icon name="plus"/>{t('chain.total')}</span><strong>+<Digits value={total}/></strong></div>
      <div className="chain-flags">
        {locked && <span><Icon name="lock"/> {t('chain.locked')}</span>}
        {color && <span><i className="color-chip" data-color={color} /> {t('chain.verdict',{color:colorName(locale,color)})}</span>}
      </div>
    </div>
    <meter className="tension-meter" aria-label={tableCopy.meter} value={Math.min(total,line)} min="0" max={line}/>
    {preview && <b className="take-preview">{tableCopy.take} {preview}</b>}
    <p className="chain-route">{t('chain.initiator',{name:source})} · {t('chain.from',{name:from})} → <b>{t('chain.target',{name:to})}</b></p>
  </section>;
});

export function KillEvidence({view,killMoment,entries}: {view:PlayerView; killMoment:KillMoment; entries:readonly LogEntry[]}) {
  const {t, locale} = useI18n();
  const {seats} = view;
  const name = (seat:number) => playerName(locale, seats[seat].name);
  const {seat,count,line,reflected} = killMoment;

  const id = entries[0]?.group?.id;
  const active = id === undefined ? [] : entries.filter(entry => entry.group?.id === id);
  const cause = active.find(({event}) => event.type === 'eliminated' && event.seat === seat);
  const receipt = active.find(({event}) => event.type === 'took')?.event;
  const moment = active.find(({event}) => event.type === 'killMoment' && event.seat === seat)?.event;
  const source = reflected ? 'backlash' : active[0]?.group?.kind;
  return <div className="kill-evidence">{cause ? <EliminationFacts view={view} entry={cause}/> : <>
        <p className="chain-route">{t('chain.received',{name:name(seat),count,line})}</p>
        {receipt?.type === 'took' ? <b>{tableCopy.receipt(count,receipt.flipped,receipt.drawn)}</b>
          : active[0]?.group?.kind === 'duel' && <b>{tableCopy.receipt(count,0,count)}</b>}
        {source && moment?.type === 'killMoment' && <p>{tableCopy.cause(tableCopy.source[source],name(moment.initiator),null,line)}</p>}
      </>}</div>;
}

export function ChainPanel({view, killMoment, entries=[]}: {view: PlayerView; killMoment?: KillMoment | null; entries?:readonly LogEntry[]}) {
  const {t, locale} = useI18n();
  const {chain, seats} = view;
  const name = (seat:number) => playerName(locale, seats[seat].name);
  if (killMoment) {
    const {seat, count, reflected} = killMoment;
    return <section className="chain" aria-label={t('chain.kill')} data-danger="true">
      <div className="chain-count"><span>{seats[seat].alive ? t('chain.moment') : t('shell.eliminated')}</span><strong>{count} {t('table.cardsUnit')}</strong></div>
      {reflected && <p><b>{t('chain.backlash',{name:name(seat)})}</b></p>}
      <KillEvidence view={view} killMoment={killMoment} entries={entries}/>
    </section>;
  }
  if (!chain) return null;
  return <Tension total={chain.total} line={view.killLine} locked={chain.locked} color={chain.verdictColor}
    source={name(chain.initiator)} from={name(chain.deliverer)} to={name(chain.target)}
    preview={view.takePreview ? describeTake(view.takePreview) : undefined} verdict={view.takePreview?.verdict}/>;
}

export function SeatBadges({chain, seat, target = chain?.target}: {target?: number; chain: PlayerView['chain']; seat: number}) {
  if (!chain) return null;
  return <Badges source={chain.initiator === seat} shield={chain.protected.includes(seat)} hit={target === seat}/>;
}

export function Badges({source,shield,hit}: {source:boolean; shield:boolean; hit:boolean}) {
  const {t} = useI18n();
  if (!source && !shield && !hit) return null;
  return <span className="seat-badges">
    {source && <span className="source-badge">{t('chain.source')}</span>}
    {shield && <span className="shield-badge"><Icon name="shield"/>{t('chain.shield')}</span>}
    {hit && <strong className="hit-badge">{t('chain.hit')}</strong>}
  </span>;
}
