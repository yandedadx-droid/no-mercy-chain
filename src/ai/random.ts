import type { Agent } from '../engine/decisions';
import { createRng, nextRandom, shuffle } from '../engine/rng';
import { checkSignal } from '../engine/runtime';

export function createRandomAgent(seed: number): Agent {
  const rng = createRng(seed);
  function pick<T>(options: readonly T[]): T {
    if (!options.length) throw new Error('随机玩家收到的决策没有可选项');
    return options[Math.floor(nextRandom(rng) * options.length)];
  }

  return {
    async decide(request, _view, signal) {
      checkSignal(signal);
      if ('options' in request) return { optionKey: pick(request.options).key };
      if (request.type === 'duelPick') {
        return { cardIds: request.candidates.length ? [pick(request.candidates).id] : [] };
      }
      if (request.type === 'orderCards') {
        const ids = request.cards.map(card => card.id);
        shuffle(ids, rng);
        return { cardIds: ids };
      }
      const count = request.min + Math.floor(nextRandom(rng) * (request.max - request.min + 1));
      const ids = request.candidates.map(card => card.id);
      shuffle(ids, rng);
      return { cardIds: ids.slice(0, count) };
    },
  };
}
