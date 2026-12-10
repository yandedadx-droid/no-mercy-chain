import { expect, it } from 'vitest';
import {
  assertInvariants, cardImageKey, eventForSeat, runGame, toPlayerView, type Agent, type GameEvent,
} from '../../src/engine';
import { table } from '../helpers/table';

it('R-05 / R-19 colorChosen snapshot shows the declared color and UNO precedes the attack', async () => {
  const state = table([['w-d6', 'y3'], ['g1'], ['b1']]);
  state.rules.turnCap = 1;
  const solo: Agent = {
    async decide(req) {
      if (req.type === 'respond') return { optionKey: 'take' };
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'color') return { optionKey: 'B' };
      throw new Error(req.type);
    },
  };
  const events: string[] = [];
  await runGame(state, {
    agents: [solo, solo, solo],
    onEvent(event, snapshot) {
      events.push(event.type);
      if (event.type === 'colorChosen') expect(toPlayerView(snapshot, 2).currentColor).toBe('B');
    },
  });
  expect(events.indexOf('uno')).toBeGreaterThan(events.indexOf('cardPlayed'));
  expect(events.indexOf('uno')).toBeLessThan(events.indexOf('chainStarted'));
});

it('R-29 / R-27 verdict flips are public and subsequent +2 draws private even across a reshuffle', async () => {
  const state = table([['w-verdict', 'b-d2', 'g3'], ['y5'], ['b1']], 'r2', ['w-deatheye', 'b3', 'g4']);

  state.seats[2].hand.push(...state.drawPile.splice(0, state.drawPile.length - 3));
  state.rules.turnCap = 1;
  const attacker: Agent = {
    async decide(req) {
      if (req.type === 'respond') return { optionKey: 'take' };
      if (req.type !== 'play') throw new Error(req.type);
      return { optionKey: req.options.find(option => option.carryId !== null)!.key };
    },
  };
  const received: GameEvent[] = [];
  await runGame(state, {
    agents: [attacker, attacker, attacker],
    onEvent(event, snapshot) {
      assertInvariants(snapshot);
      received.push(eventForSeat(event, 2));
      if (event.type === 'drew') {
        expect(eventForSeat(event, 1)).toMatchObject({ count: 2, privateTo: { seat: 1 } });
        expect(eventForSeat(event, 0)).not.toHaveProperty('privateTo');
      }
    },
  });
  expect(received.filter(e => e.type === 'flipped').map(e => cardImageKey(e.card))).toEqual(['w-deatheye', 'b3']);
  expect(received.filter(e => e.type === 'reshuffled')).toHaveLength(1);
  expect(received.find(e => e.type === 'drew')).toEqual({ type: 'drew', seat: 1, count: 2 });
  expect(received.find(e => e.type === 'took')).toEqual({ type: 'took', seat: 1, flipped: 2, drawn: 2, total: 4 });
  expect(state.seats[1].hand).toHaveLength(5);
});
