import { beginCoinEvent, betBonus, endCoinEvent } from './coins';
import { cardLabel, message } from './messages';
import { cardName, matchesCard } from './cards';
import { COLORS, COLOR_NAMES, DRAW_VALUES } from './config';
import type { RespondOption } from './decisions';
import { receivePacket } from './kill';
import { emptyOutcome, lastStandLimit } from './outcomes';
import { lastStand } from './legends';
import { shuffle } from './rng';
import type { GameRuntime } from './runtime';
import { previewTake } from './view';
import { nextAlive } from './state';
import type { Card, CardKind, GameState, ChainPublic, Color, Seat } from './types';

interface ChainStart {
  card: Card;
  carry: Card | null;
  total: number;
  locked: boolean;
  verdictColor: Color | null;
}

export async function placeCards(runtime: GameRuntime, seat: Seat, card: Card, carry: Card | null) {
  const { state } = runtime;
  const player = state.seats[seat];
  player.hand = player.hand.filter(item => item !== card && item !== carry);
  state.discardPile.push(card);
  if (carry) state.discardPile.push(carry);
  const face = carry ?? card;
  state.currentSymbol = face.value ?? face.kind;
  if (face.color) state.currentColor = face.color;
  await runtime.emit({ type: 'cardPlayed', seat, card, carry });
}

export async function declareColor(runtime: GameRuntime, seat: Seat) {
  const key = await runtime.chooseOption({
    type: 'color', seat, reason: '黑牌单出', promptMessage: message('prompt.color'), prompt: '请选择接下来的颜色',
    options: COLORS.map(color => ({ key: color, label: COLOR_NAMES[color], labelMessage: message('option.color', { color }) })),
  });
  const color = COLORS.find(value => value === key)!;
  runtime.state.currentColor = color;
  await runtime.emit({ type: 'colorChosen', seat, color });
}

export async function discardExtras(runtime: GameRuntime, seat: Seat, chooseSubset: boolean) {
  const { state } = runtime;
  const player = state.seats[seat];
  const candidates = player.hand.filter(card => card.color === state.currentColor);
  const ids = chooseSubset
    ? await runtime.selectCards({ type: 'selectCards', seat, candidates, min: 0, max: candidates.length,
      reason: '黑弃', promptMessage: message('prompt.discardExtras', { color: state.currentColor }),
      prompt: `选择要弃掉的${COLOR_NAMES[state.currentColor]}牌，可以不选` })
    : candidates.map(card => card.id);
  if (!ids.length) return false;
  const selected = new Set(ids);
  const discarded = player.hand.filter(card => selected.has(card.id));
  player.hand = player.hand.filter(card => !selected.has(card.id));
  state.discardPile.splice(state.discardPile.length - 1, 0, ...discarded);
  await runtime.emit({ type: 'discardedFromHand', seat, cards: discarded });
  return true;
}

export function backTarget(state: GameState, chain: ChainPublic): Seat | null {
  const count = state.seats.length;
  let seat = chain.deliverer;
  for (let i = 0; i < count; i++) {
    if (seat !== chain.target && state.seats[seat].alive && !chain.protected.includes(seat)) return seat;
    seat = (seat - state.direction + count) % count;
  }
  return null;
}

function bounces(kind: CardKind) {
  return kind === 'counter' || kind === 'parry4' || kind === 'parry8' || kind === 'lastStand';
}

export function fitsChain(state: Pick<GameState, 'currentColor' | 'currentSymbol'>, card: Card): boolean {
  if (matchesCard(card, state.currentColor, state.currentSymbol)) return true;
  const top = state.currentSymbol;
  return typeof top === 'string' && (DRAW_VALUES[top] ?? 0) > 0 && (DRAW_VALUES[card.kind] ?? 0) > 0;
}

export function responseOptions(state: GameState, chain: ChainPublic): RespondOption[] {
  const options: RespondOption[] = [];
  const hand = state.seats[chain.target].hand;
  const back = backTarget(state, chain);
  function add(card: Card, carry: Card | null) {
    if (!fitsChain(state, card)) return;
    const kind = (carry ?? card).kind;
    const amount = DRAW_VALUES[kind] ?? 0;
    let preview: string;
    if (bounces(kind)) {
      if (back === null) return;
      preview = kind === 'lastStand' ? '暗弃所选张数，加到总数后退回' : amount ? `加 ${amount} 张并退回` : '退回';
    } else if (kind === 'dodge') {
      preview = '保护自己，交给下家';
    } else {
      if (chain.locked) return;
      if (kind === 'ban') preview = '上锁，交给下家';
      else if (kind === 'verdict') preview = '指定翻牌颜色，上锁并交给下家';
      else if (amount) preview = `加 ${amount} 张，交给下家`;
      else return;
    }
    if (carry) preview += '，再选弃同色牌';
    const remaining = hand.length - (carry ? 2 : 1);
    const outcome = emptyOutcome(remaining === 0);
    if (!outcome.immediateWin) {
      const maxDiscard = kind === 'lastStand' ? lastStandLimit(state.rules, remaining) : 0;
      if (kind === 'lastStand') outcome.lastStand = { min: 0, max: maxDiscard, conditions: [] };
      const bounce = bounces(kind);
      outcome.transfer = {
        kind: bounce ? 'bounce' : 'pass', target: bounce ? back! : nextAlive(state, chain.target),
        total: { min: chain.total + amount, max: chain.total + amount + maxDiscard },
        locked: chain.locked || kind === 'ban' || kind === 'verdict', conditions: [],
      };
    }
    options.push({
      key: carry ? `respond:${card.id}:${carry.id}` : `respond:${card.id}`,
      label: carry ? `${cardName(card)} 带 ${cardName(carry)}` : cardName(card),
      cardId: card.id, carryId: carry?.id ?? null, preview, outcome, labelMessage: cardLabel(card, carry),
      previewMessage: outcome.winReason ?? message('preview.respond.' + kind, {
        target: outcome.transfer!.target, min: outcome.transfer!.total.min, max: outcome.transfer!.total.max,
        locked: outcome.transfer!.locked, discardExtras: carry !== null,
        ...(outcome.lastStand && { discardMin: outcome.lastStand.min, discardMax: outcome.lastStand.max }),
      }),
    });
  }
  for (const card of hand) {
    if (card.kind === 'wildDiscard') {
      for (const carry of hand) if (carry.color !== null) add(card, carry);
    } else add(card, null);
  }
  const flip = chain.verdictColor ? `先翻到${COLOR_NAMES[chain.verdictColor]}并收下，` : '';
  const { min, max, killLine, verdict } = previewTake(chain.total, chain.verdictColor, state.drawPile.length,
    state.discardPile.length, state.killLine);
  options.push({ key: 'take', outcome: emptyOutcome(), label: '接下', cardId: null, carryId: null,
    labelMessage: message('option.take'), previewMessage: message('preview.take', {
      base: chain.total, color: chain.verdictColor, min, max, killLine, verdict,
    }),
    preview: `${flip}摸 ${chain.total} 张，失去回合` });
  return options;
}

async function endChain(runtime: GameRuntime, taker: Seat | null) {
  await endCoinEvent(runtime);
  runtime.state.chain = null;
  await runtime.emit({ type: 'chainEnded', taker });
}

async function checkResponder(runtime: GameRuntime, seat: Seat) {
  if (!runtime.state.seats[seat].hand.length) await endChain(runtime, null);
  return runtime.checkHand(seat);
}

async function respond(runtime: GameRuntime, chain: ChainPublic, option: RespondOption) {
  const { state } = runtime;
  const seat = chain.target;
  const player = state.seats[seat];
  const card = player.hand.find(c => c.id === option.cardId)!;
  const carry = player.hand.find(c => c.id === option.carryId) ?? null;
  const face = carry ?? card;
  chain.steps.push({ seat, card, carry });
  await placeCards(runtime, seat, card, carry);
  if (await checkResponder(runtime, seat)) return;
  if (!face.color) await declareColor(runtime, seat);

  const kind = face.kind;
  const amount = kind === 'lastStand' ? await lastStand(runtime, seat) : DRAW_VALUES[kind] ?? 0;
  if (amount) {
    chain.total += amount;
    chain.lastAdder = seat;
  }
  if (kind === 'ban' || kind === 'verdict') {
    chain.locked = true;
    await runtime.emit({ type: 'chainLocked', seat });
  }
  if (kind === 'verdict') {
    chain.verdictColor = state.currentColor;
    await runtime.emit({ type: 'verdictColorSet', seat, color: chain.verdictColor });
  }
  if (kind === 'dodge') {
    chain.protected.push(seat);
    await runtime.emit({ type: 'protectedSet', seat, active: true });
  }
  const bounce = bounces(kind);
  const target = bounce ? backTarget(state, chain)! : nextAlive(state, seat);
  chain.deliverer = seat;
  chain.target = target;
  if (!bounce && chain.protected.includes(target)) {
    chain.protected = chain.protected.filter(s => s !== target);
    await runtime.emit({ type: 'protectedSet', seat: target, active: false });
  }
  await runtime.emit({ type: bounce ? 'chainBounced' : 'chainPassed', from: seat, to: target, total: chain.total });

  if (carry && await discardExtras(runtime, seat, true)) await checkResponder(runtime, seat);
}

async function reserve(runtime: GameRuntime) {
  const { state } = runtime;
  if (!state.drawPile.length && state.discardPile.length > 1) {
    state.drawPile = state.discardPile.splice(0, state.discardPile.length - 1);
    shuffle(state.drawPile, state.rng);
    await runtime.emit({ type: 'reshuffled', count: state.drawPile.length });
  }
  const card = state.drawPile.pop();
  if (card) state.pendingCards.push(card);
  return card;
}

type ReceivedHook = (runtime: GameRuntime, chain: ChainPublic, cards: readonly Card[]) => Seat | void | Promise<Seat | void>;

async function take(runtime: GameRuntime, chain: ChainPublic, onReceived?: ReceivedHook) {
  const { state } = runtime;
  const start = state.pendingCards.length;
  const seat = chain.target;
  let flipped = 0;
  while (chain.verdictColor) {
    const card = await reserve(runtime);
    if (!card) break;
    flipped++;
    await runtime.emit({ type: 'flipped', seat, card });
    if (card.color === chain.verdictColor) break;
  }
  const drawn: Card[] = [];
  for (let i = 0; i < chain.total; i++) {
    const card = await reserve(runtime);
    if (!card) break;
    drawn.push(card);
  }
  if (drawn.length) await runtime.emit({ type: 'drew', seat, count: drawn.length, privateTo: { seat, cards: drawn } });
  const cards = state.pendingCards.slice(start);
  await runtime.emit({ type: 'took', seat, flipped, drawn: drawn.length, total: cards.length });
  if (onReceived) return (await onReceived(runtime, chain, cards)) ?? seat;
  return receivePacket(runtime, { target: seat, initiator: chain.initiator, lastAdder: chain.lastAdder, flipped }, cards);
}

export async function startChain(runtime: GameRuntime, seat: Seat, start: ChainStart, onReceived?: ReceivedHook): Promise<Seat | null> {
  const { state } = runtime;
  const { card, carry, total, locked, verdictColor } = start;
  const chain: ChainPublic = {
    total, target: nextAlive(state, seat), initiator: seat, deliverer: seat, lastAdder: total > 0 ? seat : null,
    locked, verdictColor, protected: [], steps: [{ seat, card, carry }],
  };

  chain.total += betBonus(state, state.eventCounter + 1);
  state.chain = chain;
  await beginCoinEvent(runtime, 'chain');
  await runtime.emit({ type: 'chainStarted', chain });
  if (locked) await runtime.emit({ type: 'chainLocked', seat });
  if (verdictColor) await runtime.emit({ type: 'verdictColorSet', seat, color: verdictColor });
  while (!state.result) {

    let offered: RespondOption[] = [];
    const key = await runtime.chooseOption({
      type: 'respond', seat: chain.target, chain, promptMessage: message('prompt.respond'), prompt: '请选择连锁回应或接下',
      get options() {
        offered = responseOptions(state, chain);
        return offered;
      },
    });
    state.committedResponder = chain.target;
    try {
      if (key === 'take') {
        const taker = await take(runtime, chain, onReceived);
        if (state.chain) await endChain(runtime, taker);
        return taker;
      }
      await respond(runtime, chain, offered.find(option => option.key === key)!);
    } finally {
      delete state.committedResponder;
    }
  }
  return null;
}
