import type { Agent, DecisionRequest } from '../engine/decisions';
import { createRng, nextRandom } from '../engine/rng';
import { checkSignal } from '../engine/runtime';
import type { PlayerView } from '../engine/view';
import { createHeuristicAgent, type Personality } from './heuristic';

export type { Personality } from './heuristic';

export interface PersonalityProfile {
  readonly id: Personality;
  readonly name: string;
  readonly description: string;
}

export const PERSONALITIES: readonly PersonalityProfile[] = [
  { id: 'aggressor', name: '激进加码', description: '看到连锁就加压，善用邪恶押注' },
  { id: 'guardian', name: '谨慎保命', description: '保留闪与反，危险时优先仁慈' },
  { id: 'gambler', name: '赌徒押注', description: '愿意用低概率的高回报攻击' },
  { id: 'avenger', name: '记仇反击', description: '决斗时优先挑战上次把连锁传给自己的人' },
  { id: 'sprinter', name: '赶牌冲刺', description: '快速清掉普通牌，减少拖回合' },
];

export function personalityForSeat(seat: number): Personality {
  return PERSONALITIES[((seat % PERSONALITIES.length) + PERSONALITIES.length) % PERSONALITIES.length].id;
}

export function personalityProfile(id: Personality): PersonalityProfile {
  return PERSONALITIES.find(profile => profile.id === id) ?? PERSONALITIES[0];
}

export function createBeginnerAgent({ seed, personality }: { seed: number; personality?: Personality }): Agent {
  const rng = createRng(seed ^ 0x1f123bb5);
  const base = createHeuristicAgent({ seed: seed ^ 0x71e31da7, personality });
  return {
    pollCoin(view) {
      const action = base.pollCoin?.(view) ?? null;
      return action && nextRandom(rng) < 0.03 ? action : null;
    },
    async decide(request: DecisionRequest, view: PlayerView, signal) {
      checkSignal(signal);
      if ('options' in request && request.options.length > 1 && nextRandom(rng) < 0.25) {
        const index = Math.floor(nextRandom(rng) * request.options.length);
        return { optionKey: request.options[index].key };
      }
      const response = await base.decide(request, view, signal);
      if ('coin' in response) {

        if (request.coinActions.includes(response.coin) && nextRandom(rng) < 0.04) return response;
        return base.decide({...request, coinActions: []}, view, signal);
      }
      return response;
    },
  };
}

export function createStandardAgent({ seed, personality }: { seed: number; personality?: Personality }): Agent {
  return createHeuristicAgent({ seed, personality });
}

export type AlgorithmLevel = 'beginner' | 'standard';

export function createAlgorithmAgent(level: AlgorithmLevel, seed: number, personality?: Personality): Agent {
  return level === 'beginner'
    ? createBeginnerAgent({ seed, personality })
    : createStandardAgent({ seed, personality });
}
