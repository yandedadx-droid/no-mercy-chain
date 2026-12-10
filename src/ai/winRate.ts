import type { DecisionRequest } from '../engine/decisions';
import type { PlayerView } from '../engine/view';
import { strengthGuide } from './modelSearchGuide';
import { estimateOptionWinRates, type WinRateOptions } from './search';

export type WinRateRequest = Extract<DecisionRequest, { type: 'play' | 'respond' }>;

const modelValue = strengthGuide().value!;

export function optionWinRates(view: PlayerView, request: WinRateRequest, options?: WinRateOptions) {
  return estimateOptionWinRates(view, request, modelValue, options);
}
