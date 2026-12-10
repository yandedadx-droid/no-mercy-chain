import { describe, expect, it } from 'vitest';
import { backTarget, responseOptions } from '../../src/engine/chain';
import { cardImageKey } from '../../src/engine/cards';
import { runGame, type Agent, type ChainPublic, type DecisionRequest, type PlayerView } from '../../src/engine';
import type { Card, GameState } from '../../src/engine/types';
import { expectedResponses } from './options';
import { table } from '../helpers/table';

function handCard(view: PlayerView, key: string): Card {
  const card = view.hand.find(item => cardImageKey(item) === key);
  if (!card) throw new Error(`fixture card ${key} is not in the hand`);
  return card;
}

function idle(): Agent {
  return {
    async decide(request: DecisionRequest) {
      if ('options' in request) return { optionKey: request.options[0].key };
      if (request.type === 'selectCards' || request.type === 'orderCards' || request.type === 'duelPick') {
        return { cardIds: [] };
      }
      throw new Error('unexpected decision request');
    },
  };
}

function responseAgent(mainKey: string, carryKey: string | null = null, discarded: string[] = []): Agent {
  return {
    async decide(request: DecisionRequest, view: PlayerView) {
      if (request.type === 'respond') {
        const main = handCard(view, mainKey);
        const carry = carryKey === null ? null : handCard(view, carryKey);
        const option = request.options.find(item => item.cardId === main.id && item.carryId === (carry?.id ?? null));
        if (!option) throw new Error(`missing response option for ${mainKey}/${carryKey ?? ''}`);
        return { optionKey: option.key };
      }
      if (request.type === 'selectCards') {
        return { cardIds: request.candidates.filter(card => discarded.includes(cardImageKey(card))).map(card => card.id) };
      }
      if (request.type === 'color') return { optionKey: 'G' };
      if ('options' in request) return { optionKey: request.options[0].key };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
      if (request.type === 'duelPick') return { cardIds: [request.candidates[0].id] };
      throw new Error('unexpected decision request');
    },
  };
}

function initiatingAgent(mainKey: string, color: 'R' | 'Y' | 'G' | 'B'): Agent {
  return {
    async decide(request: DecisionRequest, view: PlayerView) {
      if (request.type === 'play') {
        const main = handCard(view, mainKey);
        const option = request.options.find(item => item.cardId === main.id && item.carryId === null);
        if (!option) throw new Error(`missing opening play ${mainKey}`);
        return { optionKey: option.key };
      }
      if (request.type === 'color') return { optionKey: color };
      if (request.type === 'respond') return { optionKey: 'take' };
      if (request.type === 'selectCards') return { cardIds: [] };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
      if (request.type === 'duelPick') return { cardIds: [request.candidates[0].id] };
      if ('options' in request) return { optionKey: request.options[0].key };
      throw new Error('unexpected decision request');
    },
  };
}

function physicalResponseKeys(state: GameState, chain: ChainPublic): string[] {
  const hand = state.seats[chain.target].hand;
  return responseOptions(state, chain).map(option => {
    if (option.cardId === null) return 'take';
    const main = hand.find(card => card.id === option.cardId)!;
    const carry = option.carryId === null ? null : hand.find(card => card.id === option.carryId)!;
    return carry === null
      ? `respond:${main.id}`
      : `respond:${main.id}:${carry.id}`;
  });
}

describe('T-026 §5 and R-12/R-13/R-15 response legality', () => {
  it.each([false, true])('R-13/R-15 responseOptions matches the independent locked=%s oracle', locked => {
    const keys = ['r1', 'r-counter', 'r-ban', 'r-dodge', 'r-d2', 'r-d4', 'r-discard',
      'w-d6', 'w-d10', 'w-parry4', 'w-parry8', 'w-verdict', 'w-discard',
      'w-laststand', 'w-deatheye', 'b-dodge'];
    const state = table([['b1'], keys, ['y1']], 'r2');
    const chain: ChainPublic = {
      target: 1,
      deliverer: 0,
      initiator: 0,
      lastAdder: 0,
      total: 2,
      locked,
      verdictColor: null,
      protected: [],
      steps: [],
    };
    const actual = physicalResponseKeys(state, chain).sort();
    const expected = expectedResponses(state.seats[1].hand, state.currentColor, state.currentSymbol, locked, true).sort();
    expect(actual).toEqual(expected);
  });

  it('R-13 skips the target, dead seats, and protected seats while searching for a bounce recipient', () => {
    const state = table([['r1'], ['r2'], ['r3'], ['r4'], ['r5']], 'b1');
    state.direction = -1;
    const chain: ChainPublic = {
      target: 2,
      deliverer: 0,
      initiator: 4,
      lastAdder: null,
      total: 4,
      locked: true,
      verdictColor: null,
      protected: [1],
      steps: [],
    };
    state.seats[0].alive = false;
    expect(backTarget(state, chain)).toBe(3);
    state.seats[3].alive = false;
    expect(backTarget(state, chain)).toBe(4);
    state.seats[4].alive = false;
    expect(backTarget(state, chain)).toBeNull();
    expect(responseOptions(state, chain).map(option => option.key)).toEqual(['take']);
  });

  it('R-12 dodge protection does not block forward delivery, then a bounce searches past the protected seat', async () => {
    const state = table([['r-d2', 'g1'], ['r-dodge', 'g3'], ['r-counter', 'g2']], 'r2');
    state.rules.turnCap = 1;
    const transitions: { from: number; to: number; protected: number[] }[] = [];
    await runGame(state, {
      agents: [idle(), responseAgent('r-dodge'), responseAgent('r-counter')],
      onEvent(event, snapshot) {
        if (event.type === 'chainPassed' || event.type === 'chainBounced') {
          transitions.push({ from: event.from, to: event.to, protected: [...(snapshot.chain?.protected ?? [])] });
        }
      },
    });
    expect(transitions).toEqual([
      { from: 1, to: 2, protected: [1] },
      { from: 2, to: 0, protected: [1] },
    ]);
  });

  it('R-15 black discard in a chain must carry a colored function, then discards only chosen same-color cards', async () => {
    const state = table([['r-d2', 'g1'], ['w-discard', 'b-counter', 'b3', 'r1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [idle(), responseAgent('w-discard', 'b-counter', ['b3']), idle()],
      onEvent(event) { events.push(event.type); },
    });
    expect(state.seats[1].hand.map(cardImageKey)).toEqual(['r1']);
    expect(events).toContain('discardedFromHand');
    expect(state.discardPile.map(cardImageKey)).toContain('b3');
    expect(state.discardPile.at(-1)?.kind).toBe('counter');
  });

  it('R-16/R-27 first verdict locks the chain, rejects a second verdict, and flips in order to the declared color', async () => {
    const state = table([['w-verdict', 'g1'], ['w-verdict', 'r1'], ['b1']], 'r2', ['r3', 'g4']);
    state.rules.turnCap = 1;
    const secondVerdictOptions: string[] = [];
    const responder: Agent = {
      async decide(request, view) {
        if (request.type === 'respond') {
          secondVerdictOptions.push(...request.options.map(option => option.cardId === null
            ? option.key
            : cardImageKey(view.hand.find(card => card.id === option.cardId)!)));
          return { optionKey: 'take' };
        }
        if ('options' in request) return { optionKey: request.options[0].key };
        if (request.type === 'selectCards') return { cardIds: [] };
        if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
        if (request.type === 'duelPick') return { cardIds: [request.candidates[0].id] };
        throw new Error('unexpected decision request');
      },
    };
    const flips: string[] = [];
    const events: string[] = [];
    await runGame(state, {
      agents: [initiatingAgent('w-verdict', 'G'), responder, idle()],
      onEvent(event) {
        events.push(event.type);
        if (event.type === 'flipped') flips.push(cardImageKey(event.card));
      },
    });
    expect(secondVerdictOptions).not.toContain('w-verdict');
    expect(flips).toEqual(['r3', 'g4']);
    expect(events).toContain('chainLocked');
    expect(state.chain).toBeNull();
  });

  it('R-13 with no eligible bounce target omits both a held reverse and black-discard-with-reverse', () => {
    const state = table([['r1'], ['r-counter', 'w-discard', 'b-counter'], ['g1']], 'r2');
    const chain: ChainPublic = {
      target: 1,
      deliverer: 0,
      initiator: 0,
      lastAdder: 0,
      total: 4,
      locked: true,
      verdictColor: null,

      protected: [0, 2],
      steps: [],
    };
    expect(state.seats.every(seat => seat.alive)).toBe(true);
    expect(backTarget(state, chain)).toBeNull();
    const options = responseOptions(state, chain);
    expect(options.map(option => option.key)).toEqual(['take']);
  });
});
