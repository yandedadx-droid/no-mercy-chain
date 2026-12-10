import { describe, expect, it } from 'vitest';
import { cardImageKey } from '../../src/engine/cards';
import { legalPlays } from '../../src/engine/play';
import { runGame, type Agent } from '../../src/engine';
import type { DecisionRequest } from '../../src/engine/decisions';
import type { PlayerView } from '../../src/engine/view';
import { table } from '../helpers/table';

function scriptedAgent(mainKey?: string, carryKey?: string, selectKeys: string[] = []): Agent {
  return {
    async decide(request: DecisionRequest, view: PlayerView) {
      if (request.type === 'respond') return { optionKey: 'take' };
      if (request.type === 'play') {
        const main = mainKey === undefined
          ? undefined
          : view.hand.find(card => cardImageKey(card) === mainKey);
        const carry = carryKey === undefined
          ? null
          : view.hand.find(card => cardImageKey(card) === carryKey) ?? null;
        const selected = request.options.find(option =>
          (main === undefined || option.cardId === main.id) &&
          (carry === null || option.carryId === carry.id),
        );
        return { optionKey: (selected ?? request.options[0]).key };
      }
      if (request.type === 'color') return { optionKey: 'B' };
      if (request.type === 'selectCards') {
        return {
          cardIds: request.candidates
            .filter(card => selectKeys.includes(cardImageKey(card)))
            .map(card => card.id),
        };
      }
      throw new Error(`Unexpected decision ${request.type}`);
    },
  };
}

describe('ordinary play and chain initiation', () => {
  it('§4/R-05 matches colour, number, symbol, and black carry choices', () => {
    const state = table([['r-counter', 'g3', 'b-ban', 'w-d6'], ['y1'], ['b1']], 'r2');
    const hand = state.seats[0].hand;
    const options = legalPlays(hand, 'R', 2);
    expect(options.some(option => cardImageKey(hand.find(card => card.id === option.cardId)!) === 'r-counter')).toBe(true);
    expect(options.some(option => cardImageKey(hand.find(card => card.id === option.cardId)!) === 'g3')).toBe(false);
    expect(options.filter(option => cardImageKey(hand.find(card => card.id === option.cardId)!) === 'w-d6')).toHaveLength(4);
    const carried = options.find(option => option.carryId !== null);
    expect(carried).toBeDefined();
    expect(carried!.preview).toContain('下家接下 6 张');
  });

  it('R-30 draws exactly one card and only offers plays involving that card', async () => {
    const state = table([['g1'], ['b1'], ['y1']], 'r2', ['r3']);
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [scriptedAgent(), scriptedAgent(), scriptedAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(events).toContain('drew');
    expect(events).toContain('cardPlayed');
    expect(events).not.toContain('passed');
  });

  it('R-11 reverses direction for the next seat', async () => {
    const state = table([['r-counter', 'g1'], ['b1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    await runGame(state, {
      agents: [scriptedAgent('r-counter'), scriptedAgent(), scriptedAgent()],
    });
    expect(state.direction).toBe(-1);
  });

  it('R-08 grants an extra play without adding a normal turn', async () => {
    const state = table([['r-dodge', 'r3'], ['b1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    const result = await runGame(state, {
      agents: [scriptedAgent('r-dodge'), scriptedAgent(), scriptedAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(result.reason).toBe('emptyHand');
    expect(result.normalTurns).toBe(1);
    expect(events.filter(type => type === 'turnStarted')).toHaveLength(1);
    expect(events.filter(type => type === 'cardPlayed')).toHaveLength(2);
  });

  it('§5/R-10 has the next player immediately take a plus chain', async () => {
    const state = table([['r-d2', 'g1'], ['b1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [scriptedAgent('r-d2'), scriptedAgent(), scriptedAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(state.seats[1].hand).toHaveLength(3);
    expect(events).toEqual(expect.arrayContaining(['chainStarted', 'drew', 'took']));
  });

  it('R-04 keeps a carried coloured discard ordinary and R-05 uses its colour/symbol', async () => {
    const state = table([['w-d6', 'g-discard', 'g3', 'b3'], ['b1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [scriptedAgent('w-d6', 'g-discard'), scriptedAgent(), scriptedAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(state.currentColor).toBe('G');
    expect(state.currentSymbol).toBe('discardAll');
    expect(state.seats[0].hand.map(cardImageKey)).toContain('g3');
    expect(events).not.toContain('discardedFromHand');
  });

  it('R-15 actively chooses a colour and discards the selected subset for black discard', async () => {
    const state = table([['w-discard', 'b3', 'b4', 'r3'], ['g1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [scriptedAgent('w-discard', undefined, ['b3']), scriptedAgent(), scriptedAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(state.currentColor).toBe('B');
    expect(state.seats[0].hand.map(cardImageKey)).toEqual(['b4', 'r3']);
    expect(events).toContain('discardedFromHand');
  });

  it('§4 actively discards all remaining cards of a coloured discard card colour', async () => {
    const state = table([['r-discard', 'r3', 'r4', 'b3'], ['g1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [scriptedAgent('r-discard'), scriptedAgent(), scriptedAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(state.seats[0].hand.map(cardImageKey)).toEqual(['b3']);
    expect(state.discardPile[state.discardPile.length - 1].kind).toBe('discardAll');
    expect(events).toContain('discardedFromHand');
  });
});
