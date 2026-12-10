import { expect, it } from 'vitest';
import { assertInvariants, cardImageKey, toPlayerView, type Agent, type GameEvent, type GameState } from '../../src/engine';
import { receivePacket } from '../../src/engine/kill';
import { GameRuntime } from '../../src/engine/runtime';
import { table } from '../helpers/table';

function fixture(state: GameState, choices: string[] = []) {
  const events: GameEvent[] = [];
  const prompts: { seat: number; keys: string[] }[] = [];
  const agent: Agent = {
    async decide(req) {
      if (req.type !== 'save') throw new Error(req.type);
      prompts.push({ seat: req.seat, keys: req.options.map(o => o.key) });
      return { optionKey: choices.shift() ?? req.options[0].key };
    },
  };
  const runtime = new GameRuntime(state, {
    agents: state.seats.map(() => agent),
    onEvent(e, snapshot) { assertInvariants(snapshot); events.push(e) },
  });
  async function take(count: number, target = 1, initiator = 0) {
    const packet = state.drawPile.splice(-count);
    state.pendingCards.push(...packet);
    const taker = await receivePacket(runtime, { target, initiator, lastAdder: initiator }, packet);
    expect(state.pendingCards).toEqual([]);
    assertInvariants(state);
    return { taker, packet };
  }
  return { events, prompts, take };
}

it.each([19, 20])('R-01/R-02/R-17 receipt of %i counts only the packet and offers both legal saves', async count => {
  const s = table([['r1'], ['w-deatheye', 'w-laststand'], ['g1']]);
  const { take, prompts, events } = fixture(s, ['deathEye']);
  const { packet } = await take(count);
  const lethal = count === 20;
  expect(prompts).toEqual(lethal ? [{ seat: 1, keys: ['deathEye', 'lastStand'] }] : []);
  expect(events.filter(e => e.type === 'killMoment')).toHaveLength(lethal ? 1 : 0);
  expect(s.seats[1].alive).toBe(true);
  expect(s.seats[1].hand.slice(-count)).toEqual(packet);
  expect(s.seats[1].hand).toHaveLength(21);
  expect(s.discardPile.map(cardImageKey)).toEqual(lethal ? ['w-deatheye', 'r2'] : ['r2']);
});

it.each(['w-deatheye', 'w-laststand'])('R-17/R-19 last %s wins on reveal before collecting or reflecting', async key => {
  const s = table([['r1'], [key], ['g1']]);
  const { take, prompts, events } = fixture(s);
  const { packet } = await take(20);
  expect(prompts).toEqual([{ seat: 1, keys: [key === 'w-deatheye' ? 'deathEye' : 'lastStand'] }]);
  expect(s.result).toMatchObject({ reason: 'emptyHand', winners: [1] });
  expect(s.drawPile.slice(0, 20)).toEqual(packet);
  expect(events.map(e => e.type)).toEqual(['killMoment', 'saveRevealed', 'gameOver']);
});

it('R-02 initiator cannot reflect their own chain or buy an ordinary save', async () => {
  const s = table([['w-laststand'], ['y1'], ['g1']]);
  const { take, prompts } = fixture(s);
  await take(20, 0, 0);
  expect(prompts).toEqual([]);
  expect(s.seats[0].alive).toBe(false);
});

it.each(['deathEye', 'mercy', 'eliminated'])('R-18 backlash resolves at the initiator with %s', async outcome => {
  const hand = outcome === 'deathEye' ? ['w-deatheye', 'r3'] : ['w-laststand', 'r3'];
  const s = table([hand, ['w-laststand', 'y1'], ['g1']]);
  if (outcome === 'eliminated') {
    s.persons[0].coins = 0;
    s.publicPool = 1;
  }
  const before = [...s.seats[0].hand];
  const { take, prompts, events } = fixture(s, ['lastStand', outcome]);
  const { taker, packet } = await take(20);
  expect(taker).toBe(0);
  expect(events.filter(e => e.type === 'killMoment').map(e => e.seat)).toEqual([1, 0]);
  expect(events).toContainEqual({ type: 'backlash', from: 1, to: 0, count: 20 });
  expect(s.seats[1].hand.map(cardImageKey)).toEqual(['y1']);
  expect(prompts[0]).toEqual({ seat: 1, keys: ['lastStand'] });
  if (outcome === 'deathEye') {
    expect(prompts[1].keys).toEqual(['deathEye', 'mercy']);
    expect(s.seats[0].hand).toEqual([before[1], ...packet]);
    expect(s.persons[0].coins).toBe(1);
  } else if (outcome === 'mercy') {
    expect(prompts[1].keys).toEqual(['mercy']);
    expect(s.seats[0]).toMatchObject({ alive: true, hand: before });
    expect(s.drawPile.slice(0, 20)).toEqual(packet);
    expect([s.persons[0].coins, s.publicPool]).toEqual([0, 1]);
  } else {
    expect(prompts).toHaveLength(1);
    expect(s.seats[0]).toMatchObject({ alive: false, hand: [] });
    expect(s.drawPile.slice(0, 22)).toEqual([...before, ...packet]);
    expect(events).toContainEqual({ type: 'eliminated', seat: 0, lastAdder: 1, cause: {
      received: 20, flipped: 0, drawn: 20, killLine: 20, source: 'backlash',
      initiator: 0, lastRaiser: 1, yourLastOptions: null,
    } });
    expect([s.persons[1].coins, s.publicPool]).toEqual([2, 0]);
  }
});

it('§6/R-19/R-26 four eliminations lower the line to its floor and reward before distribution', async () => {
  const s = table([['r1'], ['r3'], ['r4'], ['r5'], ['r6']]);
  [s.seats[1].person, s.seats[2].person] = [2, 1];
  const { take, events } = fixture(s);
  const order = [];
  for (const [i, floor] of [15, 10, 5, 5].entries()) {
    const target = i + 1;
    order.push(s.seats[target].person);
    await take(s.killLine, target);
    const view = toPlayerView(s, null);
    expect(view.killLine).toBe(floor);
    expect(view.eliminationOrder).toEqual(order);
    expect(view.seats[target]).toMatchObject({ alive: false, handCount: 0, coins: 0 });
    expect(view.publicPool).toBe(1);
    expect(view.seats[0].coins).toBe(1 + i);
  }
  expect(events.filter(e => e.type === 'coinMoved' && e.from === 'public')).toHaveLength(3);
  expect(s.result).toMatchObject({ reason: 'lastAlive', winners: [0] });
  expect(events.at(-1)?.type).toBe('gameOver');
});

it('R-26 dead-coin hook runs after the reward and receives the settled receipt', async () => {
  const s = table([['r1'], ['g1'], ['b1']]);
  s.publicPool = 1;
  s.persons[2].coins = 0;
  const packet = s.drawPile.splice(-20);
  s.pendingCards.push(...packet);
  const rt = new GameRuntime(s, { agents: [] });
  const receipt = { target: 1, initiator: 0, lastAdder: 0 };
  let calls = 0;
  await receivePacket(rt, receipt, packet, ({ state }, dead, context) => {
    calls++;
    expect(context).toEqual(receipt);
    expect(dead).toBe(1);
    expect([state.publicPool, state.persons[0].coins, state.persons[1].coins]).toEqual([0, 2, 1]);
    state.persons[2].coins += state.persons[dead].coins;
    state.persons[dead].coins = 0;
  });
  expect(calls).toBe(1);
  expect(s.persons[2].coins).toBe(1);
});
