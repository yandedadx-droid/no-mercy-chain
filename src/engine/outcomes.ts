import type { OptionOutcome } from './decisions';
import type { Card, GameState, RulesConfig } from './types';

export function emptyOutcome(immediateWin = false): OptionOutcome {
  return { immediateWin, winReason: immediateWin ? { key: 'outcome.emptyHand', params: {} } : null,
    transfer: null, lastStand: null };
}

export function lastStandLimit(rules: RulesConfig, remaining: number): number {
  return Math.min(rules.lastStandCap, Math.floor(remaining / 2));
}

export function carriedDigit(carry: Card | null): 0 | 7 | 10 | null {
  const digit = carry?.value;
  return carry?.kind === 'num' && (digit === 0 || digit === 7 || digit === 10) ? digit : null;
}

export function numberProtected(state: GameState): boolean {
  return state.rules.firstRoundProtection && state.normalTurns <= state.seats.length;
}
