import { expect, it } from 'vitest';
import { cardImageKey, runGame, type Agent } from '../../src/engine';
import { table } from '../helpers/table';

it.each([
  { second: 'b-counter', carry: null, takers: [1], nextSeat: 0 },
  { second: 'w-d6', carry: 'b-counter', takers: [1, 3], nextSeat: 2 },
])('R-08 / R-10 a bonus reverse uses the final direction and last taker ($takers)', async turn => {
  const actions: [string, string | null][] = [['w-d6', 'b-dodge'], [turn.second, turn.carry]];
  const hand = actions.flatMap(([main, carry]) => carry ? [main, carry] : [main]);
  const state = table([[...hand, 'g4'], ['y6'], ['b8'], ['g3']]);
  const actor: Agent = {
    async decide(request, view) {
      if (request.type === 'respond') return { optionKey: 'take' };
      if (request.type !== 'play' || !actions.length) throw new Error('Unexpected decision');
      const [mainKey, carryKey] = actions.shift()!;
      const main = view.hand.find(card => cardImageKey(card) === mainKey)!;
      const carry = view.hand.find(card => cardImageKey(card) === carryKey);
      const option = request.options.find(item => item.cardId === main.id && item.carryId === (carry?.id ?? null))!;
      return { optionKey: option.key };
    },
  };
  const takers: number[] = [];
  const turns: number[] = [];
  const controller = new AbortController();
  await expect(runGame(state, {
    agents: [actor, actor, actor, actor], signal: controller.signal,
    onEvent(event, snapshot) {
      if (event.type === 'took') takers.push(event.seat);
      if (event.type === 'turnStarted') {
        turns.push(event.seat);
        if (snapshot.normalTurns === 2) controller.abort();
      }
    },
  })).rejects.toMatchObject({ name: 'AbortError' });
  expect(takers).toEqual(turn.takers);
  expect(turns).toEqual([0, turn.nextSeat]);
  expect(state.direction).toBe(-1);
});

it.each([
  { name: 'keeps the matching draw when the hand has no play', reserve: 'y4', played: ['w-d6'], draws: 1 },
  { name: 'must play the matching card already in hand', reserve: 'b4', played: ['w-d6', 'b4'], draws: 0 },
])('R-08 / R-10 bonus step $name and advances past the last taker', async scenario => {
  const state = table([['w-d6', 'b-dodge', scenario.reserve, 'g4'], ['y6'], ['b8']], 'r2',
    ['r0', 'r1', 'r3', 'r4', 'r5', 'r6', 'b3']);
  const agent: Agent = {
    async decide(req) {
      if (req.type === 'respond') return { optionKey: 'take' };
      if (req.type !== 'play') throw new Error(req.type);
      return { optionKey: (req.options.find(option => option.carryId !== null) ?? req.options[0]).key };
    },
  };
  const turns: number[] = [];
  const played: string[] = [];
  let draws = 0;
  const result = await runGame(state, {
    agents: [agent, agent, agent],
    onEvent(e) {
      if (e.type === 'turnStarted') turns.push(e.seat);
      if (e.type === 'cardPlayed' && e.seat === 0) played.push(cardImageKey(e.card));
      if (e.type === 'drew' && e.seat === 0) draws += e.count;
    },
  });
  expect(turns).toEqual([0, 2]);
  expect(result.normalTurns).toBe(2);
  expect(played).toEqual(scenario.played);
  expect(draws).toBe(scenario.draws);
  if (scenario.draws) expect(state.seats[0].hand.map(cardImageKey)).toContain('b3');
});
