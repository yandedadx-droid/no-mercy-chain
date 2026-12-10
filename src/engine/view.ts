import { availableCoins, publicBets } from './coins';
import type { CoinAction } from './decisions';
import type { GameEvent } from './events';
import { immutableCopy } from './snapshot';
import type { Card, ChainPublic, Color, DeepReadonly, GameResult, GameSnapshot, PersonId, PublicBet, Seat, TakePreview } from './types';

export type CurrentPlayerView = DeepReadonly<{
  seat: Seat | null;
  coinActions: CoinAction[];
  eventCounter: number;
  bets: PublicBet[];
  hand: Card[];
  seats: {
    person: PersonId;
    name: string;
    isHuman: boolean;
    alive: boolean;
    handCount: number;
    coins: number;
    bet: number | null;
  }[];
  current: Seat;
  direction: 1 | -1;
  topCard: Card;
  currentColor: Color;
  currentSymbol: GameSnapshot['currentSymbol'];
  eliminationOrder: PersonId[];
  killLine: number;
  takePreview: TakePreview | null;
  drawCount: number;
  discardCount: number;
  publicPool: number;
  evilPot: number;
  chain: ChainPublic | null;
  normalTurns: number;
  turnCap: number;
  result: GameResult | null;
}>;

export type PlayerView = Omit<CurrentPlayerView, 'takePreview' | 'bets'>
  & Partial<Pick<CurrentPlayerView, 'takePreview' | 'bets'>>;

export function previewTake(base: number, verdictColor: Color | null, drawCount: number, discardCount: number,
  killLine: number): TakePreview {
  const recyclable = Math.max(0, discardCount - 1);
  const available = drawCount + recyclable;
  const flipped = verdictColor === null ? { min: 0, max: 0 } : { min: Math.min(1, available), max: available };
  const drawn = { min: Math.min(base, available - flipped.max), max: Math.min(base, available - flipped.min) };

  const min = Math.min(available, base + flipped.min);
  const max = Math.min(available, base + flipped.max);
  return { min, max, killLine, verdict: min >= killLine ? 'certain' : max < killLine ? 'safe' : 'possible',
    breakdown: { base, drawCount, recyclable, available, verdictColor, flipped, drawn } };
}

export function toPlayerView(state: GameSnapshot, seat: Seat | null): CurrentPlayerView {
  return immutableCopy({
    seat,
    coinActions: availableCoins(state, seat),
    eventCounter: state.eventCounter,
    bets: publicBets(state),
    hand: seat === null ? [] : state.seats[seat].hand,
    seats: state.seats.map(({ person, alive, hand }) => {
      const { name, isHuman, coins, bet } = state.persons[person];
      return { person, name, isHuman, alive, handCount: hand.length, coins, bet };
    }),
    current: state.current,
    direction: state.direction,
    topCard: state.discardPile[state.discardPile.length - 1],
    currentColor: state.currentColor,
    currentSymbol: state.currentSymbol,
    eliminationOrder: state.eliminationOrder,
    killLine: state.killLine,
    takePreview: state.chain && state.chain.target === seat && state.committedResponder !== seat && !state.result
      ? previewTake(state.chain.total, state.chain.verdictColor, state.drawPile.length, state.discardPile.length, state.killLine)
      : null,
    drawCount: state.drawPile.length,
    discardCount: state.discardPile.length,
    publicPool: state.publicPool,
    evilPot: state.evilPot,
    chain: state.chain,
    normalTurns: state.normalTurns,
    turnCap: state.rules.turnCap,
    result: state.result,
  });
}

export function eventForSeat(event: GameEvent, observer: Seat | null): GameEvent {
  if (event.type === 'eliminated' && event.cause && event.seat !== observer) {
    return { ...event, cause: { ...event.cause, yourLastOptions: null } };
  }
  if ((event.type === 'deathEyeUsed' || event.type === 'drew') && event.privateTo?.seat !== observer) {
    return { type: event.type, seat: event.seat, count: event.count };
  }
  return event;
}
