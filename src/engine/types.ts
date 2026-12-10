export type MessageParam = string | number | boolean | null | readonly (string | number | EngineMessage)[];
export interface EngineMessage {
  readonly key: string;
  readonly params: Readonly<Record<string, MessageParam>>;
}

export type Color = 'R' | 'Y' | 'G' | 'B';
export type CardKind =
  | 'num' | 'counter' | 'ban' | 'dodge' | 'plus2' | 'plus4' | 'discardAll'
  | 'wild6' | 'wild10' | 'parry4' | 'parry8' | 'verdict' | 'wildDiscard' | 'lastStand' | 'deathEye';

export interface Card {
  readonly id: number;
  readonly kind: CardKind;
  readonly color: Color | null;
  readonly value: number | null;
}

export type Seat = number;
export type PersonId = number;
export type RngState = [number, number, number, number];

export interface TakePreview {
  min: number;
  max: number;
  killLine: number;
  verdict: 'certain' | 'possible' | 'safe';
  breakdown: {
    base: number;
    drawCount: number;
    recyclable: number;
    available: number;
    verdictColor: Color | null;
    flipped: { min: number; max: number };
    drawn: { min: number; max: number };
  };
}

export interface RulesConfig {
  handSize: number;
  killLineStart: number;
  killLineStep: number;
  killLineMin: number;
  lastStandCap: number;
  deathEyeCount: number;
  mercyRedraw: number;
  turnCap: number;
  firstRoundProtection: boolean;
  betPlus3: boolean;
}

export interface GameConfig {
  seed: number;
  players: number;
  humanSeat?: Seat | null;
  firstSeat?: Seat;
  names?: readonly string[];
  rules?: Partial<RulesConfig>;
}

export interface SeatState {
  person: PersonId;
  alive: boolean;
  hand: Card[];
}

export interface PersonState {
  name: string;
  isHuman: boolean;
  coins: number;
  bet: number | null;
}

export type BetSettlement = {
  person: PersonId;
  eventId: number;
  principalReturned: number;
  potShare: number;
  estateShare: number;
} & (
  | { status: 'settled'; outcome: 'hit' | 'miss' | 'dead' }
  | { status: 'void'; outcome: 'void' }
);

export type PublicBet =
  | { person: PersonId; eventId: number; status: 'waiting' | 'attached' }
  | BetSettlement;

export interface ChainPublic {
  total: number;
  target: Seat;
  deliverer: Seat;
  initiator: Seat;
  lastAdder: Seat | null;
  locked: boolean;
  verdictColor: Color | null;
  protected: Seat[];
  steps: { seat: Seat; card: Card; carry: Card | null }[];
}

export interface GameResult {
  reason: 'emptyHand' | 'lastAlive' | 'turnCap';
  winners: PersonId[];
  normalTurns: number;
}

export interface GameState {
  seed: number;
  rules: RulesConfig;
  rng: RngState;
  deckSize: number;
  drawPile: Card[];
  discardPile: Card[];
  pendingCards: Card[];
  seats: SeatState[];
  persons: PersonState[];
  current: Seat;
  direction: 1 | -1;
  currentColor: Color;
  currentSymbol: number | CardKind;
  killLine: number;
  publicPool: number;
  evilPot: number;
  normalTurns: number;
  coinSaveWindow?: boolean;
  committedResponder?: Seat;
  betHistory?: BetSettlement[];
  betOrder?: PersonId[];
  coinEvent?: { kind: 'chain' | 'duel'; eliminationStart: number; duelWinner?: Seat };
  eventCounter: number;
  decisionCounter: number;
  chain: ChainPublic | null;
  result: GameResult | null;
  eliminationOrder: PersonId[];
}

export type DeepReadonly<T> = T extends object
  ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;
export type GameSnapshot = DeepReadonly<GameState>;
