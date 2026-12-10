import type { Card, ChainPublic, DeepReadonly, EngineMessage, PersonId, Seat } from './types';
import type { PlayerView } from './view';

export interface AbortSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export type CoinAction = 'mercy' | 'malice';

export interface Agent {
  decide(req: DecisionRequest, view: PlayerView, signal?: AbortSignal): Promise<DecisionResponse>;
  pollCoin?(view: PlayerView): CoinAction | null;
}

export type DecisionResponse =
  | { optionKey: string }
  | { cardIds: number[] }
  | { coin: CoinAction };

export interface DecisionOption {
  key: string;

  label: string;
  labelMessage?: EngineMessage;
}

export type NumberEffect = 'none' | 'protected' | 'available';
export type TransferCondition = 'numberDeclined' | 'positiveDiscard' | 'handNotEmptied';

export interface OptionOutcome {
  immediateWin: boolean;
  winReason: { key: 'outcome.emptyHand'; params: Record<string, never> } | null;

  lastStand: { min: number; max: number; conditions: readonly 'numberDeclined'[] } | null;

  transfer: {
    kind: 'pass' | 'bounce';
    target: Seat;
    total: { min: number; max: number };
    locked: boolean;
    conditions: readonly TransferCondition[];
  } | null;
}

export interface PlayOption extends DecisionOption {

  outcome?: OptionOutcome;
  numberEffect?: NumberEffect;
  cardId: number;
  carryId: number | null;

  preview: string;
  previewMessage?: EngineMessage;
}

export interface RespondOption extends DecisionOption {

  outcome?: OptionOutcome;
  cardId: number | null;
  carryId: number | null;

  preview: string;
  previewMessage?: EngineMessage;
}

interface RequestBase {
  id: number;
  seat: Seat;
  person: PersonId;

  prompt: string;
  promptMessage?: EngineMessage;
  coinActions: CoinAction[];
}

type RequestDetails =
  | { type: 'play'; afterDraw: boolean; options: PlayOption[] }
  | { type: 'color'; reason: string; options: DecisionOption[] }
  | { type: 'respond'; chain: ChainPublic; options: RespondOption[] }
  | { type: 'selectCards'; candidates: Card[]; min: number; max: number; reason: string }
  | { type: 'orderCards'; cards: Card[] }
  | { type: 'save'; options: DecisionOption[] }
  | { type: 'confirm'; digit?: 0 | 7 | 10; options: DecisionOption[] }
  | { type: 'target'; digit?: 0 | 7; options: (DecisionOption & { seat: Seat })[] }
  | { type: 'duelPick'; candidates: Card[] }
  | { type: 'react'; ownValue?: number; high?: boolean; veto?: boolean; opponent?: Seat; context: string; options: DecisionOption[] };

export type DecisionRequest = DeepReadonly<RequestBase & RequestDetails>;

export interface LastDecisionOptions {
  id: number;
  type: DecisionRequest['type'];
  options: { key: string; labelMessage?: EngineMessage }[];
  coinActions: readonly CoinAction[];
  context?: string;
  selection?: { min: number; max: number; cardIds: number[] };
}
