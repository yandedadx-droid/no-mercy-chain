import { expect, it } from 'vitest';
import {
  assertInvariants,
  createGame,
  eventForSeat,
  runGame,
  toPlayerView,
  type Agent,
  type Card,
  type ChainPublic,
  type GameEvent,
  type GameState,
} from '../../src/engine';
import { deathEye, lastStand, makeOrderCards } from '../../src/engine/legends';
import { responseOptions } from '../../src/engine/chain';
import { spendCoin } from '../../src/engine/coins';
import { receivePacket } from '../../src/engine/kill';
import { GameRuntime, type RunOptions } from '../../src/engine/runtime';
import { table } from '../helpers/table';

function packetHarness(state: GameState, choices: string[] = []) {
  const events: GameEvent[] = [];
  const prompts: { seat: number; options: string[] }[] = [];
  const agent: Agent = {
    async decide(request) {
      if (request.type !== 'save') throw new Error(`unexpected request ${request.type}`);
      prompts.push({ seat: request.seat, options: request.options.map(option => option.key) });
      return { optionKey: choices.shift() ?? request.options[0].key };
    },
  };
  const runtime = new GameRuntime(state, {
    agents: state.seats.map(() => agent),
    onEvent(event, snapshot) {
      assertInvariants(snapshot);
      events.push(event);
    },
  });
  async function deliver(count: number, target = 1, initiator = 0) {
    const packet = state.drawPile.splice(-count);
    state.pendingCards.push(...packet);
    const taker = await receivePacket(runtime, { target, initiator, lastAdder: initiator }, packet);
    expect(state.pendingCards).toEqual([]);
    assertInvariants(state);
    return { packet, taker };
  }
  return { runtime, events, prompts, deliver };
}

it.each([19, 20])('§6/R-01/R-17 packet size %i controls the kill moment', async count => {
  const state = table([['r1'], ['w-deatheye', 'r3'], ['g1']]);
  const { deliver, prompts, events } = packetHarness(state, ['deathEye']);
  const { packet } = await deliver(count);

  if (count < state.killLine) {
    expect(prompts).toEqual([]);
    expect(events.some(event => event.type === 'killMoment')).toBe(false);
    expect(state.seats[1].hand.slice(-count)).toEqual(packet);
  } else {
    expect(prompts).toEqual([{ seat: 1, options: ['deathEye'] }]);
    expect(state.seats[1].alive).toBe(true);
    expect(state.seats[1].hand).toEqual(expect.arrayContaining(packet));
    expect(events).toContainEqual({ type: 'saveRevealed', seat: 1, card: expect.objectContaining({ kind: 'deathEye' }) });
  }
});

it('R-02 gives a non-initiator the choice of both legends and blocks self-backlash', async () => {
  const state = table([['w-laststand', 'w-deatheye', 'r1'], ['w-deatheye', 'w-laststand', 'g2'], ['b1']]);
  const { deliver, prompts } = packetHarness(state, ['lastStand', 'deathEye']);
  await deliver(20, 1, 0);
  expect(prompts).toEqual([
    { seat: 1, options: ['deathEye', 'lastStand'] },
    { seat: 0, options: ['deathEye', 'mercy'] },
  ]);
  expect(state.seats[0].alive).toBe(true);

  const self = table([['w-laststand', 'r1'], ['g1'], ['b1']]);
  const selfHarness = packetHarness(self);
  await selfHarness.deliver(20, 0, 0);
  expect(selfHarness.prompts).toEqual([]);
  expect(self.seats[0].alive).toBe(false);
});

it('R-18 lets the reflected initiator spend Mercy to cancel the packet without redrawing', async () => {
  const state = table([['r1'], ['w-laststand', 'g1'], ['b1']]);
  const { deliver, events } = packetHarness(state, ['lastStand', 'mercy']);
  const before = [...state.seats[0].hand];
  const targetRest = state.seats[1].hand[1];
  const { packet } = await deliver(20, 1, 0);
  expect(state.seats[0].hand).toEqual(before);
  expect(state.seats[1].hand).toEqual([targetRest]);
  expect(state.seats[1].alive).toBe(true);
  expect(state.drawPile.slice(0, 20)).toEqual(packet);
  expect(state.persons[0].coins).toBe(0);
  expect(state.publicPool).toBe(1);
  expect(events).toContainEqual({ type: 'mercyUsed', seat: 0, count: 0, backlash: true });
});

it('R-17/R-19 reveals a sole legend as an immediate empty-hand win', async () => {
  const state = table([['r1'], ['w-deatheye'], ['g1']]);
  const { deliver, events } = packetHarness(state);
  const { packet } = await deliver(20);
  expect(state.result).toMatchObject({ reason: 'emptyHand', winners: [1] });
  expect(state.drawPile.slice(0, 20)).toEqual(packet);
  expect(events.map(event => event.type)).toEqual(['killMoment', 'saveRevealed', 'gameOver']);
});

it('§6 lowers the kill line to its floor and rewards the last adder before estate transfer', async () => {
  const state = table([['r1'], ['g1'], ['b1'], ['y1'], ['y2']]);
  const { runtime, events, deliver } = packetHarness(state);

  const initialCoinTotal = state.persons.reduce((sum, person) => sum + person.coins, 0);
  await spendCoin(runtime, 0, 'mercy');
  expect(state.publicPool).toBe(1);
  expect(state.persons[0].coins).toBe(0);
  expect(state.persons.reduce((sum, person) => sum + person.coins, 0) + state.publicPool).toBe(initialCoinTotal);
  const expectedLines = [15, 10, 5, 5];
  for (const [index, target] of [1, 2, 3, 4].entries()) {
    const priorEvents = events.length;
    await deliver(state.killLine, target, 0);
    expect(state.seats[target].alive).toBe(false);
    expect(state.killLine).toBe(expectedLines[index]);
    const recent = events.slice(priorEvents);
    const rewardIndex = recent.findIndex(event => event.type === 'coinMoved' && event.reason === 'reward');
    const estateIndex = recent.findIndex(event => event.type === 'coinMoved' && event.reason === 'inherit');
    expect(rewardIndex).toBeGreaterThanOrEqual(0);
    expect(estateIndex).toBeGreaterThanOrEqual(0);
    expect(rewardIndex).toBeLessThan(estateIndex);
  }
  expect(state.persons[state.seats[0].person].coins).toBe(4);
  expect(state.publicPool).toBe(1);
  expect(state.eliminationOrder).toHaveLength(4);
  expect(state.result).toMatchObject({ reason: 'lastAlive' });
});

it.each([
  [1, 0, 10],
  [10, 5, 5],
  [20, 10, 10],
  [9, 4, 5],
] as const)('R-07/R-14/R-32 standalone Last Stand with %i remaining selects %i (cap %i)', async (remaining, expected, cap) => {
  const state = table([['w-laststand'], ['y1'], ['b1']]);
  const extra = state.drawPile.splice(0, remaining);
  state.seats[0].hand.push(...extra);
  state.rules.lastStandCap = cap;
  state.rules.turnCap = 1;
  const lastStandId = state.seats[0].hand[0].id;
  const events: GameEvent[] = [];
  const agent: Agent = {
    async decide(request) {
      if (request.type === 'play') {
        const lastStand = request.options.find(option => option.cardId === lastStandId && option.carryId === null);
        if (!lastStand) throw new Error('Last Stand play was not offered');
        expect(request.options.some(option => option.cardId === lastStand.cardId && option.carryId !== null)).toBe(false);
        return { optionKey: lastStand.key };
      }
      if (request.type === 'color') return { optionKey: 'G' };
      if (request.type === 'selectCards') {
        expect(request.reason).toBe('背水一战');
        expect(request.candidates).toHaveLength(remaining);
        expect(request.max).toBe(expected);
        return { cardIds: request.candidates.slice(0, request.max).map(card => card.id) };
      }
      if (request.type === 'respond') return { optionKey: 'take' };
      throw new Error(`unexpected request ${request.type}`);
    },
  };
  await runGame(state, {
    agents: state.seats.map(() => agent),
    onEvent(event, snapshot) {
      events.push(event);
      assertInvariants(snapshot);
    },
  });
  expect(events).toContainEqual({ type: 'lastStandDiscarded', seat: 0, count: expected });
  expect(events.filter(event => event.type === 'chainStarted').map(event => event.chain.total))
    .toEqual(expected ? [expected] : []);
  expect(state.drawPile.slice(0, expected)).toEqual(extra.slice(0, expected));
  expect(state.seats[0].hand).toEqual(extra.slice(expected));
  assertInvariants(state);
});

it('R-31 excludes a chain response that shares neither colour nor symbol', () => {
  const state = table([['r1'], ['r-d2', 'g-counter', 'b-dodge'], ['y1']], 'r-counter');
  const chain: ChainPublic = { target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 0,
    locked: false, verdictColor: null, protected: [], steps: [] };
  const [, greenCounter, blueDodge] = state.seats[1].hand;
  const keys = responseOptions(state, chain).map(option => option.key);
  expect(keys).toContain('respond:' + greenCounter.id);
  expect(keys).not.toContain('respond:' + blueDodge.id);
});

it('R-20/R-29 death-eye returns exactly five cards and hides private order from observers', async () => {
  const state = table([['r1', 'g2', 'b3'], ['y1'], ['g1']]);
  const events: GameEvent[] = [];
  const agent: Agent = {
    async decide(request) {
      if (request.type === 'selectCards') {
        expect(request.reason).toBe('死亡之眼');
        expect(request.min).toBe(5);
        expect(request.max).toBe(5);
        return { cardIds: request.candidates.slice(0, 5).map(card => card.id) };
      }
      if (request.type === 'orderCards') {
        return { cardIds: [...request.cards].reverse().map(card => card.id) };
      }
      throw new Error(`unexpected request ${request.type}`);
    },
  };
  const options: RunOptions = {
    agents: state.seats.map(() => agent),
    onEvent(event, snapshot) {
      assertInvariants(snapshot);
      events.push(event);
    },
  };
  const runtime = new GameRuntime(state, options);
  const before = state.seats[0].hand.length + state.drawPile.length;
  await deathEye(runtime, 0, makeOrderCards(state, options));
  const event = events.find(item => item.type === 'deathEyeUsed');
  expect(event).toBeDefined();
  expect(eventForSeat(event!, 0)).toHaveProperty('privateTo');
  expect(eventForSeat(event!, 1)).toEqual({ type: 'deathEyeUsed', seat: 0, count: 5 });
  expect(eventForSeat(event!, null)).toEqual({ type: 'deathEyeUsed', seat: 0, count: 5 });
  expect(state.seats[0].hand.length + state.drawPile.length).toBe(before);
  expect(toPlayerView(state, 1).seats[0].handCount).toBe(state.seats[0].hand.length);
  expect(toPlayerView(state, 1).hand).toEqual(state.seats[1].hand);
  assertInvariants(state);
});

it('R-20 uses the actual pile size when fewer than five cards remain', async () => {
  const state = table([['r1', 'g2'], ['y1'], ['g1']]);
  const kept = state.drawPile.splice(0, state.drawPile.length - 2);
  state.seats[2].hand.push(...kept);
  const agent: Agent = {
    async decide(request) {
      if (request.type === 'selectCards') return { cardIds: request.candidates.slice(0, 2).map(card => card.id) };
      if (request.type === 'orderCards') return { cardIds: request.cards.map(card => card.id) };
      throw new Error(`unexpected request ${request.type}`);
    },
  };
  const options: RunOptions = { agents: state.seats.map(() => agent) };
  await deathEye(new GameRuntime(state, options), 0, makeOrderCards(state, options));
  expect(state.drawPile).toHaveLength(2);
  expect(state.seats[0].hand).toHaveLength(2);
  assertInvariants(state);
});

function moveLegendToHand(state: GameState, kind: Card['kind'], seat: number): Card {
  for (const source of state.seats) {
    const index = source.hand.findIndex(card => card.kind === kind);
    if (index >= 0) {
      const [card] = source.hand.splice(index, 1);
      state.seats[seat].hand.push(card);
      return card;
    }
  }
  const index = state.drawPile.findIndex(card => card.kind === kind);
  if (index < 0) throw new Error(`seeded deck has no ${kind}`);
  const [card] = state.drawPile.splice(index, 1);
  state.seats[seat].hand.push(card);
  return card;
}

it('R-07/R-20/R-29 generated legend cases preserve exact IDs, hidden choices, and conservation', async () => {
  for (let seed = 0; seed < 256; seed += 1) {
    const players = 3 + (seed % 4);
    const state = createGame({ seed, players, firstSeat: 0, humanSeat: null });

    const eye = moveLegendToHand(state, 'deathEye', 0);
    state.seats[0].hand = state.seats[0].hand.filter(card => card !== eye);
    state.discardPile.push(eye);
    const eyeEvents: GameEvent[] = [];
    let eyeSelection: number[] = [];
    let eyeOrder: number[] = [];
    const eyeAgent: Agent = {
      async decide(request) {
        if (request.type === 'selectCards') {
          eyeSelection = request.candidates.slice(0, request.min).map(card => card.id);
          return { cardIds: eyeSelection };
        }
        if (request.type === 'orderCards') {
          eyeOrder = [...request.cards].reverse().map(card => card.id);
          return { cardIds: eyeOrder };
        }
        throw new Error(`unexpected eye request ${request.type}`);
      },
    };
    const eyeOptions: RunOptions = {
      agents: state.seats.map(() => eyeAgent),
      onEvent(event, snapshot) {
        eyeEvents.push(event);
        assertInvariants(snapshot);
      },
    };
    const eyeRuntime = new GameRuntime(state, eyeOptions);
    const count = Math.min(state.rules.deathEyeCount, state.drawPile.length);
    await deathEye(eyeRuntime, 0, makeOrderCards(state, eyeOptions));
    const eyeEvent = eyeEvents.find(event => event.type === 'deathEyeUsed');
    if (!eyeEvent || eyeEvent.type !== 'deathEyeUsed' || !eyeEvent.privateTo) {
      throw new Error(`death-eye event lost private payload at seed ${seed}`);
    }
    expect(eyeSelection).toHaveLength(count);
    expect(eyeOrder).toEqual([...eyeSelection].reverse());
    expect(state.drawPile.slice(-count).reverse().map(card => card.id)).toEqual(eyeOrder);
    expect(eventForSeat(eyeEvent, 1)).toEqual({ type: 'deathEyeUsed', seat: 0, count });
    expect(eventForSeat(eyeEvent, null)).toEqual({ type: 'deathEyeUsed', seat: 0, count });
    assertInvariants(state);

    const stand = moveLegendToHand(state, 'lastStand', 1);
    state.seats[1].hand = state.seats[1].hand.filter(card => card !== stand);
    state.discardPile.push(stand);
    const candidatesBefore = [...state.seats[1].hand];
    const standAgent: Agent = {
      async decide(request) {
        if (request.type !== 'selectCards') throw new Error(`unexpected stand request ${request.type}`);
        const selected = request.candidates.slice(0, request.max);
        return { cardIds: selected.map(card => card.id) };
      },
    };
    const standEvents: GameEvent[] = [];
    const standRuntime = new GameRuntime(state, {
      agents: state.seats.map(() => standAgent),
      onEvent(event, snapshot) {
        standEvents.push(event);
        assertInvariants(snapshot);
      },
    });
    const max = Math.min(state.rules.lastStandCap, Math.floor(candidatesBefore.length / 2));
    const selectedIds = candidatesBefore.slice(0, max).map(card => card.id);
    const discarded = await lastStand(standRuntime, 1);
    expect(discarded).toBe(selectedIds.length);
    expect(state.drawPile.slice(0, discarded).map(card => card.id)).toEqual(selectedIds);
    expect(state.seats[1].hand.map(card => card.id)).toEqual(
      candidatesBefore.filter(card => !selectedIds.includes(card.id)).map(card => card.id),
    );
    const standEvent = standEvents.find(event => event.type === 'lastStandDiscarded');
    expect(standEvent).toEqual({ type: 'lastStandDiscarded', seat: 1, count: discarded });
    assertInvariants(state);
  }
});
