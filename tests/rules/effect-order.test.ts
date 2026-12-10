import { expect, it } from 'vitest';
import { legalPlays, runGame, type Agent, type GameEvent } from '../../src/engine';
import { table } from '../helpers/table';

it.each([
  { main: 'w-d6', carry: 'b-counter', order: ['directionChanged', 'chainStarted'], target: 2, total: 6 },
])('§4 resolves $main + $carry in number, black, colored, then penalty order', async scenario => {
  const state = table([[scenario.main, scenario.carry, 'r3', 'g4', 'g5', 'b1'], ['r4', 'y3'], ['y4', 'y6']]);
  const [main, carry] = state.seats[0].hand;
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  const agent: Agent = { async decide(req) {
    switch (req.type) {
      case 'play': return { optionKey: req.options.find(o => o.cardId === main.id && o.carryId === carry.id)!.key };
      case 'confirm': return { optionKey: 'yes' };
      case 'react': return { optionKey: 'pass' };
      case 'selectCards': return { cardIds: req.candidates.slice(0, req.reason === '死亡之眼' ? 5 : 2).map(c => c.id) };
      case 'orderCards': return { cardIds: req.cards.map(c => c.id) };
      case 'respond': return { optionKey: 'take' };
      default: throw new Error('Unexpected decision: ' + req.type);
    }
  } };
  const events: GameEvent[] = [];
  await runGame(state, { agents: [agent, agent, agent], onEvent(event) { events.push(event) } });
  const tracked = new Set(['shuffleDone', 'deathEyeUsed', 'lastStandDiscarded', 'directionChanged', 'chainStarted']);
  expect(events.filter(e => tracked.has(e.type)).map(e => e.type)).toEqual(scenario.order);
  if (scenario.target !== null) expect(events.find(e => e.type === 'chainStarted')?.chain)
    .toMatchObject({ initiator: 0, target: scenario.target, total: scenario.total });
});

it.each(['w-deatheye', 'w-laststand'] as const)('R-32 %s cannot be played with a carried card', legend => {
  const state = table([[legend, 'b-counter', 'r3'], ['r4', 'y3'], ['y4', 'y6']]);
  const main = state.seats[0].hand[0];
  const options = legalPlays(state.seats[0].hand, state.currentColor, state.currentSymbol);
  expect(options.some(option => option.cardId === main.id && option.carryId === null)).toBe(true);
  expect(options.some(option => option.cardId === main.id && option.carryId !== null)).toBe(false);
});

it('R-08/R-10 ordinary dodge bonus depends on whether the chain came back to its actor', async () => {
  for (const players of [3, 4, 5, 6]) {
    for (const reflected of [false, true]) {
      const hands = Array.from({ length: players }, (_, seat) => ['b' + (seat + 1)]);
      hands[0] = ['w-d6', 'r-dodge', 'r3', 'r7'];
      hands[1] = ['r-counter', 'b-counter', 'y4'];
      const state = table(hands);
      state.rules.turnCap = 1;
      const [black, dodge, bonus] = state.seats[0].hand;
      const nonFitting = state.seats[1].hand[1];
      let played = 0;
      const agent: Agent = { async decide(req) {
        if (req.type === 'respond') {
          expect(req.options.some(o => o.cardId === nonFitting.id)).toBe(false);
          const counter = req.options.find(o => o.cardId !== null);
          return { optionKey: reflected && req.seat === 1 ? counter!.key : 'take' };
        }
        if (req.type !== 'play') throw new Error('Unexpected decision: ' + req.type);
        const first = played++ === 0;
        const option = req.options.find(o => o.cardId === (first ? black.id : bonus.id) &&
          o.carryId === (first ? dodge.id : null));
        return { optionKey: option!.key };
      } };
      await runGame(state, { agents: state.seats.map(() => agent) });
      expect(played).toBe(reflected ? 1 : 2);
      expect(state.normalTurns).toBe(1);
      expect(state.current).toBe(reflected ? 1 : 2);
    }
  }
});

it('R-04/R-05/R-09/R-15 a black discard keeps only its selected extras for every carried face', async () => {
  for (const color of ['r', 'g', 'b', 'y']) {
    for (const face of ['-discard', '0', '7', '10']) {
      const state = table([['w-discard', color + face, color + '3', color + '4', 'r6'], ['b2'], ['y5']], 'g1');
      state.rules.firstRoundProtection = false;
      state.rules.turnCap = 1;
      const [black, carry, selected, spare, filler] = state.seats[0].hand;
      let confirmations = 0, selections = 0;
      const agent: Agent = { async decide(req) {
        if (req.type === 'play') return { optionKey: req.options.find(o => o.cardId === black.id && o.carryId === carry.id)!.key };
        if (req.type === 'confirm') { confirmations++; return { optionKey: 'no' }; }
        if (req.type !== 'selectCards') throw new Error('Unexpected decision: ' + req.type);
        const eligible = [selected, spare, filler].filter(c => c.color === carry.color);
        expect(req.candidates.map(c => c.id).sort()).toEqual(eligible.map(c => c.id).sort());
        expect([req.min, req.max]).toEqual([0, eligible.length]);
        selections++;
        return { cardIds: [selected.id] };
      } };
      const events: GameEvent[] = [];
      await runGame(state, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
      expect(confirmations).toBe(Number(face !== '-discard'));
      expect(selections).toBe(1);
      expect(events.some(e => e.type === 'numberActivated')).toBe(false);
      expect([state.currentColor, state.currentSymbol]).toEqual([carry.color, carry.value ?? carry.kind]);
      expect(state.seats[0].hand.map(c => c.id)).toEqual([spare.id, filler.id]);
    }
  }
});

it('R-11 reversal visits the next surviving seat in the new direction across all seat masks', async () => {
  for (const players of [3, 4, 5, 6]) {
    for (let mask = 1; mask < 2 ** (players - 1); mask++) {
      for (const direction of [1, -1] as const) {
        const hands = Array.from({ length: players }, (_, seat) => ['b' + seat]);
        hands[0] = ['r-counter', 'g7'];
        const state = table(hands);
        state.direction = direction;
        state.rules.turnCap = 1;
        const live: number[] = [];
        for (let seat = 1; seat < players; seat++) {
          if (mask & (1 << (seat - 1))) { live.push(seat); continue; }
          state.seats[seat].alive = false;
          state.drawPile.unshift(...state.seats[seat].hand.splice(0));
          state.eliminationOrder.push(seat);
          state.publicPool++;
          state.persons[seat].coins = 0;
        }
        state.killLine = Math.max(5, 20 - 5 * state.eliminationOrder.length);
        const agent: Agent = { async decide(req) {
          if (req.type !== 'play') throw new Error('Unexpected decision: ' + req.type);
          return { optionKey: req.options[0].key };
        } };
        await runGame(state, { agents: state.seats.map(() => agent) });
        expect(state.direction).toBe(-direction);
        expect(state.current).toBe(direction === 1 ? live.at(-1) : live[0]);
      }
    }
  }
});
