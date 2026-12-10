import { DRAW_VALUES } from '../engine/config';
import type { DecisionRequest, PlayOption, RespondOption } from '../engine/decisions';
import { moveFeatures } from './moveFeatures';
import type { Card } from '../engine/types';
import type { PlayerView } from '../engine/view';

export type TacticId = 'throatLock' | 'borrowedBlade' | 'midnightDuel' | 'daySwap' | 'betThenKill';
export type CoinChoice = 'mercy' | 'malice';

export const TACTIC_NAMES: Readonly<Record<TacticId, string>> = {
  throatLock: '锁喉',
  borrowedBlade: '借刀杀人',
  midnightDuel: '午夜决斗',
  daySwap: '偷天换日',
  betThenKill: '先押后杀',
};

export const TACTIC_REASONS: Readonly<Record<TacticId, string>> = {
  throatLock: '黑十带禁，锁住下家的加牌回应',
  borrowedBlade: '故意接下致命连锁，等发起人接回背水',
  midnightDuel: '黑十带零点，确认后发起午夜决斗',
  daySwap: '黑牌带七，指定只剩一张牌的对手换位',
  betThenKill: '先押邪恶，再把致命连锁打出去',
};

export interface TacticDecision {
  readonly tactic: TacticId;
  readonly optionKey?: string;
  readonly coin?: CoinChoice;
  readonly cardIds?: readonly number[];
}

type MoveRequest = Extract<DecisionRequest, { type: 'play' | 'respond' }>;
type MoveOption = PlayOption | RespondOption;

function cardFor(hand: readonly Card[], id: number | null): Card | undefined {
  return id === null ? undefined : hand.find(card => card.id === id);
}

function optionCards(option: MoveOption, hand: readonly Card[]): { main?: Card; carry?: Card; face?: Card } {
  const main = cardFor(hand, option.cardId);
  const carry = cardFor(hand, option.carryId);
  return { main, carry, face: carry ?? main };
}

function attackValue(option: MoveOption, hand: readonly Card[]): number {
  const { main, carry } = optionCards(option, hand);
  return (DRAW_VALUES[main?.kind ?? 'num'] ?? 0) + (DRAW_VALUES[carry?.kind ?? 'num'] ?? 0);
}

export function clearsHand(request: MoveRequest, option: MoveOption, view: PlayerView): boolean {
  return moveFeatures(request, option, view)[1] === 1;
}

function hasOneHandTarget(view: PlayerView, seat: number): boolean {
  return view.seats.some((player, index) => index !== seat && player.alive && player.handCount === 1);
}

function initiatorHasNoCoin(view: PlayerView): boolean {
  const initiator = view.chain?.initiator;
  return initiator !== undefined && view.seats[initiator]?.coins === 0;
}

function afterFirstRound(view: PlayerView): boolean {
  return view.normalTurns > view.seats.length;
}

export function tacticPriority(request: MoveRequest, option: MoveOption, view: PlayerView): number {
  if (clearsHand(request, option, view)) return 1_000_000;
  const { main, carry } = optionCards(option, view.hand);
  if (request.type === 'respond') {
    const available = view.drawCount + Math.max(0, view.discardCount - 1);
    const incoming = Math.min(available, request.chain.total + Number(request.chain.verdictColor !== null));
    return !main && incoming >= view.killLine && view.hand.some(card => card.kind === 'lastStand') &&
      request.chain.initiator !== request.seat && initiatorHasNoCoin(view) ? 880_000 : 0;
  }
  if (!main) return 0;
  if (main.kind === 'wild10' && carry?.kind === 'ban') return 900_000;
  if (main.kind === 'wild10' && carry?.kind === 'num' && carry.value === 0 &&
      afterFirstRound(view) && view.hand.some(card => (card.kind === 'num' && (card.value ?? 0) >= 7) || card.kind === 'counter')) {
    return 850_000;
  }
  if (carry?.kind === 'num' && carry.value === 7 && hasOneHandTarget(view, request.seat)) return 840_000;
  if (request.coinActions.includes('malice') && attackValue(option, view.hand) >= view.killLine) {
    return 830_000 + attackValue(option, view.hand);
  }
  return 0;
}

export function tacticForOption(request: MoveRequest, option: MoveOption, view: PlayerView): TacticId | undefined {
  const priority = tacticPriority(request, option, view);
  if (priority === 0) return undefined;
  const { main, carry } = optionCards(option, view.hand);
  if (clearsHand(request, option, view)) return undefined;
  if (main?.kind === 'wild10' && carry?.kind === 'ban') return 'throatLock';
  if (request.type === 'respond' && option.cardId === null) return 'borrowedBlade';
  if (main?.kind === 'wild10' && carry?.kind === 'num' && carry.value === 0) return 'midnightDuel';
  if (carry?.kind === 'num' && carry.value === 7) return 'daySwap';
  return request.coinActions.includes('malice') ? 'betThenKill' : undefined;
}

function bestMove(request: MoveRequest, view: PlayerView): { option: MoveOption; priority: number } | undefined {
  let best: { option: MoveOption; priority: number } | undefined;
  for (const option of request.options) {
    const priority = tacticPriority(request, option, view);
    if (priority > (best?.priority ?? 0)) best = { option, priority };
  }
  return best;
}

export function chooseTactic(request: DecisionRequest, view: PlayerView): TacticDecision | undefined {
  if (request.type === 'play' || request.type === 'respond') {
    const best = bestMove(request, view);
    if (!best) return undefined;
    const tactic = tacticForOption(request, best.option, view);
    if (!tactic) return undefined;
    const coin = request.type === 'play' && request.coinActions.includes('malice') &&
      attackValue(best.option, view.hand) >= view.killLine ? 'malice' : undefined;
    return { tactic, optionKey: best.option.key, coin };
  }
  if (request.type === 'save' && request.options.some(option => option.key === 'lastStand') && initiatorHasNoCoin(view)) {
    return { tactic: 'borrowedBlade', optionKey: 'lastStand' };
  }
  if (request.type === 'confirm' && request.digit === 0 && request.options.some(option => option.key === 'yes') &&
      afterFirstRound(view) && view.topCard.kind === 'num' && view.topCard.value === 0 &&
      view.hand.some(card => (card.kind === 'num' && (card.value ?? 0) >= 7) || card.kind === 'counter')) {
    return { tactic: 'midnightDuel', optionKey: 'yes' };
  }
  if (request.type === 'confirm' && request.digit === 7 && request.options.some(option => option.key === 'yes') &&
      hasOneHandTarget(view, request.seat)) return { tactic: 'daySwap', optionKey: 'yes' };
  if (request.type === 'target' && request.digit === 7) {
    const target = request.options.find(option => view.seats[option.seat].alive && view.seats[option.seat].handCount === 1);
    if (target) return { tactic: 'daySwap', optionKey: target.key };
  }
  if (request.type === 'duelPick' && request.candidates.length) {
    const candidate = request.candidates.reduce((best, card) => (card.value ?? 0) > (best.value ?? 0) ? card : best);
    return { tactic: 'midnightDuel', cardIds: [candidate.id] };
  }
  return undefined;
}

export function tacticReason(id: TacticId | undefined): string | undefined {
  return id === undefined ? undefined : TACTIC_REASONS[id];
}
