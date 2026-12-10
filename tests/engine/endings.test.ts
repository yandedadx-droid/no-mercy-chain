import { expect, it } from 'vitest';
import { runGame, type Agent, type GameEvent } from '../../src/engine';
import { table } from '../helpers/table';

const first: Agent = {
  async decide(request) {
    if ('options' in request) return { optionKey: request.options[0].key };
    return { cardIds: [] };
  },
};
const agents = [first, first, first];

it.each(['w-d10', 'r-counter', 'r-dodge'])('R-19 playing the final %s wins before its effect or next decision', async key => {
  const state = table([[key], ['y1'], ['b1']]);
  const events: string[] = [];
  const result = await runGame(state, { agents, onEvent(event) { events.push(event.type) } });
  expect(result).toEqual({ reason: 'emptyHand', winners: [0], normalTurns: 1 });
  expect(events).toEqual(['gameStarted', 'turnStarted', 'cardPlayed', 'gameOver']);
  expect(state.decisionCounter).toBe(1);
});

it('R-19 last survivor wins by person identity before another ordinary turn', async () => {
  const state = table([['r4'], ['y1'], ['b1']]);
  [state.seats[1].person, state.seats[2].person] = [2, 1];
  for (const seat of [0, 1]) {
    state.seats[seat].alive = false;
    state.drawPile.unshift(...state.seats[seat].hand.splice(0));
  }
  expect(await runGame(state, { agents })).toEqual({ reason: 'lastAlive', winners: [1], normalTurns: 0 });
});

it.each([
  { others: [['y1', 'y3'], ['b1', 'b3']], winners: [0] },
  { others: [['y1'], ['b1', 'b3']], winners: [0, 1] },
])('R-28 at turn 120 all players with the fewest cards win ($winners)', async ({ others, winners }) => {
  const state = table([['r3', 'g4'], ...others]);
  state.normalTurns = 119;
  const events: GameEvent[] = [];
  expect(await runGame(state, { agents, onEvent(event) { events.push(event) } }))
    .toEqual({ reason: 'turnCap', winners, normalTurns: 120 });
  expect(events.map(event => event.type)).toEqual(['gameStarted', 'turnStarted', 'cardPlayed', 'uno', 'gameOver']);
});

it('R-28 / R-08 finishes the extra play on turn 120 before scoring the cap', async () => {
  const state = table([['r-dodge', 'r5'], ['y1'], ['b1']]);
  state.normalTurns = 119;
  expect(await runGame(state, { agents })).toEqual({ reason: 'emptyHand', winners: [0], normalTurns: 120 });
});
