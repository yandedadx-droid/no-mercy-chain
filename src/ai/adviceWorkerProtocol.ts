import type { DecisionRequest } from '../engine/decisions';
import type { PlayerView } from '../engine/view';
import type { PublicCards } from './publicCards';
import type { SearchScore } from './search';

export interface AdviceWorkerRequest {
  readonly id: number;
  readonly view: PlayerView;
  readonly request: Extract<DecisionRequest, {type: 'play' | 'respond'}>;
  readonly options: {
    readonly seed?: number;
    readonly samples?: number;
    readonly budgetMs: number;

    readonly deadlineAt: number;
    readonly publicCards?: PublicCards;
  };
}

export interface AdviceWorkerResponse {
  readonly id: number;
  readonly scores: SearchScore[];
}

export interface AdviceWorkerError {
  readonly id: number;
  readonly error: string;
}
