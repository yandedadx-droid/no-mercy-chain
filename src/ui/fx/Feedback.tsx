import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { type GameEvent, type PlayerView } from '../../app';
import { useI18n } from '../../i18n';
import { colorName, playerName } from '../../i18n/tableCards';
import { CardFace } from '../cards';
import { cardUrl } from '../cardAssets';
import { Lights } from './Motion';
import { scenes } from './score';
import { attachDecoration } from './decorations';
import { choreograph } from './choreography';
import { cardMotion } from './flights';
import './feedback.css';
import './cardFx.css';

const useAnchorLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function caption(e: GameEvent, view: PlayerView, {t, locale}: ReturnType<typeof useI18n>): string | undefined {
  switch (e.type) {
    case 'turnStarted': return locale === 'en' && e.seat === view.seat ? t('fx.yourTurn') : t('fx.turn', {name:playerName(locale, view.seats[e.seat].name)});
    case 'passed': return t('fx.pass');
    case 'betAttached': return t('fx.betAttached');
    case 'coinMoved': return t('fx.coins', {count:e.amount});
    case 'chainEnded': return t('fx.chainEnded');
    case 'chainStarted': return t('fx.chain');
    case 'chainPassed': return t('fx.passChain');
    case 'chainBounced': return t('fx.bounce');
    case 'backlash': return t('fx.backlash');
    case 'chainLocked': return t('fx.locked');
    case 'protectedSet': return e.active ? t('fx.dodge') : t('fx.unprotected');
    case 'verdictColorSet': return t('fx.verdict', {color:colorName(locale, e.color)});
    case 'colorChosen': return colorName(locale,e.color);
    case 'killMoment': return t('fx.kill');
    case 'eliminated': return t('fx.out');
    case 'killLineChanged': return e.previous + ' ↘ ' + e.current;
    case 'uno': return t('fx.uno');
    case 'gameOver': return e.result.winners.includes(0) ? t('fx.won') : t('fx.lost');
    case 'saveRevealed': return e.card.kind === 'deathEye' ? t('fx.eye') : t('fx.lastStand');
    case 'flipped': return t('fx.flip');
    case 'mercyUsed': return t('fx.mercy');
    case 'betPlaced': return t('fx.bet');
    case 'betResolved': return {hit:t('fx.hit'), miss:t('fx.miss'), dead:t('fx.dead')}[e.outcome];
    case 'deathEyeUsed': return t('fx.eye');
    case 'lastStandDiscarded': return t('fx.lastStand');
    case 'duelStarted': return t('fx.duel');
    case 'duelRevealed': return t('fx.reveal');
    case 'swapDone': return t('fx.swap');
    case 'shuffleDone': return t('fx.shuffle');
    case 'reshuffled': return t('fx.reshuffle');
    case 'discardedFromHand': return t('fx.discard', {count:e.cards.length});
    case 'directionChanged': return e.direction === 1 ? t('fx.clockwise') : t('fx.counterclockwise');
  }
}

function anchors(e: GameEvent): [string, string] {
  const seat = (n: number) => '[data-fx-seat="' + n + '"]';
  switch (e.type) {
    case 'cardPlayed': return [seat(e.seat), '.discard-anchor img'];
    case 'drew': return ['.draw-anchor img', seat(e.seat)];
    case 'reshuffled': case 'shuffleDone':
    case 'flipped': return ['.draw-anchor img', '.draw-anchor img'];
    case 'saveRevealed': return ['.discard-anchor img', '.discard-anchor img'];
    case 'chainStarted': return [seat(e.chain.deliverer), seat(e.chain.target)];
    case 'chainPassed': case 'chainBounced': case 'backlash': return [seat(e.from), seat(e.to)];
    default: return ['.fx-stage', '.fx-stage'];
  }
}

function isDeathEye(e: GameEvent) {
  return e.type === 'deathEyeUsed' || (e.type === 'saveRevealed' && e.card.kind === 'deathEye');
}

function isParry(e: GameEvent, view: PlayerView) {
  const isArrow = (kind: string) => kind === 'counter' || kind === 'parry4' || kind === 'parry8';
  if (e.type === 'cardPlayed') return isArrow(e.card.kind) || (e.carry ? isArrow(e.carry.kind) : false);
  if (e.type !== 'chainBounced') return false;
  const step = view.chain?.steps.at(-1);
  const card = step?.carry ?? step?.card;
  return card ? isArrow(card.kind) : false;
}

function isPowerCard(e: GameEvent) {
  return e.type === 'cardPlayed' && ['wild10', 'wild6', 'deathEye', 'lastStand', 'parry8', 'verdict'].includes(e.card.kind);
}

export function DeathEyeOverlay({phase, duration = 900}: {phase?: 'opening' | 'scan' | 'closing'; duration?: number}) {
  const {t} = useI18n();
  return <div className="fx-layer fx-eye-persistent" data-eye-phase={phase} data-death-eye="true"
    style={{'--duration': duration + 'ms'} as CSSProperties}>
    <div className="death-eye-scene" data-testid="death-eye-scene" aria-label={t('fx.eyeScene')}>
      <div className="death-eye" aria-hidden="true"><i/></div>
    </div>
  </div>;
}

function Receipt({total}: {total: number}) {
  const {t} = useI18n();
  const steps = Math.min(5, total);
  const counts = Array.from({length: steps + 1}, (_, i) => steps ? Math.round(total * i / steps) : 0);
  return <span className="fx-receipt" aria-label={t('fx.takeCount', {count:total})}>{t('fx.take')} <span className="fx-window">
    <span className="fx-roll" style={{'--travel': -steps + 'em'} as CSSProperties}>
      {counts.map(n => <span key={n}>{n}</span>)}
    </span></span> {t('fx.cards')}</span>;
}

interface Props {
  children?: ReactNode;
  event: GameEvent;
  view: PlayerView;
  duration: number;
  finish: (e: GameEvent) => void;
  skip: () => void;
  deathEyePhase?: 'opening' | 'scan' | 'closing';
}
export function Feedback({event: e, view, duration, finish, skip, deathEyePhase, children}: Props) {
  const language = useI18n();
  const {t} = language;
  const ref = useRef<HTMLDivElement>(null);
  const [from, to] = anchors(e);
  const atSeat = e.type === 'eliminated' || e.type === 'uno' ? e.seat : null;

  useAnchorLayout(() => {
    const el = ref.current!;
    const table = el.closest('.table-page')!;
    const kind = e.type === 'cardPlayed' ? 'dust' : e.type === 'eliminated' ? 'seat-shards'
      : e.type === 'shuffleDone' || e.type === 'reshuffled' ? 'riffle' : null;
    const decoration = kind && attachDecoration(table,el,kind);
    const origin = el.getBoundingClientRect();
    const point = (selector: string, top = false) => {
      const rect = table.querySelector(selector)!.getBoundingClientRect();
      return {x: rect.left + rect.width / 2 - origin.left, y: rect.top + (top ? 0 : rect.height / 2) - origin.top};
    };
    const a = point(from);
    const b = from === to ? a : point(to);
    const label = atSeat !== null ? point('[data-fx-seat="' + atSeat + '"]', true)
      : from === '.fx-stage' ? a : point('.fx-stage');
    const dx = b.x - a.x, dy = b.y - a.y;

    const stop = choreograph(el,e,view);
    for (const [key, value] of Object.entries({x:a.x, y:a.y, dx, dy, length:Math.hypot(dx,dy), lx:label.x, ly:label.y})) {
      el.style.setProperty('--' + key, value + 'px');
    }
    el.style.setProperty('--angle', Math.atan2(dy,dx) + 'rad');
    return () => { stop?.(); if (decoration) decoration.remove(); };
  }, [from, to, atSeat,e,view]);
  useEffect(() => {
    const timer = setTimeout(() => {

      if (e.type === 'gameOver') finish(e);
      else if (ref.current) ref.current.hidden = true;
    }, duration);
    return () => clearTimeout(timer);
  }, [duration, e, finish]);

  const scene = scenes.get(e);
  const motion = scene?.motion ?? cardMotion(e, view, duration);
  const warning = scene?.beats.some(b => b.key === 'kill.warning');
  const mode = e.type === 'chainStarted' ? 'chain' : e.type === 'killMoment' ? 'kill' : e.type === 'eliminated' ? 'out'
    : e.type === 'uno' ? 'uno' : e.type === 'gameOver' ? (e.result.winners.includes(0) ? 'victory' : 'defeat') : null;
  const faces = e.type === 'flipped' || e.type === 'saveRevealed' ? [e.card]
    : e.type === 'duelRevealed' ? [e.actorCard,e.targetCard]
    : e.type === 'deathEyeUsed' ? e.privateTo?.drawn ?? [] : [];
  const beam = ['chainStarted','chainPassed','chainBounced','backlash'].includes(e.type);
  const full = e.type === 'killMoment' || e.type === 'gameOver';
  const label = caption(e, view, language);
  const deathEye = isDeathEye(e) || !!deathEyePhase;
  const parry = isParry(e, view);
  const power = isPowerCard(e);
  const lastStand = e.type === 'lastStandDiscarded' || (e.type === 'saveRevealed' && e.card.kind === 'lastStand');
  const plusTen = e.type === 'cardPlayed' && e.card.kind === 'wild10';

  const played = e.type === 'cardPlayed' ? e.card : null;
  const signature = played && played.kind !== 'num' ? played.kind : undefined;
  return <div ref={ref} className="fx-layer" data-full={full || undefined} data-reveal={!!faces.length || undefined} data-effect={e.type} data-fx-event={e.type} data-eye-phase={deathEyePhase}
    data-death-eye={deathEye || undefined} data-last-stand={lastStand || undefined} data-power-impact={power || undefined}
    data-parry-impact={parry || undefined} data-plus-ten={plusTen || undefined}
    data-card-kind={signature} data-card-color={signature ? played!.color ?? (e.type === 'cardPlayed' ? e.carry?.color : undefined) ?? 'W' : undefined}
    data-seat={'seat' in e ? e.seat : undefined} data-flight-total={motion?.total} data-flight-shown={motion?.flights.length}
    style={{'--duration': duration + 'ms','--tail':scene?.beats.length ? Math.max(80,duration-(scene.beats[0].at-scene.start))+'ms' : undefined} as CSSProperties}>
    {mode && <Lights mode={mode} color={view.currentColor}/>}
    {signature && <i className="card-sig" aria-hidden="true"><i/></i>}
    {warning && <Lights mode="warning"/>}
    {scene?.deal?.seats.map((_,i) => <div className="fx-flight" key={i}><img src={cardUrl('back')} alt=""/></div>)}
    {deathEye && <div className="death-eye-scene" data-testid="death-eye-scene" aria-label={t('fx.eyeScene')}>
      <div className="death-eye" aria-hidden="true"><i/></div>
    </div>}
    {lastStand && <div className="last-stand-ripple" data-testid="last-stand-ripple" aria-hidden="true">
      <i/><i/><i/>
    </div>}
    {plusTen && <div className="plus-ten-impact" data-testid="plus-ten-impact" aria-hidden="true">+10</div>}
    {parry && <div className="parry-arrow" data-testid="parry-arrow" aria-hidden="true">↶</div>}
    {beam && <div className="fx-beam" aria-hidden="true"><i /></div>}
    {e.type === 'cardPlayed' && (e.carry ? [e.card, e.carry] : [e.card]).map((card,i) =>
      <div key={card.id} className="fx-flight" style={{animationDuration:(e.carry ? duration / 2 : duration) + 'ms',
        animationDelay:(i * duration / 2) + 'ms'}}><CardFace card={card}/></div>)}
    {motion?.counter && <b className="fx-counter" data-testid="flight-counter" aria-hidden="true">+0</b>}
    {!!faces.length && <div className="peel-group"><div className="fx-reveal">{faces.map((card,i) => <div className="peel-card" key={i}>
      {card ? <CardFace card={card}/> : <b>{t('fx.noCommit')}</b>}<img className="peel-back" src={cardUrl('back')} alt=""/></div>)}</div>
      <button onClick={skip}>{t('fx.skipReveal')}</button></div>}
    {full ? <div className="fx-screen"><i className="screen-burst" aria-hidden="true"/><strong className="fx-word">{label}</strong>
      {e.type === 'killMoment' && <><span className="kill-stamp">{t('fx.killCheck')}</span>{children}<button onClick={skip}>{t('fx.skipEffect')}</button></>}</div>
    : (label || e.type === 'took') && <div className="fx-caption" data-color={'color' in e ? e.color : undefined}
      data-timed={!!scene?.beats.length && !scene.deal && e.type !== 'cardPlayed' || undefined}>
      <b className="fx-word">{e.type === 'chainLocked' && <i className="fx-lock"/>}
        {e.type === 'protectedSet' && e.active && <i className="fx-shield"/>}
        {e.type === 'took' ? <Receipt total={e.total}/> : <BounceText text={label}/>}</b>
    </div>}
  </div>;
}

function BounceText({text}: {text: string | undefined | null}) {
  if (!text) return null;
  const letters = Array.from(text);
  if (letters.length > 12) return <>{text}</>;
  return <>{letters.map((ch, i) => <span key={i} className="bounce-ch" style={{'--ci': i} as CSSProperties}>{ch}</span>)}</>;
}
