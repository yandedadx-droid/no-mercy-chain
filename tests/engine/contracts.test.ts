import { describe, expect, it } from 'vitest';
import * as engine from '../../src/engine';
import { GameRuntime } from '../../src/engine/runtime';
import type { Agent, DecisionResponse, GameEvent, GameState, GameSnapshot } from '../../src/engine';

const config = { seed: 902, players: 3, firstSeat: 0, humanSeat: null };
const firstOption: Agent = {
  async decide(request) {
    if ('options' in request) return { optionKey: request.options[0].key };
    return { cardIds: [] };
  },
};
const agents = [firstOption, firstOption, firstOption];

describe('ARCHITECTURE §3.1 / R-29 observer boundary', () => {
  it('exports the game and observer interfaces from the public entry point', () => {
    for (const name of ['createGame', 'runGame', 'toPlayerView', 'eventForSeat']) {
      expect(engine).toHaveProperty(name, expect.any(Function));
    }
  });

  it('R-29 serializes only the observer hand and the public top card', () => {
    const state = engine.createGame(config);

    Object.assign(state.persons[1], { privateCards: state.seats[1].hand });
    for (const seat of [0, 1, 2, null]) {
      const view = engine.toPlayerView(state, seat);
      expect(view.hand).toEqual(seat === null ? [] : state.seats[seat].hand);
      expect(view.seats.map(player => player.handCount)).toEqual([10, 10, 10]);
      const ids = Array.from(JSON.stringify(view).matchAll(/"id":(\d+)/g), match => Number(match[1]));
      const visible = [...view.hand, state.discardPile.at(-1)!].map(card => card.id);
      expect(ids.sort()).toEqual(visible.sort());
      expect(view).not.toHaveProperty('rng');
      expect(view).not.toHaveProperty('seed');
    }
  });

  it('R-29 hides private draws from opponents and spectators and shows verdict flips', () => {
    const state = engine.createGame(config);
    const card = state.drawPile.at(-1)!;
    const draw: GameEvent = { type: 'drew', seat: 2, count: 1, privateTo: { seat: 2, cards: [card] } };
    expect(engine.eventForSeat(draw, 2)).toEqual(draw);
    for (const observer of [0, 1, null]) {
      expect(engine.eventForSeat(draw, observer)).toEqual({ type: 'drew', seat: 2, count: 1 });
      const flip: GameEvent = { type: 'flipped', seat: 2, card };
      expect(engine.eventForSeat(flip, observer)).toEqual(flip);
    }
  });
});

describe('ARCHITECTURE §3.1 / §3.2 coroutine', () => {
  it.each([
    { optionKey: 'made-up-key' }, { cardIds: [-1] }, { coin: 'mercy' },
  ] satisfies DecisionResponse[])('rejects invalid play replies %j', async response => {
    const bad: Agent = { async decide() { return response } };
    const state = engine.createGame(config);
    if ('coin' in response) {
      state.persons[0].coins = 0;
      state.publicPool++;
    }
    await expect(engine.runGame(state, { agents: [bad, bad, bad] }))
      .rejects.toThrow(/play.*(选项|optionKey|硬币)/);
  });

  it('awaits each event and preserves earlier immutable snapshots', async () => {
    const state = engine.createGame({ ...config, rules: { turnCap: 2 } });
    let resume!: () => void;
    const paused = new Promise<void>(resolve => { resume = resolve });
    const records: { type: string; snapshot: GameSnapshot }[] = [];
    const run = engine.runGame(state, { agents, async onEvent(event, snapshot) {
      records.push({ type: event.type, snapshot });
      if (event.type === 'gameStarted') await paused;
    } });
    await Promise.resolve();
    expect(records.map(record => record.type)).toEqual(['gameStarted']);
    const start = records[0].snapshot;
    const original = JSON.stringify(start);
    expect(Object.isFrozen(start.seats[0].hand)).toBe(true);
    expect(() => (start as GameState).seats[0].hand.pop()).toThrow();
    resume();
    await run;
    expect(records.at(-1)?.type).toBe('gameOver');
    expect(records.at(-1)?.snapshot.normalTurns).toBe(2);
    expect(JSON.stringify(start)).toBe(original);
  });

  it.each(['event', 'agent'] as const)('aborts while waiting on a pending %s', async phase => {
    const controller = new AbortController();
    let waiting!: () => void;
    const started = new Promise<void>(resolve => { waiting = resolve });
    const block = () => { waiting(); return new Promise<never>(() => {}) };
    const idle: Agent = { decide: block };
    const events: string[] = [];
    const run = engine.runGame(engine.createGame(config), {
      agents: [idle, idle, idle],
      signal: controller.signal,
      onEvent(event) {
        events.push(event.type);
        if (phase === 'event') return block();
      },
    });
    await started;
    const before = [...events];
    controller.abort();
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(events).toEqual(before);
  });

  it('§3.2 an already aborted signal prevents the first event', async () => {
    const events: GameEvent[] = [];
    await expect(engine.runGame(engine.createGame(config), {
      agents, signal: AbortSignal.abort(), onEvent(event) { events.push(event) },
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(events).toEqual([]);
  });
});

describe('R-15 / ARCHITECTURE §3.1 validating card selections', () => {
  it.each(['foreign', 'duplicate', 'tooMany'] as const)('rejects a %s card selection from an agent', async bad => {
    const state = engine.createGame(config);
    const candidates = state.seats[0].hand.slice(0, 2);
    const ids = {
      foreign: [state.seats[1].hand[0].id],
      duplicate: [candidates[0].id, candidates[0].id],
      tooMany: state.seats[0].hand.slice(0, 3).map(card => card.id),
    }[bad];
    const dishonest: Agent = { async decide() { return { cardIds: ids } } };
    const runtime = new GameRuntime(state, { agents: [dishonest, ...agents.slice(1)] });
    await expect(runtime.selectCards({
      type: 'selectCards', seat: 0, prompt: '选弃', reason: '黑弃', min: 0, max: 2, candidates,
    })).rejects.toThrow(/selectCards.*(候选|重复|请选)/);
  });
});

it('§3.1 attaches the current person and dispatches to their agent after a seat change', async () => {
  const state = engine.createGame(config);
  [state.seats[0].person, state.seats[2].person] = [2, 0];
  const controller = new AbortController();
  const decisions: [number, number, number][] = [];
  const tracked = agents.map((_, person): Agent => ({
    async decide(request, view) {
      decisions.push([person, request.person, request.seat]);
      expect(view.hand).toEqual(state.seats[request.seat].hand);
      controller.abort();
      return { cardIds: [] };
    },
  }));
  await expect(engine.runGame(state, { agents: tracked, signal: controller.signal }))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(decisions).toEqual([[2, 2, 0]]);
});

it('§3.2 a shallow-frozen seat list cannot expose live hands through the immutable snapshot', async () => {
  const state = engine.createGame({ ...config, rules: { turnCap: 1 } });
  Object.freeze(state.seats);
  let initial: GameSnapshot | undefined;
  await engine.runGame(state, { agents, onEvent(event, snapshot) {
    if (event.type === 'gameStarted') initial = snapshot;
  } });
  expect(initial?.seats[0].hand).toHaveLength(10);
  expect(Object.isFrozen(initial?.seats[0].hand)).toBe(true);
});

it('§3.2 a second runner cannot advance a game already waiting in another controller', async () => {
  const state = engine.createGame({ ...config, rules: { turnCap: 1 } });
  const controller = new AbortController();
  const pending = engine.runGame(state, {
    agents, signal: controller.signal, onEvent() { return new Promise<void>(() => {}) },
  });
  try {
    await expect(engine.runGame(state, { agents })).rejects.toThrow(/运行中/);
    expect(state.normalTurns).toBe(0);
  } finally {
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  }
});

it('§3.2 handles an aborted signal even when retrieving an already finished game', async () => {
  const state = engine.createGame({ ...config, rules: { turnCap: 1 } });
  const result = await engine.runGame(state, { agents });
  await expect(engine.runGame(state, { agents })).resolves.toEqual(result);
  await expect(engine.runGame(state, { agents, signal: AbortSignal.abort() }))
    .rejects.toMatchObject({ name: 'AbortError' });
});
