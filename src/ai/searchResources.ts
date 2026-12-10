import { DEFAULT_RULES } from '../engine/config';
import { legalPlays } from '../engine/play';
import type { Card } from '../engine/types';
import type { Agent, DecisionResponse, PlayOption } from '../engine/decisions';
import { checkSignal } from '../engine/runtime';
import { estimatedTurns } from './handTempo';
import type { PlayerView } from '../engine/view';

function wantsRedraw(view: PlayerView) {
  if (!view.coinActions.includes('mercy') || view.hand.length < DEFAULT_RULES.mercyRedraw) return false;
  const colors = {R: 0, G: 0, B: 0, Y: 0};
  let wilds = 0, dodges = 0;
  for (const card of view.hand) {
    if (card.color) colors[card.color]++;
    else wilds++;
    if (card.kind === 'dodge') dodges++;
  }
  const maxColor = Math.max(...Object.values(colors));
  let burst = wilds ? 2 : 1;
  for (const card of view.hand) {
    if (card.kind === 'wildDiscard') burst = Math.max(burst, maxColor + 1);
    if (card.kind === 'discardAll' && card.color) burst = Math.max(burst, colors[card.color]);
    if (card.kind === 'lastStand') burst = Math.max(burst, 2 + Math.floor((view.hand.length - 2) / 2));
  }
  const remaining = view.hand.length - burst - Math.min(2, dodges);
  return remaining >= 11 || (remaining >= 8 && wilds <= 1 && !dodges && burst <= 2);
}

function dodgeFinish(hand: readonly Card[], legal: readonly Readonly<PlayOption>[], depth: number): string | undefined {
  const clear = legal.find(option => 1 + Number(option.carryId !== null) === hand.length);
  if (clear || !depth) return clear?.key;
  const triedColors = new Set<string>();
  for (const option of legal) {
    if (option.carryId !== null) continue;
    const card = hand.find(c => c.id === option.cardId);
    if (card?.kind !== 'dodge' || !card.color || triedColors.has(card.color)) continue;
    triedColors.add(card.color);
    const rest = hand.filter(c => c.id !== card.id);
    if (dodgeFinish(rest, legalPlays(rest, card.color, 'dodge'), depth - 1)) return option.key;
  }
}

export function withSearchResources(bot: Agent): Agent {
  return {
    pollCoin(view) {

      if (view.normalTurns === 0 && view.coinActions.includes('mercy') &&
          (estimatedTurns(view.hand) >= 6.5 || wantsRedraw(view))) return 'mercy';
      return bot.pollCoin?.(view) ?? null;
    },
    async decide(request, view, signal): Promise<DecisionResponse> {
      checkSignal(signal);
      if (request.type === 'play' && view.hand.length <= 6 && view.hand.some(c => c.kind === 'dodge')) {
        const finish = dodgeFinish(view.hand, request.options, 3);
        if (finish) return {optionKey: finish};
      }
      if (request.type === 'play' && !request.afterDraw && request.coinActions.includes('mercy') && wantsRedraw(view)) {
        return {coin: 'mercy'};
      }
      if (request.type === 'react' && view.hand.length === 1) {
        const finish = request.options.find(option => option.key === 'card:' + view.hand[0].id);
        if (finish) return {optionKey: finish.key};
      }
      if (request.type === 'respond' && request.options.every(option => option.key === 'take') &&
          request.coinActions.includes('mercy') && view.hand.length >= 6 &&
          request.chain.total >= 8 && !view.hand.some(card => card.kind === 'lastStand' || card.kind === 'deathEye')) {
        return {coin: 'mercy'};
      }
      if (request.type === 'confirm' && request.digit === 7 &&
          view.seats.some((seat, i) => i !== request.seat && seat.alive && seat.handCount + 2 <= view.hand.length)) {
        const yes = request.options.find(option => option.key === 'yes');
        if (yes) return {optionKey: yes.key};
      }
      return bot.decide(request, view, signal);
    },
  };
}
