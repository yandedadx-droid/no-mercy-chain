import { captureHandOrigin } from './fx/handOrigin';
import { translate, useI18n, type Locale } from '../i18n';
import { decisionMessage } from '../i18n/decisionMessage';
import { localizedCardName, playerName } from '../i18n/tableCards';
import { useCardDetailPosition } from './useCardDetailPosition';
import { Digits } from './fx/Motion';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { type Card, type DecisionRequest, type DecisionResponse, type PlayerView } from '../app';
import { requestWinRates } from '../ai/winRateClient';
import { cardReference } from './cardReference';
import { cardReason } from './cardReason';
import type { KillMoment } from '../app/store';
import { Elimination } from './Elimination';
import { SeatBadges } from './Chain';
import { acceptWinRates, formatWinRate, outcomeText, Responses, type WinRateState } from './Responses';
import { CardFace } from './cards';
import { copyForLocale, decisionCopy, tableCopy } from './tableCopy';
import { HandCard } from './HandCard';
import { quietTable, type Atmosphere } from '../app/atmosphere';
import './operation.css';

type Reply = (reply: DecisionResponse) => void;
type ListRequest = Extract<DecisionRequest, {type: 'selectCards' | 'duelPick' | 'orderCards'}>;
type MoveRequest = Extract<DecisionRequest, {type: 'play' | 'respond'}>;
type MoveOption = MoveRequest['options'][number];

export interface OptionGroup { mainId: number; solo: boolean; carries: number[] }
export function groupPlayOptions(options: readonly Pick<MoveOption, 'cardId' | 'carryId'>[]): OptionGroup[] {
  const groups = new Map<number, OptionGroup>();
  for (const option of options) {
    if (option.cardId === null) continue;
    const group = groups.get(option.cardId) ?? {mainId:option.cardId, solo:false, carries:[]};
    if (option.carryId === null) group.solo = true;
    else if (!group.carries.includes(option.carryId)) group.carries.push(option.carryId);
    groups.set(option.cardId, group);
  }
  return [...groups.values()];
}

export function defaultSelection(request: DecisionRequest | null): number[] {
  if (request?.type !== 'selectCards') return [];
  const trimsOneColour = request.promptMessage?.key === 'prompt.discardExtras' || request.reason === '黑弃';
  return trimsOneColour ? request.candidates.map(card => card.id) : [];
}

function CardDetail({card, legal, reason}: {card: Card; legal: boolean; reason: string}) {
  const {t, locale} = useI18n();
  const rule = cardReference(card.kind,locale);
  const panel = useCardDetailPosition(card.id);
  return <section ref={panel} className="card-detail operation-detail" role="dialog"
    aria-label={t('detail.title', {card:localizedCardName(locale,card)})} data-card-detail data-card-id={card.id}>
    <div className="card-detail-face"><CardFace card={card}/></div>
    <div className="card-detail-body">
      <h3>{localizedCardName(locale,card)}</h3>
      <p>{t(`description.${card.kind}`)}</p>
      <dl className="card-detail-rules">
        <div><dt>{t('detail.active')}</dt><dd>{rule.active}</dd></div>
        <div><dt>{t('detail.chain')}</dt><dd>{rule.chain}</dd></div>
        <div><dt>{t('detail.lock')}</dt><dd>{rule.locked}</dd></div>
        <div><dt>{t('detail.kill')}</dt><dd>{rule.kill ?? t('detail.killNone')}</dd></div>
      </dl>
      <p className={legal ? 'card-detail-status is-legal' : 'card-detail-status'}><strong>{legal ? t('detail.legal') : t('detail.illegal')}</strong><span>{reason}</span></p>
      <small className="card-detail-hint">{t('detail.hint')}</small>
    </div>
  </section>;
}

function ColorPicker({request, answer, hand}: {
  request: Extract<DecisionRequest, {type: 'color'}>; answer: Reply; hand: readonly Card[];
}) {
  const {t, locale} = useI18n();
  const {decisionCopy: copy} = copyForLocale(locale);
  return <div role="dialog" className="color-picker" aria-label={decisionMessage(locale,request.promptMessage,undefined,request.prompt)}>
    <b className="panel-title">{t('decision.colorTitle')}</b>
    <div className="colors">{request.options.map((o, i) => {
      const [shape] = copy.colors[o.key as keyof typeof copy.colors] ?? [];
      const name = decisionMessage(locale,o.labelMessage,undefined,o.label);
      return <button key={o.key} data-color={o.key} data-color-key={o.key} className="color-tile"
        aria-label={name} onClick={() => answer({optionKey: o.key})}>
        <kbd>{i + 1}</kbd>
        <span className="color-shape" aria-hidden="true">{shape}</span>
        <b>{name}</b>

        <small className="color-count">{t('decision.colorCount', {count: hand.filter(card => card.color === o.key).length})}</small>
      </button>;
    })}</div>
  </div>;
}

function useCardSelection(request: ListRequest | null) {
  const [ids, setIds] = useState<number[]>(() => defaultSelection(request));
  const cards = request?.type === 'orderCards' ? request.cards : request?.candidates ?? [];
  const exactCount = request?.type === 'duelPick' ? 1 : cards.length;
  const min = request?.type === 'selectCards' ? request.min : exactCount;
  const max = request?.type === 'selectCards' ? request.max : min;
  function canToggle(id: number) {
    if (!cards.some(card => card.id === id)) return false;
    if (request?.type === 'duelPick') return true;
    return ids.includes(id) || ids.length < max;
  }
  function toggle(id: number) {
    if (!canToggle(id)) return;
    if (request?.type === 'duelPick') { setIds([id]); return; }
    if (ids.includes(id)) setIds(ids.filter(selected => selected !== id));
    else setIds([...ids, id]);
  }
  return {cards, ids, min, max, canToggle, toggle, reset: () => setIds([])};
}

function saveEffect(locale: Locale, key: string, handCount: number) {
  if (handCount === 1 && (key === 'deathEye' || key === 'lastStand')) return translate(locale, 'decision.lastCard');
  switch (key) {
    case 'deathEye': return translate(locale, 'decision.eyeSave');
    case 'lastStand': return translate(locale, 'decision.standSave');
    case 'mercy': return translate(locale, 'decision.mercySave');
  }
}

export function Decisions({view, request, paused, answer: submit, killMoment, coinControls, swapNotice, peek, dealCount, atmosphere = quietTable, showAdvice = true}: {
  peek?: number[]; dealCount?: number;
  coinControls?: ReactNode; swapNotice?: string | null;
  view: PlayerView; killMoment?: KillMoment | null; request: DecisionRequest | null; paused: boolean; answer: Reply;
  atmosphere?: Atmosphere; showAdvice?: boolean;
}) {
  const controls = useRef<HTMLFieldSetElement>(null);
  const answer = useCallback((reply:DecisionResponse) => {
    captureHandOrigin(controls.current,request,reply);
    submit(reply);
  }, [request, submit]);
  const {t, locale} = useI18n();
  const [peekSkipped, skipPeek] = useState(false);
  const [selectedBlack, setSelectedBlack] = useState<number | null>(null);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [shakeId, setShakeId] = useState<number | null>(null);
  const shakeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoverTarget = useRef<number | null>(null);

  const touchPeeked = useRef(false);
  useEffect(() => () => { clearTimeout(shakeTimer.current); clearTimeout(hoverTimer.current); }, []);
  const play = request?.type === 'play' ? request : null;
  const respond = request?.type === 'respond' ? request : null;
  const reaction = request?.type === 'react' ? request : null;
  const save = request?.type === 'save' ? request : null;
  const list = request && !('options' in request) ? request : null;
  const selection = useCardSelection(list);
  const outside = selection.cards.filter(card => !view.hand.some(held => held.id === card.id));
  const replyRequest = respond ?? reaction;
  const move = play ?? respond;
  const staged = selectedBlack !== null && view.hand.some(card => card.id === selectedBlack && card.color === null) ? selectedBlack : null;
  const detailCard = view.hand.find(card => card.id === hoverId) ?? outside.find(card => card.id === hoverId);
  const own = view.seats[view.seat!];
  const incoming = !killMoment && view.chain?.target === view.seat ? view.chain : null;
  const receipt = incoming && view.takePreview;
  const ownMoment = killMoment?.seat === view.seat && own.alive ? killMoment : null;
  const [idle, setIdle] = useState(false);
  const waitingForInput = !!request && !paused;
  useEffect(() => {
    if (!waitingForInput) return;
    const sleep = () => setIdle(true);
    let timer = window.setTimeout(sleep, 6500);
    function wake() {
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(sleep, 6500);
    }
    const inputs = ['pointerdown','keydown','wheel','input'] as const;
    inputs.forEach(name => window.addEventListener(name,wake,{capture:true,passive:true}));
    return () => {
      clearTimeout(timer);
      inputs.forEach(name => window.removeEventListener(name,wake,true));
    };
  }, [waitingForInput]);

  const rateRequest = move;
  const rateRequestId = rateRequest?.id;
  const [winRates, setWinRates] = useState<WinRateState | null>(() => rateRequest
    ? {requestId:rateRequest.id, status:'loading', rates:new Map()} : null);
  useEffect(() => {
    if (!showAdvice || !rateRequest) return;
    const requestId = rateRequest.id;
    let live = true;
    requestWinRates(view, rateRequest).then(rates => {
      if (!live) return;
      setWinRates(previous => {
        const accepted = acceptWinRates(previous?.requestId, requestId, rates);
        return accepted ? {requestId, status:'ready', rates:accepted} : previous;
      });
    }).catch(() => {
      if (live) setWinRates(previous => previous?.requestId === requestId
        ? {requestId, status:'ready', rates:new Map()} : previous);
    });
    return () => { live = false; };
  }, [rateRequest, showAdvice, view]);
  const ratesForPanel = showAdvice && winRates?.requestId === rateRequestId ? winRates : null;

  const {danger, handReaction} = atmosphere;
  const dozing = idle && waitingForInput && handReaction !== 'hit';
  const title = dealCount ? t('decision.dealing') : ownMoment ? t('decision.moment',{count:ownMoment.count,line:ownMoment.line})
    : incoming ? t('decision.hit') : request ? decisionMessage(locale,request.promptMessage,view,request.prompt) : paused ? t('shell.paused')
    : view.current === view.seat ? t('decision.yourTurn') : t('decision.turn',{name:playerName(locale,view.seats[view.current].name)});

  const actorLabel = tableCopy.actor(view,request);
  const squash = (text: unknown) => String(text ?? '').replace(/\s+/g, '');
  const repeatsActor = typeof title === 'string' && squash(title) !== '' && squash(actorLabel).includes(squash(title));
  const cardRequest = !!(play || respond || reaction || list || save);
  const legalIds = new Set<number>();
  const carryIds = new Set<number>();
  if (move) {
    for (const option of move.options) {
      if (option.cardId === null) continue;
      if (staged === null) legalIds.add(option.cardId);
      else if (option.cardId === staged) {
        legalIds.add(staged);
        if (option.carryId !== null) { legalIds.add(option.carryId); carryIds.add(option.carryId); }
      }
    }
  }
  function cardIsLegal(card: Card) {
    if (list) return selection.canToggle(card.id);
    if (move) return legalIds.has(card.id);
    if (reaction) return reaction.options.some(option => option.key === 'card:' + card.id);

    return !!save?.options.some(option => option.key === card.kind)
      && view.hand.find(held => held.kind === card.kind)?.id === card.id;
  }
  function scheduleDetail(id: number, delay = 250, onOpen?: () => void) {
    clearTimeout(hoverTimer.current);
    hoverTarget.current = id;
    hoverTimer.current = setTimeout(() => {
      if (hoverTarget.current !== id) return;
      setHoverId(id);
      onOpen?.();
    }, delay);
  }
  function cancelDetail() {
    clearTimeout(hoverTimer.current);
    hoverTarget.current = null;
    setHoverId(null);
  }
  function shake(card: Card) {
    clearTimeout(shakeTimer.current);
    setShakeId(card.id);
    shakeTimer.current = setTimeout(() => setShakeId(null), 380);
  }
  function activate(card: Card) {
    cancelDetail();
    if (list) {
      if (!selection.canToggle(card.id)) { shake(card); return; }
      selection.toggle(card.id);
      return;
    }
    if (move) {
      if (card.color === null) {
        if (!move.options.some(option => option.cardId === card.id)) { shake(card); return; }
        const solo = move.options.find(option => option.cardId === card.id && option.carryId === null);
        const carries = move.options.some(option => option.cardId === card.id && option.carryId !== null);

        if (solo && !carries) { answer({optionKey:solo.key}); return; }
        if (staged === card.id) {
          if (solo) { answer({optionKey:solo.key}); return; }
          setSelectedBlack(null);
          return;
        }
        setSelectedBlack(card.id);
        return;
      }
      if (staged !== null) {
        const option = move.options.find(o => o.cardId === staged && o.carryId === card.id);
        if (option) { answer({optionKey:option.key}); return; }
        shake(card);
        return;
      }
      const solo = move.options.find(option => option.cardId === card.id && option.carryId === null);
      if (solo) { answer({optionKey:solo.key}); return; }

      shake(card);
      return;
    }
    if (!cardIsLegal(card)) { shake(card); return; }
    const option = save?.options.find(o => o.key === card.kind) ?? reaction?.options.find(o => o.key === 'card:' + card.id);
    if (option) answer({optionKey:option.key});
  }
  function keyCard(card: Card, event: React.KeyboardEvent, target: HTMLButtonElement) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const row = target.closest('.hand,.reserved-cards');
    const buttons = Array.from(row?.querySelectorAll<HTMLButtonElement>('button[data-card-id]') ?? []);
    const index = buttons.indexOf(target);
    buttons[(index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  }
  function cardAt(target: EventTarget | null) {
    const id = (target as Element | null)?.closest<HTMLElement>('.hand-card,.reserved-cards button')?.dataset.cardId;
    return id === undefined ? undefined : view.hand.find(card => String(card.id) === id) ?? selection.cards.find(card => String(card.id) === id);
  }
  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setSelectedBlack(null);
      cancelDetail();
    }
    function onBlank(event: PointerEvent) {
      const target = event.target as Element | null;
      if (target?.closest('.hand-card,.reserved-cards button,.decision button,[data-card-detail]')) return;
      setSelectedBlack(null);
      cancelDetail();
    }
    document.addEventListener('keydown', onEscape);
    document.addEventListener('pointerdown', onBlank);
    return () => {
      document.removeEventListener('keydown', onEscape);
      document.removeEventListener('pointerdown', onBlank);
    };
  }, []);
  useEffect(() => {
    const colourOptions = !paused && request?.type === 'color' ? request.options : null;
    if (!colourOptions) return;
    function onColourKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as Element | null)?.closest('input,textarea,select,[contenteditable]')) return;
      const index = Number(event.key) - 1;
      const option = Number.isInteger(index) ? colourOptions![index] : undefined;
      if (!option) return;
      event.preventDefault();
      answer({optionKey:option.key});
    }
    document.addEventListener('keydown', onColourKey);
    return () => document.removeEventListener('keydown', onColourKey);
  }, [answer, paused, request]);
  function optionPreview(option: MoveOption) {
    const text = decisionMessage(locale,option.previewMessage,view,option.preview);
    const effect = 'numberEffect' in option && option.numberEffect ? decisionCopy.number[option.numberEffect] : '';
    const win = option.outcome?.immediateWin ? decisionCopy.immediateWin : '';
    return [text, effect, win].filter(Boolean).join(' · ');
  }
  function rateText(optionKey: string) {
    if (!ratesForPanel) return null;
    return ratesForPanel.status === 'loading' ? t('decision.estimating') : formatWinRate(ratesForPanel.rates.get(optionKey));
  }
  return <fieldset ref={controls} disabled={paused} className="controls operation-controls"
    data-hand-react={dozing ? undefined : handReaction ?? undefined}
    data-hand-idle={dozing || undefined} data-hand-danger={danger.toFixed(2)}
    style={{'--hand-danger': danger, '--hand-shake': (2 + danger * 5) + 'px'} as CSSProperties}>
    <div className="hand-zone">
      <div className="hand-title" data-fx-seat={view.seat} data-out={!own.alive} data-target={own.alive && (!!incoming || !!ownMoment)} data-current={view.current === view.seat}><h2>{own.alive ? t('hand.title') : t('hand.watching')}</h2><span>{t('table.seat',{number:view.seat! + 1})} · <Digits value={view.hand.length}/> {t('table.cardsUnit')} · {t('table.coins')} <Digits value={own.coins}/>{own.bet !== null && ' · ' + t('hand.bet')}{own.handCount === 1 && ' · UNO'}</span>
        {own.alive && coinControls}
        {swapNotice && <strong className="swap-notice" role="status">{t('hand.swapped',{seat:view.seat! + 1, count:view.hand.length})}</strong>}
        <Elimination view={view} seat={view.seat!} />
        <SeatBadges chain={own.alive ? view.chain : null} target={killMoment?.seat} seat={view.seat!} />
      </div>
      <div className="hand" data-testid="hand"
        onClick={e => {
          if (touchPeeked.current) { touchPeeked.current = false; return; }
          const card = cardAt(e.target);
          if (card) activate(card);
        }}
        onKeyDown={e => {
          const card = cardAt(e.target);
          if (card) keyCard(card, e, e.target as HTMLButtonElement);
        }}
        onPointerOver={e => {
          if (e.pointerType === 'touch') return;
          const id = (e.target as Element).closest<HTMLElement>('.hand-card')?.dataset.cardId;
          if (id === undefined) return;
          if (hoverTarget.current !== Number(id)) scheduleDetail(Number(id));
        }}
        onPointerMove={e => {
          if (e.pointerType === 'touch') return;
          const id = (e.target as Element).closest<HTMLElement>('.hand-card')?.dataset.cardId;
          if (id === undefined) return;
          if (hoverTarget.current !== Number(id)) scheduleDetail(Number(id));
        }}
        onPointerOut={e => {
          const from = (e.target as Element).closest<HTMLElement>('.hand-card');
          if (!from) return;
          const to = (e.relatedTarget as Element | null)?.closest?.('.hand-card');
          if (to !== from) cancelDetail();
        }}
        onFocus={e => {
          const id = (e.target as Element).closest<HTMLElement>('.hand-card')?.dataset.cardId;
          if (id !== undefined) scheduleDetail(Number(id));
        }}
        onBlur={e => {
          if ((e.target as Element).closest('.hand-card')) cancelDetail();
        }}
        onPointerDown={e => {
          if (e.pointerType !== 'touch') return;
          touchPeeked.current = false;
          const id = (e.target as Element).closest<HTMLElement>('.hand-card')?.dataset.cardId;
          if (id !== undefined) scheduleDetail(Number(id), 250, () => { touchPeeked.current = true; });
        }}
        onPointerUp={e => { if (e.pointerType === 'touch') cancelDetail(); }}
        onPointerCancel={e => { if (e.pointerType === 'touch') cancelDetail(); }}
        data-hand-react={dozing ? undefined : handReaction ?? undefined}
        data-hand-idle={dozing || undefined} data-awaiting={!!request} data-power-count={atmosphere.powerCardIds.length}
        style={{'--seat-index': view.seat ?? 0,'--hand-size':view.hand.length} as CSSProperties}>
        {dealCount && <div className="deal-progress"><span>{t('hand.dealt')}</span> <output aria-live="off">0 / {dealCount}</output></div>}
        {!own.alive && <div className="spectator-stats" aria-label={t('hand.stats')}>
          <strong>{t('hand.spectating')}</strong>
          <span>{t('hand.turn',{turn:view.normalTurns})}</span><span>{t('hand.remaining',{alive:view.seats.filter(s => s.alive).length,total:view.seats.length})}</span>
          <span>{t('hand.kill',{line:view.killLine})}</span>
        </div>}
        {view.hand.map((c,i) => {
          const ordinal = selection.ids.indexOf(c.id) + 1;
          const legal = cardIsLegal(c);
          const power = atmosphere.powerCardIds.includes(c.id);
          const selected = staged === c.id;
          return <HandCard key={c.id} card={c} index={i} ordinal={ordinal} legal={legal} power={power}
            response={legal && (!!replyRequest || selected)} dim={cardRequest && !legal}
            inspected={hoverId === c.id} selected={selected} carry={carryIds.has(c.id)}
            shake={shakeId === c.id} pressed={ordinal > 0 || selected}
            reason={cardRequest && !legal ? cardReason(c, false, view, request, staged, locale) : ''}
            peek={!!(!peekSkipped && peek?.includes(c.id))}/>;
        })}</div>
    </div>
    <div className="decision-zone">
      <div className="decision" data-request={request?.type} data-request-id={request?.id} data-carry-main={staged !== null ? String(staged) : undefined} data-reaction={request?.type === 'react' ? request.context : undefined} data-danger={!!ownMoment || (!!receipt && receipt.verdict === 'certain')}>
        <div className="decision-context"><b className="acting-label">{actorLabel}</b>{!repeatsActor && <h3>{title}</h3>}
          {incoming?.locked && <small>{t('decision.lockHint')}</small>}
          {staged !== null && <small className="black-hint" data-black-hint>{t('decision.blackSelected')}</small>}
        </div>
        {receipt && <p className="receipt" data-verdict={receipt.verdict}>{decisionCopy.receipt(receipt)}</p>}
        {incoming && request && request.type !== 'respond' && <span>{decisionMessage(locale,request.promptMessage,view,request.prompt)}</span>}
        <div className="decision-actions">
          {play && play.options.length >= 2 && <div className="option-list" role="group" aria-label={t('decision.optionsTitle')} data-option-list>
            {play.options.map(option => {
              const card = option.cardId === null ? undefined : view.hand.find(c => c.id === option.cardId);
              const carry = option.carryId === null ? undefined : view.hand.find(c => c.id === option.carryId);
              const rate = rateText(option.key);
              return <button key={option.key} type="button" className="option-row" data-option-row data-option-key={option.key}
                data-card-id={card?.id ?? undefined} data-carry-id={carry?.id ?? undefined}
                data-selected={staged !== null && option.cardId === staged && option.carryId === null || undefined}
                onClick={() => answer({optionKey:option.key})}>
                <span className="option-faces">{card && <CardFace card={card}/>}{carry && <CardFace card={carry}/>}</span>
                <span className="option-copy"><b>{decisionMessage(locale,option.labelMessage,view,option.label)}</b><small>{optionPreview(option)}</small></span>
                {rate !== null && <b className="win-rate" data-win-rate={ratesForPanel?.status === 'loading' ? 'loading' : rate}>{rate}</b>}
              </button>;
            })}</div>}
          {play && <small className="play-preview">{t('decision.playHint')}</small>}
          {request?.type === 'color' && <ColorPicker request={request} answer={answer} hand={view.hand} />}
          {request?.type === 'confirm' && request.digit !== undefined && <small>{{
            0: t('decision.zero'),
            7: t('decision.seven'),
            10: t('decision.ten'),
          }[request.digit]}</small>}
          {replyRequest && <Responses request={replyRequest} view={view} mainId={staged} carryId={null}
            selectedMain={staged} winRates={respond ? ratesForPanel : null} answer={key => answer({optionKey: key})}/>}
          {peek?.length && !peekSkipped ? <button onClick={() => skipPeek(true)}>{t('decision.skipReveal')}</button> : null}
          {list && <div className="list-panel">
            <p className="list-rule">{decisionMessage(locale,list.promptMessage,view,list.prompt)}</p>
            {list.type === 'orderCards' && <small>{t('decision.top')}</small>}
            <span aria-live="polite">{t('decision.selected',{number:selection.ids.length,count:selection.min === selection.max ? selection.min : selection.min + '–' + selection.max})}</span>
            {list.type === 'orderCards' && selection.ids.length > 0 && <ol className="order-sequence" aria-label={t('decision.orderSequence')}>
              {selection.ids.map(id => <li key={id}>{localizedCardName(locale, selection.cards.find(c => c.id === id)!)}</li>)}
            </ol>}
            <div className="list-actions">
              <button data-cancel disabled={!selection.ids.length} onClick={selection.reset}>{t('decision.reset')}</button>
              <button className="primary" disabled={selection.ids.length < selection.min || selection.ids.length > selection.max}
                onClick={() => answer({cardIds: selection.ids})}>{list.type === 'orderCards' ? t('decision.order') : list.type === 'duelPick' ? t('decision.commit') : t('decision.select')}</button>
            </div>
            {outside.length > 0 && <div className="reserved-cards" role="group" aria-label={t('decision.reserved')}>
              {outside.map(card => <button key={card.id} data-card-id={card.id} aria-label={localizedCardName(locale,card)} aria-pressed={selection.ids.includes(card.id)}
                data-legal={selection.canToggle(card.id)} data-shake={shakeId === card.id || undefined}
                onPointerEnter={() => scheduleDetail(card.id)} onPointerLeave={cancelDetail}
                onClick={() => { if (!selection.canToggle(card.id)) shake(card); else selection.toggle(card.id); }}>
                <CardFace card={card}/>{selection.ids.includes(card.id) && <b className="pick-index">{selection.ids.indexOf(card.id) + 1}</b>}
              </button>)}
            </div>}
          </div>}
          {request && (request.type === 'save' || request.type === 'confirm' || request.type === 'target') &&
            <div className="choices" role="group" aria-label={decisionMessage(locale,request.promptMessage,view,request.prompt)}>
              {request.options.map(o => {
                const effect = request.type === 'save' && saveEffect(locale,o.key, own.handCount);
                return <button data-confirm key={o.key} onClick={() => answer({optionKey: o.key})}>{decisionMessage(locale,o.labelMessage,view,o.label)}
                  {effect && <small className="save-effect">{effect}</small>}</button>;
              })}</div>}
        </div>
      </div>
    </div>
    {detailCard && <CardDetail card={detailCard} legal={cardIsLegal(detailCard)}
      reason={[cardReason(detailCard, cardIsLegal(detailCard), view, request, staged, locale),
        move && staged !== null && detailCard.id !== staged
          ? outcomeText(move.options.find(o => o.cardId === staged && o.carryId === detailCard.id)?.outcome, view, locale) : ''].filter(Boolean).join(' · ')} />}
  </fieldset>;
}
