import { cardDescription, cardImageKey, cardName, matchesCard } from './cards';
import { declareColor, discardExtras, placeCards, startChain } from './chain';
import { betBonus } from './coins';
import { cardLabel, message } from './messages';
import { DRAW_VALUES } from './config';
import type { NumberEffect, PlayOption, TransferCondition } from './decisions';
import { receiveCards } from './draw';
import { deathEye, lastStand, type makeOrderCards } from './legends';
import { carriedDigit, emptyOutcome, lastStandLimit, numberProtected } from './outcomes';
import { nextAlive } from './state';
import { resolveCarriedNumber } from './numbers';
import type { GameRuntime } from './runtime';
import type { Card, CardKind, Color, EngineMessage, GameState, Seat } from './types';

function drawTotal(card: Card, carry: Card | null): number {
  return (DRAW_VALUES[card.kind] ?? 0) + (carry ? DRAW_VALUES[carry.kind] ?? 0 : 0);
}

function makeOption(card: Card, carry: Card | null, consequences?: ReturnType<typeof playConsequences>): PlayOption {
  const label = carry ? `${cardName(card)} 带 ${cardName(carry)}` : cardName(card);
  const text: string[] = [];
  const parts: EngineMessage[] = [];
  function add(fallback: string, key: string, params?: EngineMessage['params'], genericOnly = false) {
    text.push(fallback);
    if (!genericOnly || !consequences) parts.push(message(key, params));
  }
  if (card.color === null) {
    if (carry) add(`按${cardName(carry)}接牌`, 'preview.carryFace', { card: cardImageKey(carry) });
    else add('指定颜色', 'preview.chooseColor');
  }
  if (card.kind === 'verdict') add('下家翻到指定颜色并收下翻出的牌', 'preview.verdict');
  if (card.kind === 'deathEye' || card.kind === 'lastStand') {
    add(cardDescription(card), 'preview.' + card.kind, undefined, card.kind === 'lastStand');
  }
  if (card.kind === 'wildDiscard') add('可选弃任意张同色牌', 'preview.discardExtras');
  const top = carry ?? card;
  if (top.color !== null && !DRAW_VALUES[top.kind]) {
    if (carry?.kind === 'discardAll') add('带出的彩色弃牌只定颜色和符号', 'preview.carryOnly');
    else add(cardDescription(top), 'preview.' + top.kind);
  }
  const total = drawTotal(card, carry);
  if (total > 0) {
    if (carry?.kind === 'num' && carry.value === 0) {
      add(`不发动决斗时下家接下 ${total} 张，发动时计入决斗惩罚`, 'preview.duelOrChain', { amount: total }, true);
    } else add(`下家接下 ${total} 张`, 'preview.chainAmount', { amount: total }, true);
  }
  if (consequences) {
    const { numberEffect, outcome } = consequences;
    if (numberEffect !== 'none') {
      const digit = carriedDigit(carry);
      parts.push(message(numberEffect === 'protected' ? 'preview.numberProtected' : 'preview.numberAvailable', { digit }));
      if (digit === 0 && total > 0 && numberEffect === 'available') {
        parts.push(message('preview.duelFixed', { amount: total }));
      }
    }
    if (outcome.lastStand) parts.push(message('preview.lastStandRange', { ...outcome.lastStand }));
    if (outcome.transfer) {
      const { target, total, locked, conditions } = outcome.transfer;
      parts.push(message('preview.playTransfer', { target, min: total.min, max: total.max, locked, conditions }));
    }
  }
  return {
    key: carry ? `play:${card.id}:${carry.id}` : `play:${card.id}`,
    cardId: card.id, carryId: carry?.id ?? null, label, labelMessage: cardLabel(card, carry),
    preview: text.join('，'), ...consequences,
    previewMessage: consequences?.outcome.winReason ?? message('preview.sequence', { parts }),
  };
}

function enumeratePlays(hand: readonly Card[], color: Color, symbol: CardKind | number, drawnId: number | undefined,
  optionFor: (card: Card, carry: Card | null) => PlayOption): PlayOption[] {
  const options: PlayOption[] = [];
  const colored = hand.filter(card => card.color !== null);
  for (const card of hand) {
    if (!matchesCard(card, color, symbol)) continue;
    if (drawnId === undefined || card.id === drawnId) options.push(optionFor(card, null));

    if (card.color === null && card.kind !== 'deathEye' && card.kind !== 'lastStand') {
      for (const carry of colored) {
        if (drawnId === undefined || card.id === drawnId || carry.id === drawnId) options.push(optionFor(card, carry));
      }
    }
  }
  return options;
}

export function legalPlays(hand: readonly Card[], color: Color, symbol: CardKind | number, drawnId?: number): PlayOption[] {
  return enumeratePlays(hand, color, symbol, drawnId, makeOption);
}

function reversed(direction: GameState['direction']) {
  return direction === 1 ? -1 : 1;
}

function locksChain(card: Card, face: Card) {
  return card.kind === 'verdict' || face.kind === 'ban';
}

function playConsequences(state: GameState, seat: Seat, card: Card, carry: Card | null, bonus: number) {
  const hand = state.seats[seat].hand;
  const remaining = hand.length - (carry ? 2 : 1);
  const immediateWin = remaining === 0 || (card.kind === 'discardAll' && hand.every(c => c.color === card.color));
  const outcome = emptyOutcome(immediateWin);
  let numberEffect: NumberEffect = 'none';
  if (immediateWin) return { outcome, numberEffect };
  if (carriedDigit(carry) !== null) numberEffect = numberProtected(state) ? 'protected' : 'available';

  const face = carry ?? card;
  const locked = locksChain(card, face);
  const fixed = drawTotal(card, carry);
  const maxDiscard = card.kind === 'lastStand' ? lastStandLimit(state.rules, remaining) : 0;
  if (card.kind === 'lastStand') {
    outcome.lastStand = { min: 0, max: maxDiscard, conditions: numberEffect === 'available' ? ['numberDeclined'] : [] };
  }
  if (!locked && fixed + maxDiscard === 0) return { outcome, numberEffect };

  const conditions: TransferCondition[] = [];
  if (numberEffect === 'available') conditions.push('numberDeclined');

  const requiresDiscard = !locked && fixed === 0;
  if (requiresDiscard) conditions.push('positiveDiscard');

  if (card.kind === 'wildDiscard' && carry && hand.every(c => c === card || c.color === carry.color)) {
    conditions.push('handNotEmptied');
  }
  const direction = face.kind === 'counter' ? reversed(state.direction) : state.direction;
  outcome.transfer = { kind: 'pass', target: nextAlive(state, seat, direction), locked, conditions,
    total: { min: bonus + fixed + (requiresDiscard ? 1 : 0), max: bonus + fixed + maxDiscard } };
  return { outcome, numberEffect };
}

export function playOptions(state: GameState, seat: Seat, drawnId?: number): PlayOption[] {
  const hand = state.seats[seat].hand;
  const bonus = betBonus(state, state.eventCounter + 1);
  return enumeratePlays(hand, state.currentColor, state.currentSymbol, drawnId,
    (card, carry) => makeOption(card, carry, playConsequences(state, seat, card, carry, bonus)));
}

export async function takePlayStep(runtime: GameRuntime, seat: Seat, isBonusPlay: boolean, orderCards: ReturnType<typeof makeOrderCards>): Promise<{ extraPlay: boolean; taker: Seat | null }> {
  const { state } = runtime;
  const player = state.seats[seat];
  const endStep = { extraPlay: false, taker: null };
  let options = playOptions(state, seat);
  let drawnId: number | undefined;
  const afterDraw = !options.length;
  if (afterDraw) {

    const { drawn } = await receiveCards(runtime, seat, 1);

    if (!isBonusPlay && drawn.length) {
      drawnId = drawn[0].id;
      options = playOptions(state, seat, drawnId);
    }
    if (!options.length) {
      await runtime.emit({ type: 'passed', seat });
      return endStep;
    }
  }

  const key = await runtime.chooseOption({
    type: 'play', seat, afterDraw,

    get options() { return state.rules.betPlus3 ? playOptions(state, seat, drawnId) : options; },
    promptMessage: message(afterDraw ? 'prompt.afterDraw' : 'prompt.play'),
    prompt: afterDraw ? '请选择包含刚摸到那张牌的出法' : '请选择出牌，可用黑牌带一张彩色牌',
  });
  const { cardId, carryId } = options.find(option => option.key === key)!;
  const card = player.hand.find(item => item.id === cardId)!;
  const carry = player.hand.find(item => item.id === carryId) ?? null;
  const top = carry ?? card;
  await placeCards(runtime, seat, card, carry);
  if (await runtime.checkHand(seat)) return endStep;

  const actor = player.person;
  const duelled = carry?.kind === 'num' && await resolveCarriedNumber(runtime, seat, card, carry);
  if (state.result) return endStep;

  seat = state.seats.findIndex(s => s.person === actor);
  if (!state.seats[seat].alive) return endStep;
  if (card.color === null && !carry) await declareColor(runtime, seat);
  if (card.kind === 'deathEye') await deathEye(runtime, seat, orderCards);
  const discarded = card.kind === 'lastStand' ? await lastStand(runtime, seat) : 0;
  if (card.kind === 'wildDiscard' || card.kind === 'discardAll') {
    if (await discardExtras(runtime, seat, card.kind === 'wildDiscard') && await runtime.checkHand(seat)) return endStep;
  }
  if (top.kind === 'counter') {
    state.direction = reversed(state.direction);
    await runtime.emit({ type: 'directionChanged', direction: state.direction });
  }
  const extraPlay = top.kind === 'dodge';
  const verdictColor = card.kind === 'verdict' ? state.currentColor : null;
  const locked = locksChain(card, top);
  const total = (duelled ? 0 : drawTotal(card, carry)) + discarded;
  const taker = total > 0 || locked ? await startChain(runtime, seat, { card, carry, total, locked, verdictColor }) : null;
  return { extraPlay, taker };
}
