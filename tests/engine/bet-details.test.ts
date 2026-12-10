import { expect, it } from 'vitest';
import { createHeuristicAgent } from '../../src/ai';
import { createGame, runGame, toPlayerView, type Agent, type GameEvent } from '../../src/engine';
import { beginCoinEvent, endCoinEvent, spendCoin } from '../../src/engine/coins';
import { GameRuntime } from '../../src/engine/runtime';
import { table } from '../helpers/table';

it('R-26 seed 836 refunds the waiting stake for event 4 before publishing the turn-12 victory', async () => {
  const seed = 836;
  const state = createGame({ seed, players: 4, humanSeat: null });
  const agents = state.persons.map((_, seat) => createHeuristicAgent({
    seed: ((seed ^ 0xa5a5a5a5) + seat * 0x9e3779b9) >>> 0,
  }));
  const events: GameEvent[] = [];
  const statuses: string[] = [];
  const result = await runGame(state, { agents, onEvent(event, snapshot) {
    events.push(event);
    const view = toPlayerView(snapshot, null);
    const statusesAtEvent = view.bets.map(bet => [bet.person, bet.eventId, bet.status].join('/')).join(',');
    if (statuses.at(-1) !== statusesAtEvent) statuses.push(statusesAtEvent);
    const coins = snapshot.persons.reduce((sum,p) => sum + p.coins + Number(p.bet !== null),
      snapshot.publicPool + snapshot.evilPot);
    expect(coins).toBe(4);
  } });
  expect(result).toEqual({ reason: 'emptyHand', winners: [0], normalTurns: 12 });
  expect(state.eventCounter).toBe(3);
  expect(state.persons[3]).toMatchObject({ bet: null, coins: 1 });
  expect(statuses).toEqual(['', '0/2/waiting', '0/2/attached', '0/2/settled',
    '0/2/settled,3/4/waiting', '0/2/settled,3/4/void']);
  expect(events.at(-2)).toMatchObject({
    type: 'coinMoved', from: 'stake', to: 3, amount: 1,
    settlement: { person: 3, eventId: 4, status: 'void', outcome: 'void',
      principalReturned: 1, potShare: 0, estateShare: 0 },
  });
  expect(events.at(-1)?.type).toBe('gameOver');
});

it('R-26 one allocation gives bettors their actual shares from each source in placement order', async () => {
  const state = table([['r1'], ['y2'], ['g3'], ['b1']]);
  const events: GameEvent[] = [];
  const runtime = new GameRuntime(state, { agents: [], onEvent(event) { events.push(event); } });
  state.evilPot = 3;
  state.persons[1].coins = 3;
  for (const seat of [3,2,1]) await spendCoin(runtime, seat, 'malice');
  await beginCoinEvent(runtime, 'chain');
  state.seats[1].alive = false;
  state.eliminationOrder.push(1);
  await endCoinEvent(runtime);
  const breakdown = events.filter(e => e.type === 'betResolved').map(e => e.settlement);
  const common = { eventId: 1, status: 'settled' };
  expect(breakdown).toEqual([
    { ...common, person: 3, outcome: 'hit', principalReturned: 1, potShare: 2, estateShare: 1 },
    { ...common, person: 2, outcome: 'hit', principalReturned: 1, potShare: 1, estateShare: 1 },
    { ...common, person: 1, outcome: 'dead', principalReturned: 0, potShare: 0, estateShare: 0 },
  ]);
  expect(state.persons.map(p => p.coins)).toEqual([1,0,3,4]);
  for (const observer of [null,0,1,2,3]) expect(toPlayerView(state, observer).bets).toEqual(breakdown);
});

it('R-19/R-26 a last-survivor ending refunds a future stake before allocating the deceased bettor’s estate', async () => {
  const state = table([['r-d4','b1'], ['y1'], ['g3']]);
  state.seats[2].alive = false;
  state.killLine = 5;
  state.rules.betPlus3 = true;
  const rt = new GameRuntime(state, { agents: [] });
  await spendCoin(rt, 0, 'malice');
  const events: GameEvent[] = [];
  const agent: Agent = {
    async decide(req) {
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type !== 'respond') throw Error(req.type);
      return req.coinActions.includes('malice') ? { coin: 'malice' } : { optionKey: 'take' };
    },
  };
  await runGame(state, { agents: state.persons.map(() => agent), onEvent(event) { events.push(event); } });
  expect(state.result).toMatchObject({ reason: 'lastAlive', winners: [0] });
  expect(events.filter(e => e.type === 'coinMoved' && e.settlement)).toMatchObject([{
    from: 'stake', to: 1, amount: 1, settlement: { person: 1, eventId: 2, status: 'void', principalReturned: 1 },
  }]);
  expect(events.filter(e => e.type === 'betResolved')).toMatchObject([{
    seat: 0, eventId: 1, outcome: 'hit', settlement: { principalReturned: 1, estateShare: 1 },
  }]);
  expect(state.persons.map(p => p.coins)).toEqual([2,0,1]);
});
