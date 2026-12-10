import { DEFAULT_RULES } from './config';
import { buildDeck } from './cards';
import { createRng, nextRandom, shuffle } from './rng';
import type {
  Card,
  Color,
  GameConfig,
  GameState,
  Seat,
  SeatState,
} from './types';

type OpeningCard = Card & { kind: 'num'; color: Color; value: number };

function isNumberCard(card: Card): card is OpeningCard {
  return card.kind === 'num' && card.color !== null && card.value !== null;
}

function validFirstSeat(firstSeat: Seat | undefined, players: number): Seat | null {
  if (firstSeat === undefined) {
    return null;
  }
  if (!Number.isInteger(firstSeat) || firstSeat < 0 || firstSeat >= players) {
    throw new RangeError(`firstSeat 必须在 0..${players - 1} 之间`);
  }
  return firstSeat;
}

export function selectOpeningCard(drawPile: Card[], seats: SeatState[], rng: GameState['rng']): OpeningCard {

  for (let index = drawPile.length - 1; index >= 0; index--) {
    const card = drawPile[index];
    if (isNumberCard(card)) {
      const skipped = drawPile.splice(index + 1);
      drawPile.pop();
      drawPile.unshift(...skipped);
      return card;
    }
  }

  const numbers = seats.flatMap(({ hand }) => hand.flatMap((card, index) =>
    isNumberCard(card) ? [{ hand, index, card }] : []));
  if (!numbers.length) throw new Error('R-27 开局找不到数字牌');
  const replacement = drawPile.shift();
  if (!replacement) throw new Error('R-27 没有未发牌可用于交换数字起始牌');
  const chosen = numbers[Math.floor(nextRandom(rng) * numbers.length)];
  chosen.hand[chosen.index] = replacement;
  return chosen.card;
}

export function createGame(config: GameConfig & {

  deckOrder?: readonly number[];
}): GameState {
  if (!Number.isInteger(config.players) || config.players < 3 || config.players > 6) {
    throw new RangeError('players 必须是 3 到 6 的整数');
  }
  if (!Number.isFinite(config.seed)) {
    throw new RangeError('seed 必须是有限数字');
  }
  const rules = { ...DEFAULT_RULES, ...config.rules };
  const positiveRuleNames = [
    'handSize', 'killLineStart', 'turnCap',
  ] as const;
  for (const name of positiveRuleNames) {
    const value = rules[name];
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
      throw new RangeError(`${name} 必须是正整数`);
    }
  }
  const nonNegativeRuleNames = [
    'killLineStep', 'killLineMin', 'lastStandCap', 'deathEyeCount', 'mercyRedraw',
  ] as const;
  for (const name of nonNegativeRuleNames) {
    const value = rules[name];
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
      throw new RangeError(`${name} 必须是非负整数`);
    }
  }
  if (typeof rules.firstRoundProtection !== 'boolean' || typeof rules.betPlus3 !== 'boolean') {
    throw new TypeError('firstRoundProtection 和 betPlus3 必须是布尔值');
  }
  if (rules.killLineMin > rules.killLineStart) {
    throw new RangeError('killLineMin 不能大于 killLineStart');
  }

  const rng = createRng(config.seed);
  const cards = buildDeck('simple');
  const order = config.deckOrder;
  if (order) {
    const ids = new Set(order);
    if (order.length !== cards.length || cards.some(card => !ids.has(card.id))) {
      throw new RangeError('deckOrder must contain every physical card ID exactly once');
    }
  }
  const deck = order ? order.map(id => cards[id]).reverse() : shuffle(cards, rng);
  const deckSize = deck.length;
  const seats: SeatState[] = Array.from({ length: config.players }, (_, person) => ({
    person,
    alive: true,
    hand: [],
  }));

  for (let cardIndex = 0; cardIndex < rules.handSize; cardIndex += 1) {
    for (const seat of seats) {
      const card = deck.pop();
      if (card === undefined) {
        throw new Error('牌堆不足，无法发完起手牌');
      }
      seat.hand.push(card);
    }
  }

  const opening = selectOpeningCard(deck, seats, rng);
  const configuredFirstSeat = validFirstSeat(config.firstSeat, config.players);
  const firstSeat = configuredFirstSeat ?? Math.floor(nextRandom(rng) * config.players);
  const names = config.names ?? [];

  const humanSeat = config.humanSeat === undefined ? 0 : config.humanSeat;
  if (humanSeat !== null && (!Number.isInteger(humanSeat) || humanSeat < 0 || humanSeat >= config.players)) {
    throw new RangeError(`humanSeat 必须在 0..${config.players - 1} 之间或为 null`);
  }

  return {
    seed: config.seed,
    rules,
    rng,
    deckSize,
    drawPile: deck,
    discardPile: [opening],
    pendingCards: [],
    seats,
    persons: seats.map((_, index) => ({
      name: names[index] ?? `玩家 ${index + 1}`,
      isHuman: humanSeat === index,
      coins: 1,
      bet: null,
    })),
    current: firstSeat,
    direction: 1,
    currentColor: opening.color,
    currentSymbol: opening.value,
    killLine: rules.killLineStart,
    publicPool: 0,
    evilPot: 0,
    eliminationOrder: [],
    normalTurns: 0,
    eventCounter: 0,
    decisionCounter: 0,
    chain: null,
    result: null,
  };
}

export function nextAlive(state: Pick<GameState, 'seats' | 'direction'>, seat: Seat, direction = state.direction): Seat {
  const count = state.seats.length;
  if (count === 0) {
    throw new Error('游戏没有座位');
  }
  for (let offset = 1; offset <= count; offset += 1) {
    const candidate = (seat + direction * offset + count) % count;
    if (state.seats[candidate].alive) {
      return candidate;
    }
  }
  return seat;
}
