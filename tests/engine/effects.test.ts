import { expect, it } from 'vitest';
import { cardImageKey, runGame, type Agent, type ChainPublic, type GameEvent } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { table } from '../helpers/table';

function play(main: string, carry: string | null = null, discard: string[] = []): Agent {
  return {
    async decide(request, view) {
      if (request.type === 'confirm') return { optionKey: 'no' };
      if (request.type === 'respond') return { optionKey: 'take' };
      if (request.type === 'color') return { optionKey: 'G' };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(c => c.id) };
      if (request.type === 'selectCards') {
        if (request.min > 0) return { cardIds: request.candidates.slice(-request.min).map(c => c.id) };
        return { cardIds: request.candidates.filter(card => discard.includes(cardImageKey(card))).map(c => c.id) };
      }
      if (request.type !== 'play') throw new Error(request.type);
      const cardId = view.hand.find(c => cardImageKey(c) === main)?.id;
      const carryId = carry && view.hand.find(c => cardImageKey(c) === carry)?.id;
      return { optionKey: request.options.find(o => o.cardId === cardId && o.carryId === carryId)!.key };
    },
  };
}

it('R-31 excludes a response that shares neither colour nor symbol', () => {
  const state = table([['r1'], ['r-d2', 'g-counter', 'b-dodge'], ['y1']], 'r-counter');
  const chain: ChainPublic = { target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 0,
    locked: false, verdictColor: null, protected: [], steps: [] };
  const [, greenCounter, nonFitting] = state.seats[1].hand;
  const keys = responseOptions(state, chain).map(option => option.key);
  expect(keys).toContain('respond:' + greenCounter.id);
  expect(keys).not.toContain('respond:' + nonFitting.id);
});

it('R-05 the next player can only follow the declared color or use a black card', async () => {
  const state = table([['w-deatheye', 'r3'], ['g5', 'b5', 'b-ban', 'w-d6'], ['y1']]);
  const controller = new AbortController();
  const options: string[] = [];
  const observer: Agent = {
    async decide(req, view) {
      if (req.type !== 'play') throw new Error(req.type);
      for (const item of req.options) {
        if (item.carryId === null) options.push(cardImageKey(view.hand.find(c => c.id === item.cardId)!));
      }
      controller.abort();
      return { optionKey: req.options[0].key };
    },
  };
  await expect(runGame(state, { agents: [play('w-deatheye'), observer, observer], signal: controller.signal }))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(options).toEqual(['g5', 'w-d6']);
});

it.each([0, 7, 10])('R-09 carried %i sets its number even with first-round protection off', async value => {
  const state = table([['w-discard', `g${value}`, 'b1'], ['y1'], ['r1']]);
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  const agent = play('w-discard', `g${value}`);
  const events: string[] = [];
  await runGame(state, { agents: [agent, agent, agent], onEvent(event) { events.push(event.type) } });
  expect([state.currentColor, state.currentSymbol, cardImageKey(state.discardPile.at(-1)!)]).toEqual(['G', value, `g${value}`]);
  expect(events).toEqual(['gameStarted', 'turnStarted', 'cardPlayed', 'uno', 'gameOver']);
});

it('R-15 / R-19 clearing the hand with black discard stops the carried attack', async () => {
  const state = table([['w-discard', 'g-d4', 'g2'], ['y1'], ['b1']]);
  const agent = play('w-discard', 'g-d4', ['g2']);
  const events: string[] = [];
  const result = await runGame(state, { agents: [agent, agent, agent], onEvent(event) { events.push(event.type) } });
  expect(result.reason).toBe('emptyHand');
  expect(events).toEqual(['gameStarted', 'turnStarted', 'cardPlayed', 'uno', 'discardedFromHand', 'gameOver']);
  expect(cardImageKey(state.discardPile.at(-1)!)).toBe('g-d4');
});

it.each([
  ['r-d2', null, 2], ['r-d4', null, 4], ['w-d6', 'g-d2', 8], ['w-d10', null, 10],
  ['w-parry4', 'g-d4', 8], ['w-parry8', 'g-d4', 12],
] as const)('§4 / R-10 %s carrying %s passes the summed penalty %i to the next seat', async (main, carry, total) => {
  const hand = carry ? [main, carry, 'y3'] : [main, 'y3'];
  const state = table([hand, ['g1'], ['b1']]);
  state.rules.turnCap = 1;
  const agent = play(main, carry);
  const events: GameEvent[] = [];
  await runGame(state, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  expect(events.find(e => e.type === 'chainStarted')?.chain).toMatchObject({ target: 1, lastAdder: 0, total });
  expect(events.find(e => e.type === 'took')).toEqual({ type: 'took', seat: 1, drawn: total, flipped: 0, total });
  expect(state.current).toBe(2);
});

it('R-06 / R-10 a ban locks a zero-total chain and skips the recipient', async () => {
  const state = table([['r-ban', 'b4'], ['g1'], ['r3']]);
  const started: number[] = [];
  const events: GameEvent[] = [];
  await runGame(state, {
    agents: [play('r-ban'), play('g1'), play('r3')],
    onEvent(e) {
      events.push(e);
      if (e.type === 'turnStarted') started.push(e.seat);
    },
  });
  expect(started).toEqual([0, 2]);
  expect(events.find(e => e.type === 'chainStarted')?.chain).toMatchObject({ locked: true, total: 0, lastAdder: null });
  expect(events.find(e => e.type === 'took')).toEqual({ type: 'took', seat: 1, drawn: 0, flipped: 0, total: 0 });
  expect(state.seats[1].hand.map(cardImageKey)).toEqual(['g1']);
});

it('R-11 among two surviving players a reverse hands the next turn to the opponent', async () => {
  const state = table([['r-counter', 'g4'], ['r8'], ['y3']]);
  state.seats[2].alive = false;
  state.drawPile.unshift(...state.seats[2].hand.splice(0));
  const turns: number[] = [];
  const result = await runGame(state, {
    agents: [play('r-counter'), play('r8'), play('y3')],
    onEvent(e) { if (e.type === 'turnStarted') turns.push(e.seat) },
  });
  expect(turns).toEqual([0, 1]);
  expect(state.direction).toBe(-1);
  expect(result.winners).toEqual([1]);
});
