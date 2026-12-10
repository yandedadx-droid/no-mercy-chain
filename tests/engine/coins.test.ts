import { expect, it } from 'vitest';
import { assertInvariants, runGame, type Agent, type GameEvent } from '../../src/engine';
import { beginCoinEvent, endCoinEvent, spendCoin } from '../../src/engine/coins';
import { GameRuntime } from '../../src/engine/runtime';
import { receivePacket } from '../../src/engine/kill';
import { table } from '../helpers/table';

it('R-25 polls in seat order and refreshes the hit player’s response after mercy', async () => {
  const state = table([['r-d2', 'r1'], ['g3'], ['y4']], 'r2', ['b-dodge']);
  state.rules.turnCap = 1;
  const original = [...state.seats[1].hand];
  const polls: number[] = [];
  let responses = 0;
  const events: GameEvent[] = [];
  const agent: Agent = {
    pollCoin(view) { polls.push(view.seat!); return null },
    async decide(req, view) {
      if (req.type === 'respond') {
        expect(req.seat).toBe(1);
        if (++responses === 1) {
          expect(req.coinActions).toContain('mercy');
          expect(req.options.map(o => o.key)).toEqual(['take']);
          return { coin: 'mercy' };
        }
        expect(req.options.length).toBeGreaterThan(1);
        expect(req.coinActions).toEqual([]);
        expect(view.hand.length).toBe(10);
        expect(state.drawPile.slice(0, original.length)).toEqual(original);
        return { optionKey: 'take' };
      }
      if (req.type !== 'play') throw Error(req.type);
      return { optionKey: req.options[0].key };
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(e, s) {
    assertInvariants(s); events.push(e);
  } });
  expect(events).toContainEqual({ type: 'took', seat: 1, flipped: 0, drawn: 2, total: 2 });
  expect(polls).toEqual(Array.from({ length: 12 }, (_, i) => i % 3));
  expect(state.publicPool).toBe(1);
});

it('R-26 attaches earlier bets, adds three per bet, and keeps a mid-chain bet for the next event', async () => {
  const state = table([['r-d2', 'b1'], ['g3'], ['y1']]);
  state.rules.turnCap = 1;
  state.rules.betPlus3 = true;
  const events: GameEvent[] = [];
  const agent: Agent = {
    pollCoin(view) {
      const seat = view.seat!;
      return view.seats[seat].coins && (seat !== 1 || view.chain) ? 'malice' : null;
    },
    async decide(req) {
      if (req.type === 'respond') return { optionKey: 'take' };
      if (req.type === 'play') return { optionKey: req.options[0].key };
      throw Error(req.type);
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  expect(events.find(e => e.type === 'chainStarted')?.chain.total).toBe(8);
  expect(events).toContainEqual({ type: 'betPlaced', seat: 1, eventId: 2 });
  expect(events).not.toContainEqual({ type: 'betAttached', seat: 1, eventId: 2 });
  expect(state.persons.map(p => p.bet)).toEqual([null, null, null]);
  expect(state.persons[1].coins).toBe(1);
  expect(state.evilPot).toBe(2);
});

it('§6/R-26 refunds stakes, then splits pot 3 and estate 2 in placement order', async () => {
  const state = table([['r-d2', 'b1'], ['y1'], ['g3'], ['r5']]);
  state.rules.turnCap = 1;
  state.killLine = 5;
  state.rules.betPlus3 = true;
  state.evilPot = 3;
  state.publicPool = 1;

  state.persons[1].coins = 3;
  const order = [3, 2, 1];
  const events: GameEvent[] = [];
  const agent: Agent = {
    pollCoin(view) {
      if (view.seat === order[0]) { order.shift(); return 'malice' }
      return null;
    },
    async decide(req) {
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'respond') return { optionKey: 'take' };
      throw Error(req.type);
    },
  };

  const runtime = new GameRuntime(state, { agents: [] });
  await spendCoin(runtime, order.shift()!, 'malice');
  await runGame(state, { agents: state.seats.map(() => agent), onEvent(e) { events.push(e) } });
  expect(state.persons.map(p => p.coins)).toEqual([2, 0, 3, 4]);
  expect(state.publicPool).toBe(1);
  expect(state.evilPot).toBe(0);
  const moves = events.filter(e => e.type === 'coinMoved');
  expect(moves.filter(m => ['payout', 'inherit'].includes(m.reason!)).map(m => m.to)).toEqual([3, 2, 3, 2, 3]);
  expect(moves.findIndex(m => m.reason === 'reward')).toBeLessThan(moves.findIndex(m => m.reason === 'deadStake'));
});

it('R-26 a duel with no surviving winning bet gives the estate to the duel winner and preserves the pot', async () => {
  const state = table([['b1'], ['y1'], ['g3']]);
  const runtime = new GameRuntime(state, { agents: [] });
  state.evilPot = 1;
  state.persons[2].coins = 0;
  await beginCoinEvent(runtime, 'duel');
  const packet = state.drawPile.splice(-20);
  state.pendingCards.push(...packet);
  await receivePacket(runtime, { target: 1, initiator: 0, lastAdder: null }, packet);
  await endCoinEvent(runtime, 0);
  expect(state.persons.map(p => p.coins)).toEqual([2, 0, 0]);
  expect([state.publicPool, state.evilPot]).toEqual([0, 1]);
});

it('R-25/§8 redraws only available cards and cannot stake twice even with coins left', async () => {
  const state = table([['r1'], ['y1'], ['g3']]);
  state.seats[1].hand.push(...state.drawPile.splice(0));
  state.persons[0].coins = 3;
  state.persons[1].coins = state.persons[2].coins = 0;
  const rt = new GameRuntime(state, { agents: [], onEvent(_, s) { assertInvariants(s) } });
  await spendCoin(rt, 0, 'malice');
  await expect(spendCoin(rt, 0, 'malice')).rejects.toThrow(/不可用/);
  await spendCoin(rt, 0, 'mercy');
  expect(state.seats[0].hand.length).toBe(1);
  expect(state.publicPool).toBe(1);
});

it('R-25/R-18 blocks redraw at a kill moment and rechecks the save after betting the last coin', async () => {
  const state = table([['r-d4', 'r5'], ['w-laststand', 'y1'], ['b1']]);
  state.rules.turnCap = 1;
  state.rules.betPlus3 = true;
  state.killLine = 5;
  const events: GameEvent[] = [];
  const agent: Agent = {
    pollCoin(view) { return view.seat === 2 && view.seats[2].coins ? 'malice' : null },
    async decide(req, view) {
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'respond') return { optionKey: 'take' };
      if (req.type !== 'save') throw Error(req.type);
      expect(req.coinActions).not.toContain('mercy');
      expect(view.coinActions).toEqual(req.coinActions);
      if (req.seat === 1) return { optionKey: 'lastStand' };
      expect(req.options.map(o => o.key)).toEqual(['mercy']);
      return { coin: 'malice' };
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  expect(state.seats[0].alive).toBe(false);
  expect(state.publicPool).toBe(1);
  expect(events).toContainEqual({ type: 'betResolved', seat: 0, eventId: 2, outcome: 'dead',
    settlement: { person: 0, eventId: 2, status: 'settled', outcome: 'dead', principalReturned: 0, potShare: 0, estateShare: 0 } });
  expect(events).toContainEqual({ type: 'betResolved', seat: 2, eventId: 1, outcome: 'hit',
    settlement: { person: 2, eventId: 1, status: 'settled', outcome: 'hit', principalReturned: 1, potShare: 0, estateShare: 0 } });
});

it('R-20/R-25 preserves the selected return packet across mercy while ordering death eye cards', async () => {
  const state = table([['w-deatheye', 'r1'], ['b1'], ['g3']]);
  state.rules.turnCap = 1;
  let ordered: readonly number[] = [];
  const agent: Agent = {
    async decide(req) {
      switch (req.type) {
        case 'play': case 'color': return { optionKey: req.options[0].key };
        case 'selectCards': return { cardIds: req.candidates.slice(0, req.max).map(c => c.id) };
        case 'orderCards': {
          const ids = req.cards.map(c => c.id);
          if (req.coinActions.includes('mercy')) {
            ordered = ids;
            return { coin: 'mercy' };
          }
          expect(ids).toEqual(ordered);
          return { cardIds: ids };
        }
        default: throw Error(req.type);
      }
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(_, s) { assertInvariants(s) } });
  expect(ordered.length).toBe(5);
  expect(state.drawPile.slice(-5).reverse().map(c => c.id)).toEqual(ordered);
  expect(state.seats[0].hand).toHaveLength(10);
});

it('R-25/R-30 mercy after a compulsory draw cannot grant a second draw or an unrelated play', async () => {
  const state = table([['g1'], ['b1'], ['y1']], 'r2', ['r1', 'r3']);
  state.rules.turnCap = 1;
  const events: GameEvent[] = [];
  const agent: Agent = {
    async decide(req) {
      if (req.type !== 'play') throw Error(req.type);
      if (req.afterDraw) return { coin: 'mercy' };
      return { optionKey: req.options[0].key };
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  expect(events.filter(e => e.type === 'cardPlayed')).toHaveLength(0);
  expect(events.filter(e => e.type === 'drew').map(e => e.count)).toEqual([1, 10]);
  expect(events).toContainEqual({ type: 'passed', seat: 0 });
});

it('R-25 polls from the current seat and reissues play with only new hand options', async () => {
  const state = table([['g1'], ['y1'], ['r1']], 'r2', ['r3']);
  state.current = 2;
  state.rules.turnCap = 1;
  const oldId = state.seats[2].hand[0].id;
  const polls: number[] = [];
  const options: number[][] = [];
  const agent: Agent = {
    pollCoin(view) { polls.push(view.seat!); return null },
    async decide(req, view) {
      if (req.type !== 'play') throw Error(req.type);
      options.push(req.options.map(o => o.cardId));
      if (req.coinActions.includes('mercy')) return { coin: 'mercy' };
      const card = view.hand.find(c => c.kind === 'num' && c.color === 'R')!;
      return { optionKey: req.options.find(o => o.cardId === card.id)!.key };
    },
  };
  await runGame(state, { agents: [agent, agent, agent] });
  expect(options).toHaveLength(2);
  expect(options[0]).toEqual([oldId]);
  expect(options[1]).not.toContain(oldId);
  expect(polls).toEqual([2, 0, 1, 2, 0, 1, 2, 0, 1]);
});

it('R-25/R-30 if mercy draws the compulsory card back, only plays involving it survive', async () => {
  const state = table([['g1'], ['b1'], ['y1']], 'r2', ['r1']);
  const drawn = state.drawPile.pop()!;
  state.seats[1].hand.push(...state.drawPile.splice(0));
  state.drawPile.push(drawn);
  state.rules.turnCap = 1;
  let requests = 0;
  const agent: Agent = {
    async decide(req) {
      if (req.type !== 'play') throw Error(req.type);
      requests++;
      expect(req.afterDraw).toBe(true);
      expect(req.options.map(o => o.cardId)).toEqual([drawn.id]);
      return req.coinActions.includes('mercy') ? { coin: 'mercy' } : { optionKey: req.options[0].key };
    },
  };
  await runGame(state, { agents: [agent, agent, agent] });
  expect(requests).toBe(2);
  expect(state.discardPile.at(-1)).toBe(drawn);
});

it('R-26 a bet placed during chain one attaches and settles exactly once on chain two', async () => {
  const state = table([['r-d2', 'r1'], ['y1'], ['g-d2', 'b1']]);
  state.rules.turnCap = 2;
  state.rules.betPlus3 = true;
  const events: GameEvent[] = [];
  const agent: Agent = {
    pollCoin(view) {
      return view.seat === 1 && view.chain && view.coinActions.includes('malice') ? 'malice' : null;
    },
    async decide(req) {
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'respond') return { optionKey: 'take' };
      throw Error(req.type);
    },
  };
  await runGame(state, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  expect(events.filter(e => e.type === 'chainStarted').map(e => e.chain.total)).toEqual([2, 5]);
  expect(events.filter(e => e.type === 'betAttached')).toEqual([{ type: 'betAttached', eventId: 2, seat: 1 }]);
  expect(events.filter(e => e.type === 'betResolved')).toEqual([{ type: 'betResolved', eventId: 2, seat: 1, outcome: 'miss',
    settlement: { person: 1, eventId: 2, status: 'settled', outcome: 'miss', principalReturned: 0, potShare: 0, estateShare: 0 } }]);
});
