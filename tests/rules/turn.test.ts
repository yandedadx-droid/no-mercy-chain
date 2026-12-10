import { describe, expect, it } from 'vitest';
import { cardImageKey, runGame, type Agent, type DecisionRequest, type PlayerView } from '../../src/engine';
import { buildDeck } from '../../src/engine/cards';
import { legalPlays } from '../../src/engine/play';
import type { Card, Color } from '../../src/engine/types';
import { expectedPlays } from './options';
import { table } from '../helpers/table';

function keyCard(view: PlayerView, key: string): Card {
  const card = view.hand.find(item => cardImageKey(item) === key);
  if (!card) throw new Error(`fixture card ${key} is not in the hand`);
  return card;
}

function idleAgent(): Agent {
  return {
    async decide(request: DecisionRequest) {
      if ('options' in request) {
        return { optionKey: request.options[0].key };
      }
      if (request.type === 'selectCards') return { cardIds: [] };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
      if (request.type === 'duelPick') return { cardIds: [request.candidates[0].id] };
      throw new Error('unexpected decision request');
    },
  };
}

function playAgent(mainKey: string, carryKey: string | null = null, color: Color = 'B'): Agent {
  return {
    async decide(request: DecisionRequest, view: PlayerView) {
      if (request.type === 'play') {
        const main = keyCard(view, mainKey);
        const carry = carryKey === null ? null : keyCard(view, carryKey);
        const option = request.options.find(item => item.cardId === main.id && item.carryId === (carry?.id ?? null));
        if (!option) throw new Error(`missing play option for ${mainKey}/${carryKey ?? ''}`);
        return { optionKey: option.key };
      }
      if (request.type === 'color') return { optionKey: color };
      if (request.type === 'respond') return { optionKey: 'take' };
      if (request.type === 'selectCards') return { cardIds: [] };
      if ('options' in request) return { optionKey: request.options[0].key };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
      if (request.type === 'duelPick') return { cardIds: [request.candidates[0].id] };
      throw new Error('unexpected decision request');
    },
  };
}

describe('T-026 §4 ordinary play and R-05/R-30 option legality', () => {
  it('R-05 legalPlays agrees with an independent physical-card oracle for every compact-deck top card', () => {
    const hand = buildDeck('simple');
    const tops = hand.filter(card => card.color !== null);
    for (const top of tops) {
      const color = top.color!;
      const symbol = top.value ?? top.kind;
      const actual = legalPlays(hand, color, symbol).map(option => option.key).sort();
      const expected = expectedPlays(hand, color, symbol).sort();
      expect(actual, `top=${cardImageKey(top)}`).toEqual(expected);
    }
  });

  it('§4/R-05 a black card chooses a color, while a carried colored card supplies color and symbol', async () => {
    const single = table([['w-d6', 'r1'], ['g1'], ['y1']], 'r2');
    single.rules.turnCap = 1;
    await runGame(single, {
      agents: [playAgent('w-d6', null, 'Y'), idleAgent(), idleAgent()],
    });
    expect(single.currentColor).toBe('Y');
    expect(single.currentSymbol).toBe('wild6');

    const carried = table([['w-d6', 'g-discard', 'g3'], ['r1'], ['y1']], 'r2');
    carried.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(carried, {
      agents: [playAgent('w-d6', 'g-discard'), idleAgent(), idleAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(carried.currentColor).toBe('G');
    expect(carried.currentSymbol).toBe('discardAll');
    expect(events).not.toContain('discardedFromHand');
    expect(carried.seats[0].hand.map(cardImageKey)).toContain('g3');
  });

  it('R-30 cannot draw while an ordinary play is already available', async () => {
    const state = table([['g1', 'r3'], ['b1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const events: string[] = [];
    await runGame(state, {
      agents: [playAgent('r3'), idleAgent(), idleAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(events).not.toContain('drew');
    expect(events).toContain('cardPlayed');
  });

  it('R-30 after a compulsory draw offers only a play that contains the drawn card', async () => {
    const state = table([['g1'], ['b1'], ['y1']], 'r2', ['r3']);
    state.rules.turnCap = 1;
    let afterDrawOptions: string[] | undefined;
    const first: Agent = {
      async decide(request, view) {
        if (request.type !== 'play') return playAgent('r3').decide(request, view);
        if (!request.afterDraw) throw new Error('the hand should require a draw');
        afterDrawOptions = request.options.map(option => cardImageKey(view.hand.find(item => item.id === option.cardId)!));
        return { optionKey: request.options[0].key };
      },
    };
    const events: string[] = [];
    await runGame(state, {
      agents: [first, idleAgent(), idleAgent()],
      onEvent(event) { events.push(event.type); },
    });
    expect(afterDrawOptions).toEqual(['r3']);
    expect(events).toContain('drew');
    expect(events).toContain('cardPlayed');
  });
});

describe('T-026 §4/R-06/R-08/R-10/R-11 turn progression', () => {
  it.each([
    ['r-ban', false],
    ['w-verdict', true],
  ] as const)('R-06 %s starts a zero-total locked chain and removes additive responses', async (opening, choosesColor) => {
    const state = table([[opening, 'r1'], ['r-d2', 'g1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const responseKeys: string[] = [];
    const responder: Agent = {
      async decide(request, view) {
        if (request.type === 'respond') {
          responseKeys.push(...request.options.map(option => option.cardId === null
            ? option.key
            : cardImageKey(view.hand.find(card => card.id === option.cardId)!)));
          return { optionKey: 'take' };
        }
        return idleAgent().decide(request, view);
      },
    };
    const initiator = playAgent(opening, null, 'G');
    await runGame(state, { agents: [initiator, responder, idleAgent()] });
    expect(responseKeys).toContain('take');
    expect(responseKeys).not.toContain('r-d2');
    expect(state.chain).toBeNull();
    if (choosesColor) expect(state.currentColor).toBe('G');
  });

  it('R-08 an active dodge grants a bonus decision, but a card drawn during that bonus cannot be played immediately', async () => {
    const state = table([['r-dodge', 'g1'], ['b1'], ['y1']], 'r2', ['r4']);
    state.rules.turnCap = 1;
    const played: string[] = [];
    const events: string[] = [];
    await runGame(state, {
      agents: [playAgent('r-dodge'), idleAgent(), idleAgent()],
      onEvent(event) {
        events.push(event.type);
        if (event.type === 'cardPlayed' && event.seat === 0) played.push(cardImageKey(event.card));
      },
    });
    expect(played).toEqual(['r-dodge']);
    expect(events.filter(type => type === 'drew')).toHaveLength(1);
    expect(state.seats[0].hand.map(cardImageKey)).toContain('r4');
  });

  it('R-10 advances from the last chain taker rather than the chain initiator', async () => {
    const state = table([['r-d2', 'g1'], ['b1'], ['y1']], 'r2');
    state.rules.turnCap = 1;
    const turns: number[] = [];
    await runGame(state, {
      agents: [playAgent('r-d2'), idleAgent(), idleAgent()],
      onEvent(event) { if (event.type === 'turnStarted') turns.push(event.seat); },
    });
    expect(turns).toEqual([0]);
    expect(state.current).toBe(2);
  });

  it('R-11 with two surviving players still hands the reversed turn to the opponent', async () => {
    const state = table([['r-counter', 'g1'], ['r8'], ['y3']], 'r2');
    state.seats[2].alive = false;
    state.drawPile.unshift(...state.seats[2].hand.splice(0));
    const turns: number[] = [];
    const result = await runGame(state, {
      agents: [playAgent('r-counter'), idleAgent(), idleAgent()],
      onEvent(event) { if (event.type === 'turnStarted') turns.push(event.seat); },
    });
    expect(turns).toEqual([0, 1]);
    expect(state.direction).toBe(-1);
    expect(result.winners).toEqual([1]);
  });
});
