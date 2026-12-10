import { advise as modelAdvise, type Advice } from '../ai';
import type { DecisionRequest, PlayerView } from '../engine';

export type { Advice };

export function advise(view: PlayerView, request: DecisionRequest): Advice[] {
  return modelAdvise(view, request);
}
