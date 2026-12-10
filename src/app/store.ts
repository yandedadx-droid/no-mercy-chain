import type { DuelDisplay } from './duel';
import type { CoinAction, DecisionRequest, GameSnapshot, PlayerView } from '../engine';
import type { LogEntry } from './eventLog';
import type { ThinkingState } from './pacing';
import { quietTable, type Atmosphere } from './atmosphere';

export interface KillMoment {
  seat: number;
  count: number;
  line: number;
  reflected: boolean;
}

export interface TableState {
  atmosphere: Atmosphere;
  view: PlayerView | null;
  log: readonly LogEntry[];
  request: DecisionRequest | null;
  killMoment: KillMoment | null;

  thinking: ThinkingState | null;
  queuedCoin: CoinAction | null;
  coinNotice: string | null;
  duel: DuelDisplay | null;
  swapNotice: string | null;
  paused: boolean;
  watching: 'playing' | 'choice' | 'fast' | 'finish';
  error: string | null;
  debugSnapshot?: GameSnapshot;
}

const emptyTable: TableState = {
  atmosphere: quietTable,
  queuedCoin: null, coinNotice: null, duel: null, swapNotice: null,
  view: null, log: [], request: null, killMoment: null, thinking: null, paused: false, watching: 'playing', error: null,
};

export class TableStore {
  private state = emptyTable;
  private listeners = new Set<() => void>();

  get subscriberCount() { return this.listeners.size; }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  update(patch: Partial<TableState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }

  dispose() {
    this.state = emptyTable;
    this.listeners.clear();
  }
}
