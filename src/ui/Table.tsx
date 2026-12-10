import { useI18n } from '../i18n';
import { playerName, colorName, localizedCardName } from '../i18n/tableCards';
import { QuickReference, referenceTopic } from './QuickReference';
import { Digits, Lights } from './fx/Motion';
import { Icon } from './icons/Icon';
import { player } from './audio/player';
import { scenes } from './fx/score';
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type CSSProperties } from 'react';
import { delays, playbackSpeed, GameController } from '../app/controller';
import { cardImageKey, type GameEvent, type PlayerView } from '../app';
import { cardUrl } from './cardAssets';
import { CardFace } from './cards';
import { Badges, ChainPanel, KillEvidence } from './Chain';
import { CoinControls } from './CoinControls';
import { Decisions } from './Decisions';
import { BetLedger, Elimination, EliminationFacts } from './Elimination';
import { EventLog } from './EventLog';
import { DeathEyeOverlay, Feedback } from './fx/Feedback';
import { EggBanner, atmosphereStyle } from './fx/AtmosphereFx';
import type { Atmosphere } from '../app/atmosphere';
import { AudioControls } from './AudioControls';
import { nearKillLine } from './audio/events';
import { tableCopy } from './tableCopy';
import { useTableQuality } from './fx/quality';
import type { LogEntry } from '../app/eventLog';
import { tableBurst } from './fx/tableBursts';
import { numberMode, pickedBy, polygonClipPath, tableGeometry, type TableGeometry, type TableMode } from './tableGeometry';
import { savedTableMaterial, type TableMaterial } from '../app/settings';
import './fx/pacing.css';
import './tableSurface.css';
import './tableArt.css';

function useTableStage() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({width:0, height:0});
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      setSize(current => Math.abs(current.width - box.width) < .5 && Math.abs(current.height - box.height) < .5
        ? current : {width:box.width, height:box.height});
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, size] as const;
}

const Opponent = memo(function Opponent({seat,index,x,y,picking,name,count,coins,bet,alive,current,source,shield,target,hit,uno,order,thinking}: {
  seat:number; index:number; x:number; y:number; picking:number; name:string; count:number; coins:number; bet:number | null; order:number;
  alive:boolean; current:boolean; source:boolean; shield:boolean; target:boolean; hit:boolean; uno:boolean; thinking:boolean;
}) {
  const {t} = useI18n();

  const full = count + picking <= 6;

  const backs = count === 0 ? 0 : full ? count + picking : Math.min(15, Math.max(4, count));
  return <div className="opponent" data-fx-seat={seat} data-target={target} data-current={current} data-out={!alive}
    data-hit-react={hit || undefined} data-uno-react={uno || undefined}
    data-thinking={thinking || undefined} data-small-hand={thinking && count <= 6 || undefined}
    style={{left:x+'px', top:y+'px', '--seat-index':seat, '--arc-index':index} as CSSProperties}>
    <Badges source={source} shield={shield} hit={target}/>
    <strong><Icon name="robot"/><span>{name}</span></strong>
    <span className="thinking" role={thinking ? 'status' : undefined} aria-label={thinking ? t('table.thinking') : undefined} aria-hidden={!thinking}>
      <i/><i/><i/>
    </span>
    <div className="backs" aria-hidden="true" data-full={full || undefined} data-visible={backs}>
      {Array.from({length:backs},(_,j) => {
        const turn = backs === 1 ? 0 : (j / (backs - 1) - .5) * 132;
        const radians = turn * Math.PI / 180;
        const fanX = Math.sin(radians) * 21;
        const fanY = -Math.cos(radians) * 21;
        return <span className="opponent-card" key={j} data-picked={full && j >= backs - picking || undefined}
          style={{'--i':j, '--n':backs, '--fan-x':fanX.toFixed(2)+'px', '--fan-y':fanY.toFixed(2)+'px',
            '--fan-rot':turn.toFixed(2)+'deg'} as CSSProperties}><img src={cardUrl('back')} alt=""/></span>;
      })}
      {count > 0 && <b className="fan-count"><Digits value={count}/></b>}
    </div>
    <small className="seat-facts"><span><Icon name="cards"/><Digits value={count}/> {t('table.cardsUnit')}</span><span><Icon name="coin"/><Digits value={coins}/></span></small>
    {picking > 0 && count + picking <= 6 && <b className="pick-status">{t('table.picking',{picked:picking,left:count})}</b>}
    {count === 1 && <b className="seat-uno">UNO!</b>}
    {!alive && <b className="elimination"><Icon name="skull"/>{t('shell.place',{place:order})}</b>}
    {bet !== null && <b className="seat-bet">{t('table.bet',{event:bet})}</b>}
  </div>;
});

function Opponents({view, target, atmosphere, presenting, geometry, thinking}: {
  view: PlayerView; target?: number; atmosphere: Atmosphere; presenting?: GameEvent; geometry: TableGeometry; thinking?: number | null;
}) {
  const {locale} = useI18n();
  const others = Array.from({length:view.seats.length - 1}, (_,i) => (view.seat! + i + 1) % view.seats.length);
  const acting = target ?? view.current;
  return <div className="opponents">{others.map((n,i) => {
    const seat = view.seats[n];
    const {center} = geometry.seats[i];
    return <Opponent key={seat.person} seat={n} index={i} x={center.x - geometry.box.left} y={center.y - geometry.box.top}
      picking={pickedBy(presenting, n)} name={playerName(locale,seat.name)}
      count={seat.handCount} coins={seat.coins} bet={seat.bet} order={view.eliminationOrder.indexOf(seat.person)+1}
      alive={seat.alive} current={acting === n} source={seat.alive && view.chain?.initiator === n}
      shield={seat.alive && (view.chain?.protected.includes(n) ?? false)} target={seat.alive && target === n}
      hit={seat.alive && atmosphere.hitSeat === n} uno={seat.alive && atmosphere.unoSeat === n}
      thinking={thinking === n}/>;
  })}</div>;
}

function TurnArrow({view,actor}: {view:PlayerView; actor:number}) {
  const {locale} = useI18n();
  const relative = (actor - view.seat! + view.seats.length) % view.seats.length;
  const angle = relative * 360 / view.seats.length - 180;
  return <div className="turn-arrow" aria-label={tableCopy.turnArrow} style={{'--heading':angle+'deg'} as CSSProperties}>
    <span aria-hidden="true">↑</span>{playerName(locale,view.seats[actor].name)}</div>;
}

function Status({view}: {view: PlayerView}) {
  const {t, locale} = useI18n();
  return <div className="table-status">
    <strong className="turn-count" data-testid="turn">{t('table.turn',{turn:Math.max(1,view.normalTurns),cap:view.turnCap})}</strong>
    <span><Icon name={view.direction === 1 ? 'clockwise' : 'counterclockwise'}/>{t(view.direction === 1 ? 'table.clockwise' : 'table.counterclockwise')}</span>
    <b className="readout" data-color={view.currentColor}><i className="color-chip"/>{t('table.color')} · {colorName(locale,view.currentColor)}</b>
  </div>;
}

function downloadLog(game: GameController) {
  const log = game.exportLog();
  const url = URL.createObjectURL(new Blob([JSON.stringify(log)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `nomercy-${log.config.seed}-${log.createdAt.replace(/:/g, '-')}.json`;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function Results({view, seed, firstPlayer, replay, menu, download, atmosphere, entries}: {
  entries:readonly LogEntry[];
  view: PlayerView; seed: number; firstPlayer: string; download: () => void; replay: () => void; menu: () => void; atmosphere: Atmosphere;
}) {
  const {t, locale} = useI18n();
  const [copy, setCopy] = useState<'shell.copy' | 'shell.copied' | 'shell.copyManual'>('shell.copy');
  const result = view.result!;
  const won = result.winners.includes(0);
  const title = won ? (result.winners.length > 1 ? t('shell.tie') : t('shell.win')) : (view.seats[view.seat!].alive ? t('shell.defeat') : t('shell.out'));
  const advanced = useRef(false);
  useEffect(() => { if (!advanced.current) { advanced.current = true; player.radio?.step(1); } }, []);
  const photofinish = atmosphere.eggHistory.some(entry => entry.kind === 'photofinish');
  const endCard = view.hand[0] ?? (won && result.reason === 'emptyHand' ? view.topCard : null);
  const art = endCard ? import.meta.env.BASE_URL + 'cards/' + cardImageKey(endCard) + '.jpg' : cardUrl('back');
  return <main className="end-sheet"><Lights mode={won ? 'victory' : 'defeat'}/>
    {won && <div className="confetti" aria-hidden="true">{Array.from({length:24},(_,i) => <i key={i} style={{'--i':i} as CSSProperties}/>)}</div>}<div className="end-art" aria-hidden="true" data-hand-react={atmosphere.handReaction}><img src={art} alt="" /></div>
    <AudioControls/>
    <div className="edition"><Icon name={won ? 'crown' : 'skull'}/>{t('shell.result')}</div><h1>{title}</h1>
    {photofinish && <div className="photofinish-stamp" data-result-stamp="photofinish">{t('shell.stamp')}</div>}
    <h2>{t('shell.winner')}{result.winners.map(id => playerName(locale,view.seats.find(s => s.person === id)!.name)).join(locale === 'zh' ? '、' : ', ')}</h2>
    <p>{{emptyHand:t('shell.emptyHand'), lastAlive:t('shell.lastAlive'), turnCap:t('shell.turnCap')}[result.reason]}</p>
    <Elimination view={view} seat={view.seat!} />
    <div className="specs"><span><b>{result.normalTurns}</b>{t('shell.turns')}</span><span>{t('shell.firstPlayer')}{firstPlayer}</span><span>{t('shell.seed')}<b data-testid="result-seed">{seed}</b></span></div>
    {(entries.some(e => e.event.type === 'eliminated' && e.event.cause) || !!view.bets?.length) &&
      <div className="result-record" aria-label={tableCopy.review}>
        {entries.filter(e => e.event.type === 'eliminated' && e.event.cause).reverse().map(e =>
          <EliminationFacts key={e.event.type === 'eliminated' ? e.event.seat : ''} view={view} entry={e}/>)}
        <BetLedger view={view} history/>
      </div>}
    <div className="actions"><button className="primary" onClick={replay}>{t('shell.again')}</button><button onClick={menu}>{tableCopy.changeRules}</button><button data-cancel onClick={menu}>{t('shell.menu')}</button>
      <button onClick={download}>{t('shell.export')}</button>
      <button onClick={async () => {try {await navigator.clipboard.writeText(String(seed)); setCopy('shell.copied');} catch {setCopy('shell.copyManual');}}}>{t(copy)}</button></div>
  </main>;
}

export function Table({game, menu, replay, panel, showAdvice = true}: {showAdvice?:boolean; panel?:ReactNode; game: GameController; menu: () => void; replay: () => void}) {
  const quality = useTableQuality();
  const {t, locale} = useI18n();
  const state = useSyncExternalStore(game.store.subscribe, game.store.getSnapshot, game.store.getSnapshot);
  const {view, request, paused, duel} = state;
  const [stageRef, stageSize] = useTableStage();
  const material: TableMaterial = savedTableMaterial();
  const geometry = tableGeometry(view?.seats.length ?? 4, stageSize.width || 1, stageSize.height || 1);
  const [finished, finish] = useState<GameEvent | null>(null);
  const speed = playbackSpeed(game.settings.speed, state.watching);
  const entry = game.presentation?.event;
  const eyePhase = state.atmosphere.eyePhase ?? undefined;
  const duration = game.presentation?.duration ?? 0;
  const active = entry && finished !== entry && duration > 0 && !request;
  const lastBurst = useRef<GameEvent | undefined>(undefined);
  useEffect(() => {
    if (!active || !entry || lastBurst.current === entry) return;
    lastBurst.current = entry;
    if (view) tableBurst(entry, view);
  }, [active, entry, view]);
  const [rules, setRules] = useState(false);
  useEffect(() => {
    function help(e: KeyboardEvent) {
      if (e.key !== '?' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || view?.result) return;
      e.preventDefault();
      setRules(true);
      game.pause();
    }
    window.addEventListener('keydown', help);
    return () => window.removeEventListener('keydown', help);
  }, [game,view?.result]);
  function closeHelp() {
    setRules(false);
    if (state.watching !== 'choice') game.resume();
  }
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!paused || (state.watching === 'choice' && !rules)) return;
    dialog.current?.showModal();
    player.pauseMusic(true);
    return () => player.pauseMusic(false);
  }, [paused,state.watching,rules]);
  if (!view) return null;
  const duelReveal = duel ? state.log.find(({event}) => event.type === 'duelRevealed')?.event : undefined;
  function duelFace(face: string, index: number) {
    if (face === '待扣牌') return t('table.waitCommit');
    if (face === '已扣牌') return t('table.committed');
    const card = duelReveal?.type === 'duelRevealed' && (index === 0 ? duelReveal.actorCard : duelReveal.targetCard);
    return card ? localizedCardName(locale,card) : t('table.emptyCommit');
  }
  const outcome = duel?.result ? state.log.find(({event}) => event.type === 'duelResult' || event.type === 'duelCancelled')?.event : undefined;
  const duelResult = outcome?.type === 'duelResult' ? t('table.duelResult',{
    winner:playerName(locale,view.seats[outcome.winner].name), loser:playerName(locale,view.seats[outcome.loser].name), penalty:outcome.penalty,
  }) : outcome?.type === 'duelCancelled' ? t('table.duelCancelled',{name:playerName(locale,view.seats[outcome.seat].name)}) : null;
  const previousTop = active && entry.type === 'cardPlayed' ? scenes.get(entry)?.previousTop : undefined;
  if (state.error) return <main role="alert">{t('table.interrupted')} · {locale === 'en' && /\p{Script=Han}/u.test(state.error) ? t('table.errorHint') : state.error} <button data-cancel onClick={menu}>{t('shell.menu')}</button></main>;
  if (view.result && !active && !paused) return <Results entries={state.log} download={() => downloadLog(game)} view={view} seed={game.settings.seed} firstPlayer={playerName(locale,game.opening.name)} menu={menu} replay={replay} atmosphere={state.atmosphere} />;
  const tableMode: TableMode = state.killMoment ? 'kill' : duel ? 'duel' : view.chain ? 'chain' : numberMode(state.log) ?? 'normal';
  return <main ref={quality} className="table-page" data-motion={duration > 0} data-mood={state.atmosphere.mood} data-intensity={state.atmosphere.intensity.toFixed(3)}
    style={{...atmosphereStyle(state.atmosphere),'--beat': delays[speed] + 'ms'} as CSSProperties}>
    {active && <Feedback key={state.log.length} event={entry} view={view} duration={duration} deathEyePhase={eyePhase} finish={finish}
      skip={() => { scenes.get(entry)?.abort.abort(); finish(entry); game.skipPresentation(entry); }}>
      {entry.type === 'killMoment' && state.killMoment && <KillEvidence view={view} killMoment={state.killMoment} entries={state.log}/>}
    </Feedback>}
    {!active && (eyePhase === 'opening' || eyePhase === 'scan') && <DeathEyeOverlay phase="scan" />}
    <EggBanner atmosphere={state.atmosphere}/>
    <Status view={view}/>
    <nav className="table-tools" aria-label={t('table.tools')}>
      <AudioControls table duck={!!active && entry?.type === 'killMoment'}>{panel}</AudioControls>
      <button aria-label={t('shell.pauseButton')} disabled={state.watching === 'choice'} onClick={() => {setRules(false); game.pause();}}><Icon name="pause"/></button>
    </nav>
    {paused && (rules || state.watching !== 'choice') && <dialog ref={dialog} className={rules ? "pause-menu quick-ref" : "pause-menu"} aria-label={rules ? t('shell.rules') : t('shell.pauseMenu')} onCancel={e => {e.preventDefault(); closeHelp();}}>
      {rules ? <QuickReference initialTopic={referenceTopic(request)} rules={game.settings.rules} close={closeHelp}/> : <><h2>{t('shell.paused')}</h2>
      <button autoFocus onClick={() => game.resume()}><Icon name="resume"/>{t('shell.resume')}</button>
      <button onClick={() => setRules(true)}><Icon name="rules"/>{t('shell.rules')}</button>
      <button onClick={() => downloadLog(game)}>{t('shell.exportCurrent')}</button>
      <button onClick={replay}>{t('shell.restart')}</button><button data-cancel onClick={menu}>{t('shell.menu')}</button></>}
    </dialog>}
    <div className="board-grid"><aside>
      <div className="kill" data-near={nearKillLine(view)} style={{'--fill':Math.min(1,(view.chain?.total ?? 0)/view.killLine)} as CSSProperties}>
        <span><Icon name="kill"/>{t('table.killLine')}</span><strong><Digits value={view.killLine}/></strong>
      </div>
      <div className="coin-pools"><span><Icon name="pool"/>{t('table.pool')} <Digits value={view.publicPool}/> {t('table.coinsUnit')}</span>
        <span><Icon name="pot"/>{t('table.pot')} <Digits value={view.evilPot}/> {t('table.coinsUnit')}</span></div>
      <div className="own-resources"><b><Icon name="you"/>{t('table.ownHand',{name:playerName(locale,view.seats[view.seat!].name),count:view.hand.length})}</b><span><Icon name="coin"/>{t('table.ownCoins',{coins:view.seats[view.seat!].coins})}</span></div>
      {view.seats[view.seat!].alive && <CoinControls state={state} spend={action => game.useCoin(action)} autoplay={!!game.settings.autoplay}/>}
      <BetLedger view={view}/>
      {view.normalTurns <= view.seats.length && <p className="opening-rule">{tableCopy.protection(view.seats.length,game.settings.rules?.firstRoundProtection ?? true)}</p>}
      <small className="opening-seat"><Icon name="crown"/>{t('shell.firstPlayer')}{playerName(locale,game.opening.name)}</small>
    </aside><section className="arena" aria-label={t('table.arena')} data-shaking={!!active && (entry.type === 'eliminated' || entry.type === 'killMoment')}>
      <div className="fx-stage" aria-hidden="true"/><div className="table-layout">
        <div className="piles"><figure className="draw-anchor" data-depth={view.drawCount > 40 ? 3 : view.drawCount > 14 ? 2 : view.drawCount > 0 ? 1 : 0}><div className="pile-face"><img className="face" src={cardUrl('back')} alt={t('table.back')} /><span className="card-symbol-layer" aria-hidden="true">✦</span></div><figcaption><Icon name="deck"/>{t('table.draw')} · {view.drawCount}</figcaption></figure>
          <figure className="discard-anchor"><div className="pile-face"><CardFace card={view.topCard} />
          {previousTop && <span className="previous-top" aria-hidden="true"><CardFace card={previousTop}/></span>}
          {active && entry.type === 'cardPlayed' && entry.carry && <span className="carried-top" aria-hidden="true"><CardFace card={entry.card}/></span>}
        </div><figcaption><Icon name="discard"/>{t('table.discard')} · {view.discardCount}</figcaption></figure></div>
        <div className="table-stage" ref={stageRef}>
        <div className="polygon-table" data-seats={view.seats.length} data-material={material}
          data-color={view.chain?.verdictColor ?? view.currentColor} data-guess={!!view.chain?.verdictColor || undefined}
          style={{
            left:geometry.box.left+'px', top:geometry.box.top+'px', width:geometry.box.width+'px', height:geometry.box.height+'px',
            '--table-clip':polygonClipPath(view.seats.length),
            '--table-center-w':geometry.centerWidth+'px', '--table-center-h':geometry.centerHeight+'px',
          } as CSSProperties}>
          <div className="table-surface-wrap" aria-hidden="true">
            <i className="table-surface-shadow"/>
            <i className="table-surface-glow"/>
            <div className="table-surface" data-material={material}>
              {(['R','Y','G','B'] as const).map(color => <i key={color} className="surface-tint" data-tint={color}/>)}
              <i className="surface-sheen"/>
              <i className="surface-bevel"/>

              <i key={view.chain?.verdictColor ?? view.currentColor ?? 'none'} className="color-wave"/>
            </div>
          </div>
          <Opponents view={view} target={state.killMoment?.seat ?? view.chain?.target} atmosphere={state.atmosphere} presenting={active ? entry : undefined} geometry={geometry} thinking={state.thinking?.seat ?? null}/>
          <span className="you-vertex" style={{left:(geometry.you.x-geometry.box.left)+'px', top:(geometry.you.y-geometry.box.top)+'px'}}><Icon name="you"/>{t('shell.you')}</span>
          <div className="table-center">
          <b className="table-mode" data-mode={tableMode}><Icon name={({normal:'resume',chain:'flash',duel:'duel',shuffle:'shuffle',swap:'swap',kill:'kill'} as const)[tableMode]}/>{t(`table.mode.${tableMode}`)}</b>
          <TurnArrow view={view} actor={request?.seat ?? state.killMoment?.seat ?? view.chain?.target ?? view.current}/>
          {duel && <section className="duel" aria-label={t('table.duel')} aria-live="polite">
            <strong>{t('table.duel')} · {t(duel.high ? 'table.high' : 'table.low')}</strong>
            {duel.players.map((seat, i) => <div key={seat}>{playerName(locale,view.seats[seat].name)} · {duelFace(duel.faces[i],i)}</div>)}
            {duel.result && <b>{duelResult}</b>}
          </section>}
          <ChainPanel view={view} killMoment={state.killMoment} entries={state.log}/>
        </div>
        </div>
        </div>
      <EventLog view={view} events={state.log}/></div>
    </section></div>
    <Decisions showAdvice={showAdvice} dealCount={active && entry.type === 'gameStarted' ? scenes.get(entry)?.deal?.seats.length : undefined} peek={request?.type === 'selectCards' && request.promptMessage?.key === 'prompt.deathEye' && entry?.type === 'drew' ? entry.privateTo?.cards.map(c => c.id) : undefined}
      swapNotice={state.swapNotice} key={request?.id ?? 'waiting'} view={view} killMoment={state.killMoment} request={request} paused={paused}
      atmosphere={state.atmosphere} answer={r => request && game.answer(request.id, r)} />
    {!request && !view.result && state.watching !== 'choice' && <button className="skip-to-decision" disabled={paused}
      onClick={() => { if (game.fastForwardToDecision() && entry) finish(entry); }}>{tableCopy.skip}</button>}
    {state.watching === 'choice' && <div className="overlay"><section role="dialog" aria-label={t('shell.out')}><h2>{t('shell.out')}</h2><Elimination view={view} seat={view.seat!} />
      {state.log.filter(e => e.event.type === 'eliminated' && e.event.seat === view.seat).slice(0,1).map(e =>
        <EliminationFacts key="own" view={view} entry={e}/>)}
      <button onClick={() => setRules(true)}>{t('shell.rules')}</button>
      <button onClick={() => game.spectate('fast')}>{t('table.fast')}</button><button className="primary" onClick={() => game.spectate('finish')}>{t('table.finish')}</button></section></div>}
  </main>;
}
