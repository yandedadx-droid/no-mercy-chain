import { createHeuristicAgent, type Personality } from '../heuristic';
import { DRAW_VALUES } from '../../engine/config';
import type { Agent, DecisionRequest, DecisionResponse } from '../../engine/decisions';
import { checkSignal } from '../../engine/runtime';
import { createRng, nextRandom } from '../../engine/rng';
import type { PlayerView } from '../../engine/view';
import { chooseTactic, clearsHand } from '../tactics';
import { rankOptions, type ModelWeights, type ScoredRequest } from './infer';
import { moveFeatures } from '../moveFeatures';

function isScoredRequest(request: DecisionRequest): request is ScoredRequest {
  return 'options' in request;
}

function personalityBias(personality: Personality | undefined, request: ScoredRequest,
  option: ScoredRequest['options'][number], view: PlayerView): number {
  if (!personality || !('cardId' in option) || typeof option.cardId !== 'number') return 0;
  const card = view.hand.find(item => item.id === option.cardId);
  if (!card) return 0;
  const carry = 'carryId' in option && typeof option.carryId === 'number'
    ? view.hand.find(item => item.id === option.carryId) : undefined;
  const attack = (DRAW_VALUES[card.kind] ?? 0) + (carry ? DRAW_VALUES[carry.kind] ?? 0 : 0)
    + Number(card.kind === 'ban' || card.kind === 'verdict' || carry?.kind === 'ban' || carry?.kind === 'verdict');

  const features = moveFeatures(request, option, view);
  switch (personality) {
    case 'aggressor': return 0.12 * Math.min(1, attack / view.killLine);
    case 'guardian': return 0.12 * features[4];
    case 'gambler': return card.color === null ? 0.08 : 0;
    case 'avenger': return request.type === 'respond' &&
      ['counter', 'parry4', 'parry8', 'lastStand'].includes((carry ?? card).kind) ? 0.12 : 0;
    case 'sprinter': return 0.18 * features[2];
    default: return 0;
  }
}

export function createModelAgent({ seed, temperature, personality, model, useTactics = true }: {
  seed: number;
  temperature?: number;
  personality?: Personality;
  model?: ModelWeights;
  useTactics?: boolean;
}): Agent {
  const rng = createRng(seed);
  const fallback = createHeuristicAgent({ seed: seed ^ 0x517cc1b7, personality });
  const samplingTemperature = temperature ?? (personality === 'gambler' || personality === 'aggressor' ? 0.08 : 0.04);
  return {
    pollCoin(view: PlayerView) {
      return fallback.pollCoin?.(view) ?? null;
    },
    async decide(request: DecisionRequest, view: PlayerView, signal): Promise<DecisionResponse> {
      checkSignal(signal);
      if (useTactics && (request.type === 'play' || request.type === 'respond')) {
        const clear = request.options.find(option => moveFeatures(request, option, view)[0])
          ?? request.options.find(option => clearsHand(request, option, view));
        if (clear) return { optionKey: clear.key };
      }
      if (useTactics) {
        const tactic = chooseTactic(request, view);
        if (tactic?.coin && request.coinActions.includes(tactic.coin)) return { coin: tactic.coin };
        if (tactic?.optionKey && 'options' in request && request.options.some(option => option.key === tactic.optionKey)) {
          return { optionKey: tactic.optionKey };
        }
        if (tactic?.cardIds && (request.type === 'selectCards' || request.type === 'orderCards' || request.type === 'duelPick')) {
          return { cardIds: [...tactic.cardIds] };
        }
      }
      if (!isScoredRequest(request)) return fallback.decide(request, view, signal);

      if (useTactics && request.type === 'respond' && request.options.length === 1 &&
          request.options[0].key === 'take' && request.coinActions.includes('mercy')) {
        return fallback.decide(request, view, signal);
      }
      const ranked = rankOptions(request, view, model).map(item => ({
        option: item.option,
        score: item.score + personalityBias(personality, request, item.option, view),
      })).sort((left, right) => right.score - left.score);
      if (!ranked.length) throw new Error('模型收到空的决策选项');

      const scale = Math.max(0.01, samplingTemperature);
      const highest = Math.max(...ranked.map(item => item.score));
      const probabilities = ranked.map(item => Math.exp((item.score - highest) / scale));
      const total = probabilities.reduce((sum, value) => sum + value, 0);
      let ticket = nextRandom(rng) * total;
      let selected = ranked[ranked.length - 1];
      for (let index = 0; index < ranked.length; index += 1) {
        ticket -= probabilities[index];
        if (ticket <= 0) { selected = ranked[index]; break; }
      }
      return { optionKey: selected.option.key };
    },
  };
}
