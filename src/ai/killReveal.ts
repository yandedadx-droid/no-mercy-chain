import type { DecisionRequest } from '../engine/decisions';
import type { PlayerView } from '../engine/view';

export type RespondRequest = Extract<DecisionRequest, { type: 'respond' }>;

export function lastLegendTakeWins(request: RespondRequest, view: PlayerView): boolean {
  if (view.hand.length !== 1) return false;
  const kind = view.hand[0].kind;
  if (kind !== 'deathEye' && kind !== 'lastStand') return false;

  if (kind === 'lastStand' && request.chain.initiator === request.seat) return false;
  const available = view.drawCount + Math.max(0, view.discardCount - 1);
  const incoming = Math.min(available, request.chain.total + Number(request.chain.verdictColor !== null));
  return incoming >= view.killLine;
}
