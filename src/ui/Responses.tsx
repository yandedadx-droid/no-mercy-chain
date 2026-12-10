import { translate, useI18n, type Locale } from '../i18n';
import { decisionMessage } from '../i18n/decisionMessage';
import { playerName } from '../i18n/tableCards';
import type { OptionOutcome, Card, DecisionRequest, PlayerView } from '../app';
import { copyForLocale } from './tableCopy';
import { CardFace } from './cards';

type Respond = Extract<DecisionRequest, {type: 'respond' | 'react'}>;
type Reaction = Extract<DecisionRequest, {type: 'react'}>;

export interface WinRateState {
  requestId: number;
  status: 'loading' | 'ready';
  rates: ReadonlyMap<string, number>;
}

export function formatWinRate(rate: number | undefined) {
  if (rate === undefined || !Number.isFinite(rate)) return '—';
  return '≈ ' + Math.round(Math.max(0, Math.min(1, rate)) * 100) + '%';
}

export function acceptWinRates(currentRequestId: number | undefined, replyRequestId: number, rates: ReadonlyMap<string, number>) {
  return currentRequestId === replyRequestId ? rates : null;
}

function RateBadge({state, optionKey}: {state: WinRateState; optionKey: string}) {
  const {t} = useI18n();
  const text = state.status === 'loading' ? t('decision.estimating') : formatWinRate(state.rates.get(optionKey));

  const rate = state.status === 'loading' ? undefined : state.rates.get(optionKey);
  const rates = state.status === 'loading' ? [] : [...state.rates.values()].filter(Number.isFinite);
  const best = rate !== undefined && rates.length > 1 && rate >= Math.max(...rates) - .005;
  return <b className="win-rate" data-win-rate={state.status === 'loading' ? 'loading' : text} data-best={best || undefined}>{text}</b>;
}

function reactionEffect(locale: Locale, request: Reaction, card?: Card) {
  switch (request.context) {
    case 'duelChallenge':
      if (!card) return translate(locale, 'response.accept');
      return card.kind === 'dodge' ? translate(locale, 'response.refuse') : translate(locale, 'response.cancelDuel');
    case 'duelMode':
      if (!card) return translate(locale, 'response.keepMode');
      return request.high ? translate(locale, 'response.low') : translate(locale, 'response.high');
    case 'swap':
      if (!card) return translate(locale, 'response.keepSwap');
      return card.kind === 'dodge' ? translate(locale, 'response.cancelSwap') : translate(locale, 'response.bounceSwap');
    case 'shuffle':
      if (!card) return translate(locale, 'response.keepVote');
      if (card.kind === 'dodge') return translate(locale, 'response.optOut');
      return request.veto ? translate(locale, 'response.unveto') : translate(locale, 'response.veto');
  }
}

export function outcomeText(outcome: Readonly<OptionOutcome> | undefined, view: PlayerView, locale: Locale) {
  const {decisionCopy} = copyForLocale(locale);
  if (outcome?.immediateWin) return decisionCopy.immediateWin;
  const route = outcome?.transfer;
  if (!route) return '';
  return [...route.conditions.map(c => decisionCopy.conditions[c]),
    decisionCopy.transfer(playerName(locale, view.seats[route.target].name),route.total.min,route.total.max,route.locked)].join(' · ');
}

export function responseText(locale: Locale, request: Respond, view: PlayerView, key: string): {label: string; preview?: string} {
  const options: readonly Respond['options'][number][] = request.options;
  const option = options.find(o => o.key === key);
  if (!option) throw Error('unknown response option ' + key);
  const label = decisionMessage(locale, option.labelMessage, view, option.label);
  if ('cardId' in option) {
    const {decisionCopy} = copyForLocale(locale);
    if (option.outcome?.immediateWin) return {label, preview: decisionCopy.immediateWin};
    if (request.type === 'respond' && view.takePreview && key === 'take') return {label, preview: decisionCopy.takeEffect};
    return {label, preview: decisionMessage(locale, option.previewMessage, view, option.preview)};
  }
  if (request.type === 'react') return {label, preview: reactionEffect(locale, request, view.hand.find(c => 'card:' + c.id === key))};
  return {label};
}

export function Responses({request, view, answer, mainId, carryId, selectedMain, winRates}: {
  request: Respond; view: PlayerView; answer: (key: string) => void; mainId?:number | null; carryId?:number | null;
  selectedMain?:number | null; winRates?: WinRateState | null;
}) {
  const {locale} = useI18n();
  const cards = new Map(view.hand.map(card => [card.id, card]));
  const receipt = request.type === 'respond' ? view.takePreview : null;

  const choices = new Map<string, Respond['options'][number]>();
  for (const option of request.options) {
    const label = 'preview' in option ? option.label + '/' + option.preview : option.label;
    const matches = mainId != null && ('cardId' in option
      ? option.cardId === mainId && (carryId == null || option.carryId === carryId)
      : option.key === 'card:' + mainId);
    if (!choices.has(label) || matches) choices.set(label, option);
  }
  return <div className="choices responses" role="group" aria-label={decisionMessage(locale,request.promptMessage,view,request.prompt)}>
    {[...choices.values()].map(option => {
      let card: Card | undefined;
      let carry: Card | undefined;
      if ('cardId' in option) {
        card = option.cardId === null ? undefined : cards.get(option.cardId);
        carry = option.carryId === null ? undefined : cards.get(option.carryId);
      } else if (request.type === 'react') {
        card = view.hand.find(c => 'card:' + c.id === option.key);
      }
      const {label, preview} = responseText(locale, request, view, option.key);
      const isTake = request.type === 'respond' && option.key === 'take';
      const selected = selectedMain != null && 'cardId' in option && option.cardId === selectedMain && option.carryId === null;
      return <button key={option.key} data-confirm data-option-key={option.key}
        data-option-row={!isTake || undefined} data-take={isTake || undefined} data-selected={selected || undefined}
        data-card-id={card?.id ?? undefined} data-carry-id={carry?.id ?? undefined} onClick={() => answer(option.key)}>
        {card && <span className="option-faces">
          <CardFace card={card}/>{carry && <CardFace card={carry}/>}
        </span>}
        <span><b>{label}</b><small>{preview}</small>
          {'outcome' in option && option.outcome?.transfer && <small>{outcomeText(option.outcome,view,locale)}</small>}
          {receipt && isTake && <small data-verdict={receipt.verdict}>{copyForLocale(locale).decisionCopy.receipt(receipt)}</small>}
        </span>
        {winRates && <RateBadge state={winRates} optionKey={option.key}/>}
      </button>;
    })}
  </div>;
}
