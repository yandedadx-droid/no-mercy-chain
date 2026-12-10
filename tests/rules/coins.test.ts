import { describe, expect, it } from 'vitest';
import { assertInvariants, createRng, runGame, shuffle, type Agent, type GameEvent, type GameSnapshot } from '../../src/engine';
import { availableCoins, beginCoinEvent, endCoinEvent, spendCoin } from '../../src/engine/coins';
import { receivePacket } from '../../src/engine/kill';
import { GameRuntime } from '../../src/engine/runtime';
import { table } from '../helpers/table';

function coinTotal(state: ReturnType<typeof table>) {
  const outstandingBets = state.persons.filter(person => person.bet !== null).length;
  return state.persons.reduce((total, person) => total + person.coins, 0)
    + state.publicPool + state.evilPot + outstandingBets;
}

it('§8/R-25 mercy moves the hand to the pile and redraws the configured count once', async () => {
  const state = table([['r1', 'g2', 'b3'], ['y1'], ['g1']]);
  const events: GameEvent[] = [];
  const runtime = new GameRuntime(state, {
    agents: [],
    onEvent(event, snapshot) {
      events.push(event);
      assertInvariants(snapshot);
    },
  });
  const before = coinTotal(state);
  await spendCoin(runtime, 0, 'mercy');
  expect(state.persons[state.seats[0].person].coins).toBe(0);
  expect(state.publicPool).toBe(1);
  expect(state.seats[0].hand).toHaveLength(state.rules.mercyRedraw);
  expect(events).toContainEqual({ type: 'mercyUsed', seat: 0, count: state.rules.mercyRedraw, backlash: false });
  expect(coinTotal(state)).toBe(before);
  assertInvariants(state);
});

it('R-25 exposes mercy and malice only at a safe point and never for a dead or finished player', async () => {
  const state = table([['r1'], ['g1'], ['b1']]);
  expect(availableCoins(state, 0)).toEqual(['mercy', 'malice']);
  state.seats[0].alive = false;
  expect(availableCoins(state, 0)).toEqual([]);
  state.seats[0].alive = true;
  state.result = { reason: 'turnCap', winners: [0], normalTurns: 1 };
  expect(availableCoins(state, 0)).toEqual([]);
  expect(availableCoins(state, null)).toEqual([]);
});

it('R-26 attaches pre-event stakes, applies Appendix D +3, and sends misses to the evil pot', async () => {
  const state = table([['r1'], ['g1'], ['b1']]);
  state.rules.betPlus3 = true;
  const events: GameEvent[] = [];
  const runtime = new GameRuntime(state, { agents: [], onEvent: event => { events.push(event) } });
  await spendCoin(runtime, 0, 'malice');
  await spendCoin(runtime, 1, 'malice');
  expect(state.persons.map(person => person.bet)).toEqual([1, 1, null]);
  expect(await beginCoinEvent(runtime, 'chain')).toBe(6);
  expect(events.filter(event => event.type === 'betAttached')).toEqual([
    { type: 'betAttached', seat: 0, eventId: 1 },
    { type: 'betAttached', seat: 1, eventId: 1 },
  ]);
  await endCoinEvent(runtime);
  expect(state.persons.map(person => person.bet)).toEqual([null, null, null]);
  expect(state.evilPot).toBe(2);
  expect(coinTotal(state)).toBe(3);
});

it('R-26 refunds a surviving hit and pays the pot and the dead player’s coin', async () => {
  const state = table([['r1'], ['g1'], ['b1'], ['y1']]);
  const runtime = new GameRuntime(state, { agents: [] });

  await spendCoin(runtime, 2, 'malice');
  await beginCoinEvent(runtime, 'chain');
  await endCoinEvent(runtime);
  expect(state.evilPot).toBe(1);

  await spendCoin(runtime, 0, 'malice');
  await beginCoinEvent(runtime, 'chain');
  const packet = state.drawPile.splice(-state.killLine);
  state.pendingCards.push(...packet);
  await receivePacket(runtime, { target: 1, initiator: 0, lastAdder: 0 }, packet);
  await endCoinEvent(runtime);
  expect(state.persons[0].coins).toBe(3);
  expect(state.persons[1].coins).toBe(0);
  expect(state.publicPool).toBe(0);
  expect(state.evilPot).toBe(0);
  expect(coinTotal(state)).toBe(4);
});

it('R-26 keeps a stake made during an event for the next event', async () => {
  const state = table([['r1'], ['g1'], ['b1']]);
  const runtime = new GameRuntime(state, { agents: [] });
  await beginCoinEvent(runtime, 'chain');
  await spendCoin(runtime, 0, 'malice');
  await endCoinEvent(runtime);
  expect(state.persons[0].bet).toBe(2);
  expect(state.evilPot).toBe(0);
  await beginCoinEvent(runtime, 'chain');
  expect(state.persons[0].bet).toBe(2);
  expect(state.evilPot).toBe(0);
  await endCoinEvent(runtime);
  expect(state.persons[0].bet).toBe(null);
  expect(state.evilPot).toBe(1);
});

it('R-25 bystander can spend Mercy while a different player chooses a save', async () => {
  const state = table([['w-d10', 'g0', 'r9', 'r3'], ['b1', 'w-deatheye', 'b7'], ['y1']]);
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  let inKill = false;
  let used = false;
  const events: GameEvent[] = [];
  const [black, carry] = state.seats[0].hand;
  const scripted: Agent = { async decide(req) {
    switch (req.type) {
      case 'play': return { optionKey: req.options.find(o => o.cardId === black.id && o.carryId === carry.id)!.key };
      case 'confirm': return { optionKey: 'yes' };
      case 'target': return { optionKey: '1' };
      case 'react': return { optionKey: 'pass' };
      case 'duelPick': return { cardIds: [req.candidates[0].id] };
      case 'save': return { optionKey: 'deathEye' };
      default: throw new Error('Unexpected decision: ' + req.type);
    }
  } };
  const spectator: Agent = { ...scripted, pollCoin(view) {
    if (inKill && !used) {
      expect(view.seat).toBe(2);
      expect(view.seats[2].coins).toBe(1);
      expect(view.coinActions).toEqual(['mercy', 'malice']);
      used = true;
      return 'mercy';
    }
    return null;
  } };
  await runGame(state, { agents: [scripted, scripted, spectator], onEvent(event) {
    events.push(event);
    if (event.type === 'killMoment') {
      expect(event).toMatchObject({ seat: 1, count: 20, initiator: 0 });
      inKill = true;
    }
    if (event.type === 'saveRevealed') inKill = false;
  } });
  expect(used).toBe(true);
  expect(state.persons[2].coins).toBe(0);
  expect(state.publicPool).toBe(1);
  expect(state.seats[2].hand).toHaveLength(state.rules.mercyRedraw);
  expect(events).toContainEqual({ type: 'mercyUsed', seat: 2, count: state.rules.mercyRedraw, backlash: false });
  expect(events).toContainEqual(expect.objectContaining({
    type: 'saveRevealed', seat: 1, card: expect.objectContaining({ kind: 'deathEye' }),
  }));
  expect(state.seats[1].alive).toBe(true);
});

it('R-25/R-18 moves the ordinary Mercy restriction to the initiator on backlash', async () => {
  const state = table([['w-d10', 'r1'], ['w-d10', 'w-laststand', 'g1'], ['r-counter', 'b1']]);
  state.rules.turnCap = 1;
  const [opening, kept] = state.seats[0].hand;
  const [add, , survivor] = state.seats[1].hand;
  const counter = state.seats[2].hand[0];
  const saves: number[] = [];
  const events: GameEvent[] = [];
  const agent: Agent = {
    async decide(req) {
      switch (req.type) {
        case 'play': return { optionKey: req.options.find(o => o.cardId === opening.id && o.carryId === null)!.key };
        case 'color': return { optionKey: 'R' };
        case 'respond': {
          const card = req.seat === 1 ? add : counter;
          return { optionKey: req.options.find(o => o.cardId === card.id)?.key ?? 'take' };
        }
        case 'save': {
          saves.push(req.seat);
          const choice = req.seat === 1 ? 'lastStand' : 'mercy';
          expect(req.coinActions).toEqual(['malice']);
          expect(req.options.map(o => o.key)).toEqual([choice]);
          return { optionKey: choice };
        }
        default: throw new Error('Unexpected decision: ' + req.type);
      }
    },
  };
  await runGame(state, { agents: state.seats.map(() => agent), onEvent(event, snapshot) {
    events.push(event);
    assertInvariants(snapshot);
    if (event.type === 'killMoment' || event.type === 'backlash') {
      const hit = event.type === 'killMoment' ? event.seat : event.to;
      for (const seat of [0, 1, 2]) {
        expect(availableCoins(snapshot, seat)).toEqual(seat === hit ? ['malice'] : ['mercy', 'malice']);
      }
    }
  } });
  expect(saves).toEqual([1, 0]);
  expect(events).toContainEqual({ type: 'backlash', from: 1, to: 0, count: 20 });
  expect(events).toContainEqual({ type: 'mercyUsed', seat: 0, count: 0, backlash: true });
  expect(state.persons[0].coins).toBe(0);
  expect(state.publicPool).toBe(1);
  expect(state.seats[0].hand).toEqual([kept]);
  expect(state.seats[1].hand).toEqual([survivor]);
  const draw = events.find(e => e.type === 'drew' && e.seat === 1);
  expect(draw).toMatchObject({ type: 'drew', count: 20 });
  if (draw?.type !== 'drew' || !draw.privateTo) throw new Error('Missing penalty packet');
  expect(state.drawPile.slice(0, 20)).toEqual(draw.privateTo.cards);
});

it('R-25 clears an interrupted save window while its published snapshot retains the target', async () => {
  const state = table([['w-deatheye', 'r1'], ['g1'], ['b1']]);
  const stop = new AbortController();
  let snapshot: GameSnapshot | undefined;
  const runtime = new GameRuntime(state, {
    agents: [], signal: stop.signal, onEvent(event, atEvent) {
      if (event.type === 'killMoment') {
        snapshot = atEvent;
        stop.abort();
      }
    },
  });
  const packet = state.drawPile.splice(-20);
  state.pendingCards.push(...packet);
  await expect(receivePacket(runtime, { target: 0, initiator: 1, lastAdder: 1 }, packet))
    .rejects.toMatchObject({ name: 'AbortError' });
  if (!snapshot) throw new Error('Missing kill-moment snapshot');
  expect(availableCoins(snapshot, 0)).toEqual(['malice']);
  expect(availableCoins(snapshot, 1)).toEqual(['mercy', 'malice']);
  expect(availableCoins(state, 0)).toEqual(['mercy', 'malice']);
});

describe('§6 / R-26 reward before estate distribution', () => {
  it('R-26 若最后加码的人就是在本次事件中出局的人，他不拿这枚', async () => {
    const state = table([['r1'], ['g1'], ['b1']]);
    const runtime = new GameRuntime(state, { agents: [] });
    await spendCoin(runtime, 2, 'mercy');
    await spendCoin(runtime, 0, 'malice');
    await beginCoinEvent(runtime, 'chain');
    const packet = state.drawPile.splice(-state.killLine);
    state.pendingCards.push(...packet);
    expect(state.publicPool).toBe(1);
    await receivePacket(runtime, { target: 1, initiator: 0, lastAdder: 1 }, packet);
    await endCoinEvent(runtime);
    expect(coinTotal(state)).toBe(3);
    expect(state.seats[1].alive).toBe(false);
    expect({ bettor: state.persons[0].coins, pool: state.publicPool }).toEqual({ bettor: 2, pool: 1 });
  });
});

it('R-26 generated payouts rotate pot and estate coins in stake order across living bettors', async () => {
  for (let seed = 0; seed < 128; seed++) {
    const players = 3 + seed % 4;
    const state = table(['r1', 'g1', 'b1', 'y1', 'r4', 'b4'].slice(0, players).map(key => [key]));
    const order = shuffle(state.seats.map((_, seat) => seat), createRng(seed));
    const [dead, ...live] = order;
    const winners = live.slice(0, 1 + Math.floor(seed / 4) % live.length);
    const losers = live.slice(winners.length);
    const runtime = new GameRuntime(state, { agents: [] });
    for (const seat of losers) await spendCoin(runtime, seat, 'malice');
    await beginCoinEvent(runtime, 'chain');
    await endCoinEvent(runtime);

    for (const seat of winners) await spendCoin(runtime, seat, 'malice');
    const deadStaked = seed % 5 === 0;
    if (deadStaked) await spendCoin(runtime, dead, 'malice');
    await beginCoinEvent(runtime, 'chain');
    const packet = state.drawPile.splice(-20);
    state.pendingCards.push(...packet);
    await receivePacket(runtime, { target: dead, initiator: winners[0], lastAdder: winners[0] }, packet);
    await endCoinEvent(runtime);

    const expected = state.seats.map(() => 0);
    for (const seat of winners) expected[seat] = 1;
    const distributed = losers.length + Number(!deadStaked);
    for (let i = 0; i < distributed; i++) expected[winners[i % winners.length]]++;
    expect(state.persons.map(p => p.coins), 'seed=' + seed).toEqual(expected);
    expect(state.publicPool).toBe(Number(deadStaked));
    expect(state.evilPot).toBe(0);
    expect(coinTotal(state)).toBe(players);
  }
});
