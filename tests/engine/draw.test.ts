import { describe, expect, it } from 'vitest';
import { cardImageKey, legalPlays, runGame } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import type { Agent, ChainPublic, GameEvent, GameState } from '../../src/engine';
import { table } from '../helpers/table';

function agentFor(color = 'B', preferCarry = true): Agent {
  return {
    async decide(request) {
      if (request.type === 'color') return { optionKey: color };
      if (request.type === 'selectCards') return { cardIds: request.candidates.slice(0, request.min).map(card => card.id) };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
      if ('options' in request) {
        const option = request.type === 'play' && preferCarry
          ? request.options.find(candidate => candidate.carryId !== null) ?? request.options[0]
          : request.options[0];
        return { optionKey: option.key };
      }
      return { cardIds: [] };
    },
  };
}

function allAgents(color = 'B'): readonly Agent[] {
  const agent = agentFor(color);
  return [agent, agent, agent];
}

function keepOnlyTopDrawCards(state: GameState, count: number, storageSeat = 2): void {
  const split = Math.max(0, state.drawPile.length - count);
  state.seats[storageSeat].hand.push(...state.drawPile.splice(0, split));
}

function cardsFor(events: readonly GameEvent[], type: 'flipped' | 'drew' | 'took') {
  return events.filter((event) => event.type === type);
}

describe('R-30 draw-then-play and R-27 exhausted piles', () => {
  it('R-31 excludes a non-fitting chain response before R-30 drawing', () => {
    const state = table([['r1'], ['r-d2', 'g-counter', 'b-dodge'], ['y1']], 'r-counter');
    const chain: ChainPublic = { target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 0,
      locked: false, verdictColor: null, protected: [], steps: [] };
    const [, greenCounter, nonFitting] = state.seats[1].hand;
    const keys = responseOptions(state, chain).map(option => option.key);
    expect(keys).toContain('respond:' + greenCounter.id);
    expect(keys).not.toContain('respond:' + nonFitting.id);
  });

  it('R-30 must play an already playable card and cannot choose to draw', async () => {
    const state = table([['r3'], ['b1'], ['y1']], 'r2');
    const requests: string[] = [];
    const agent: Agent = {
      async decide(request) {
        requests.push(request.type);
        if (request.type === 'play') return { optionKey: request.options[0].key };
        if ('options' in request) return { optionKey: request.options[0].key };
        return { cardIds: [] };
      },
    };
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: [agent, agent, agent],
      onEvent: (event) => { events.push(event); },
    });

    expect(requests[0]).toBe('play');
    expect(events.some(event => event.type === 'drew')).toBe(false);
    expect(events.some(event => event.type === 'cardPlayed' && cardImageKey(event.card) === 'r3')).toBe(true);
    expect(result.reason).toBe('emptyHand');
  });

  it('R-30 draws one matching coloured card and requires that drawn card to be played', async () => {
    const state = table([['g1'], ['b1'], ['y1']], 'r2', ['r3']);
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: allAgents(),
      onEvent: (event) => { events.push(event); },
    });

    expect(events).toContainEqual(expect.objectContaining({ type: 'drew', seat: 0, count: 1 }));
    expect(events.some(event => event.type === 'cardPlayed' && cardImageKey(event.card) === 'r3')).toBe(true);
    expect(events.some(event => event.type === 'passed')).toBe(false);
    expect(result.reason).toBe('emptyHand');
  });

  it('R-30 draws a black card and allows it to carry an existing coloured card', async () => {
    const state = table([['g1'], ['b1'], ['y1']], 'r2', ['w-d6']);
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: allAgents(),
      onEvent: (event) => { events.push(event); },
    });

    const played = events.find(event => event.type === 'cardPlayed');
    expect(played?.type).toBe('cardPlayed');
    if (played?.type === 'cardPlayed') {
      expect(cardImageKey(played.card)).toBe('w-d6');
      expect(played.carry && cardImageKey(played.carry)).toBe('g1');
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'drew', seat: 0, count: 1 }));
    expect(result.reason).toBe('emptyHand');
  });

  it('R-30 restricts a pre-existing black card to carrying the newly drawn coloured card', () => {
    const state = table([['w-d6'], ['b1'], ['y1']], 'r2', ['g1']);
    const drawn = state.drawPile.pop();
    if (!drawn) throw new Error('draw fixture is empty');
    state.seats[0].hand.push(drawn);
    const options = legalPlays(state.seats[0].hand, state.currentColor, state.currentSymbol, drawn.id);

    expect(options).toHaveLength(1);
    expect(cardImageKey(state.seats[0].hand.find(card => card.id === options[0].cardId)!)).toBe('w-d6');
    expect(options[0].carryId).toBe(drawn.id);
    expect(cardImageKey(drawn)).toBe('g1');
  });

  it('R-30 passes after drawing a card that still cannot be played', async () => {
    const state = table([['g1'], ['b1'], ['y1']], 'r2', ['y3']);
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: allAgents(),
      onEvent: (event) => { events.push(event); },
    });

    expect(events).toContainEqual(expect.objectContaining({ type: 'drew', seat: 0, count: 1 }));
    expect(events).toContainEqual({ type: 'passed', seat: 0 });
    expect(events.some(event => event.type === 'cardPlayed')).toBe(false);
    expect(result.reason).toBe('turnCap');
  });

  it('R-27 draws only the available card when discard recycling is still insufficient', async () => {
    const state = table([['r-d4', 'g1'], ['b1'], ['y1']], 'r2');

    state.seats[2].hand.push(...state.drawPile.splice(0));
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: allAgents(),
      onEvent: (event) => { events.push(event); },
    });

    expect(events).toContainEqual(expect.objectContaining({ type: 'reshuffled', count: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'drew', seat: 1, count: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'took', seat: 1, drawn: 1, total: 1 }));
    expect(state.seats[1].hand).toHaveLength(2);
    expect(state.discardPile.at(-1) && cardImageKey(state.discardPile.at(-1)!)).toBe('r-d4');
    expect(result.reason).toBe('turnCap');
  });

  it('R-16/R-27 stops a verdict flip when the requested colour is exhausted', async () => {
    const state = table([['w-verdict', 'g1'], ['b1'], ['y1']], 'r2', ['g3', 'y3']);
    keepOnlyTopDrawCards(state, 2);
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: [agentFor('B', false), agentFor('B', false), agentFor('B', false)],
      onEvent: (event) => { events.push(event); },
    });

    const flips = cardsFor(events, 'flipped');
    expect(flips).toHaveLength(3);
    expect(cardsFor(events, 'drew')).toHaveLength(0);
    expect(events).toContainEqual(expect.objectContaining({ type: 'took', seat: 1, flipped: 3, drawn: 0, total: 3 }));
    expect(result.reason).toBe('turnCap');
  });

  it('R-06 zero-add verdict gives every flipped card to its target', async () => {
    const state = table([['w-verdict', 'g1'], ['y1'], ['r1']], 'r2', ['g3', 'b3']);
    keepOnlyTopDrawCards(state, 2);
    state.rules.turnCap = 1;
    const events: GameEvent[] = [];
    const result = await runGame(state, {
      agents: [agentFor('B', false), agentFor('B', false), agentFor('B', false)],
      onEvent: (event) => { events.push(event); },
    });

    const flips = events.filter((event): event is Extract<GameEvent, { type: 'flipped' }> => event.type === 'flipped');
    expect(flips.map(event => cardImageKey(event.card))).toEqual(['g3', 'b3']);
    expect(cardsFor(events, 'drew')).toHaveLength(0);
    expect(events).toContainEqual(expect.objectContaining({ type: 'took', seat: 1, flipped: 2, drawn: 0, total: 2 }));
    const targetIds = new Set(state.seats[1].hand.map(card => card.id));
    expect(flips.every(event => targetIds.has(event.card.id))).toBe(true);
    expect(result.reason).toBe('turnCap');
  });
});
