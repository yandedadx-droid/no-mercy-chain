import type { LastDecisionOptions } from './decisions';
import type { BetSettlement, Card, ChainPublic, Color, DeepReadonly, GameResult, Seat } from './types';

export type CoinAccount = Seat | 'public' | 'pot' | 'stake';
export type CoinReason = 'mercy' | 'backlash' | 'bet' | 'refund' | 'miss' | 'deadStake' | 'reward' | 'payout' | 'inherit';

export type GameEvent = DeepReadonly<
  | { type: 'gameStarted'; firstSeat: Seat }
  | { type: 'turnStarted'; seat: Seat; normalTurns: number }
  | { type: 'cardPlayed'; seat: Seat; card: Card; carry: Card | null }
  | { type: 'colorChosen'; seat: Seat; color: Color }
  | { type: 'directionChanged'; direction: 1 | -1 }
  | { type: 'drew'; seat: Seat; count: number; privateTo?: { seat: Seat; cards: Card[] } }
  | { type: 'passed'; seat: Seat }
  | { type: 'uno'; seat: Seat }
  | { type: 'discardedFromHand'; seat: Seat; cards: Card[] }
  | { type: 'chainStarted'; chain: ChainPublic }
  | { type: 'chainPassed'; from: Seat; to: Seat; total: number }
  | { type: 'chainBounced'; from: Seat; to: Seat; total: number }
  | { type: 'chainLocked'; seat: Seat }
  | { type: 'protectedSet'; seat: Seat; active: boolean }
  | { type: 'verdictColorSet'; seat: Seat; color: Color }
  | { type: 'chainEnded'; taker: Seat | null }
  | { type: 'flipped'; seat: Seat; card: Card }
  | { type: 'took'; seat: Seat; flipped: number; drawn: number; total: number }
  | { type: 'killMoment'; seat: Seat; count: number; initiator: Seat }
  | { type: 'saveRevealed'; seat: Seat; card: Card }
  | { type: 'backlash'; from: Seat; to: Seat; count: number }
  | { type: 'eliminated'; seat: Seat; lastAdder: Seat | null; cause?: {
      received: number; flipped: number; drawn: number; killLine: number;
      source: 'chain' | 'duel' | 'backlash'; initiator: Seat; lastRaiser: Seat | null;
      yourLastOptions: LastDecisionOptions | null;
    } }
  | { type: 'killLineChanged'; previous: number; current: number }
  | { type: 'coinMoved'; from: CoinAccount; to: CoinAccount; amount: number; reason?: CoinReason; settlement?: Extract<BetSettlement, { status: 'void' }> }
  | { type: 'mercyUsed'; seat: Seat; count: number; backlash: boolean }
  | { type: 'betPlaced'; seat: Seat; eventId: number }
  | { type: 'betAttached'; seat: Seat; eventId: number }
  | { type: 'betResolved'; seat: Seat; eventId: number; outcome: 'hit' | 'miss' | 'dead'; settlement?: Extract<BetSettlement, { status: 'settled' }> }
  | { type: 'deathEyeUsed'; seat: Seat; count: number; privateTo?: { seat: Seat; drawn: Card[]; returned: Card[] } }
  | { type: 'lastStandDiscarded'; seat: Seat; count: number }
  | { type: 'reshuffled'; count: number }
  | { type: 'numberActivated'; seat: Seat; digit: 0 | 7 | 10 }
  | { type: 'duelStarted'; seat: Seat; target: Seat }
  | { type: 'duelCancelled'; seat: Seat; card: Card }
  | { type: 'duelPicked'; seat: Seat }
  | { type: 'duelModeFlipped'; seat: Seat; card: Card; high: boolean }
  | { type: 'duelRevealed'; seat: Seat; target: Seat; actorCard: Card | null; targetCard: Card | null }
  | { type: 'duelResult'; winner: Seat; loser: Seat; penalty: number }
  | { type: 'swapRequested'; seat: Seat; target: Seat }
  | { type: 'swapBounced'; seat: Seat; card: Card }
  | { type: 'swapDone'; seat: Seat; target: Seat }
  | { type: 'swapCancelled'; seat: Seat }
  | { type: 'shuffleVetoChanged'; seat: Seat; card: Card; veto: boolean }
  | { type: 'shuffleOptOut'; seat: Seat; card: Card }
  | { type: 'shuffleDone'; seats: Seat[] }
  | { type: 'shuffleCancelled'; seat: Seat }
  | { type: 'gameOver'; result: GameResult }
>;

export type EventDataVersion = 1 | 2;
export const EVENT_DATA_VERSION = 2;

export function recordedEventVersion(version: unknown): EventDataVersion {
  if (version === undefined || version === 1) return 1;
  if (version === EVENT_DATA_VERSION) return version;
  throw new Error('不支持的事件数据版本');
}

export function eventForVersion(event: GameEvent, version: EventDataVersion): GameEvent {
  if (version === 1) {
    if (event.type === 'eliminated') return { type: event.type, seat: event.seat, lastAdder: event.lastAdder };
    if (event.type === 'betResolved') return { type: event.type, seat: event.seat, eventId: event.eventId, outcome: event.outcome };
  }
  return event;
}
