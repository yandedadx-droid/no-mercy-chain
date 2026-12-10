import type { Agent } from '../engine/decisions';
import type { Level } from './levels';
import { strengthGuide } from './modelSearchGuide';
import { withSearchResources } from './searchResources';
import { createAlgorithmAgent, personalityForSeat, personalityProfile, type Personality } from './policy';
import { PublicCardHistory, type PublicCards } from './publicCards';
import { publicBotIntent } from './publicIntent';
import type { GameEvent } from '../engine/events';
import type { PlayerView } from '../engine/view';
import type { Card } from '../engine/types';
import { createSearchAgent } from './search';

export function seatPersonality(dealSeed: number, person: number): Personality {
  return personalityForSeat((dealSeed >>> 0) + person);
}

export function configureOpponents(level: Level, dealSeed: number) {
  const cards = level === 'expert' || level === 'master' ? new PublicCardHistory() : undefined;
  return {
    agent(person: number) {
      return createAgent(level, (dealSeed + person + 1) >>> 0, seatPersonality(dealSeed, person), cards?.current);
    },
    observe(event: GameEvent, seats: PlayerView['seats'], humanSeat: number | null, top: Card) {
      cards?.observe(event, top);
      const intent = publicBotIntent(event);
      if (!intent || intent.seat === humanSeat) return '';
      const profile = personalityProfile(seatPersonality(dealSeed, seats[intent.seat].person));
      return '（' + profile.name + ' · ' + intent.text + '）';
    },
  };
}

export function createAgent(level: Level, seed: number, personality = seatPersonality(seed, 0),
  knownCards?: () => PublicCards, search?: Pick<Parameters<typeof createSearchAgent>[0], 'guide' | 'onSearch'>): Agent {
  const agent = level === 'expert' || level === 'master'
    ? withSearchResources(createSearchAgent({seed, personality, knownCards, onSearch: search?.onSearch,
      guide: level === 'master' ? search?.guide ?? strengthGuide() : undefined}))
    : createAlgorithmAgent(level, seed, personality);
  if (personality !== 'avenger') return agent;

  let attacker: number | undefined;
  return {...agent, async decide(request, view, signal) {
    if (request.type === 'respond') attacker = view.seats[request.chain.deliverer].person;
    if (!signal?.aborted && request.type === 'target' && request.digit === 0) {
      const target = request.options.find(option => view.seats[option.seat].person === attacker);
      if (target) return {optionKey: target.key};
    }
    return agent.decide(request, view, signal);
  }};
}
