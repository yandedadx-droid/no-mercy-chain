import { describe, expect, it } from 'vitest';
import { createRandomAgent } from '../../src/ai/random';
import {
  assertInvariants,
  toPlayerView,
  createGame,
  runGame,
} from '../../src/engine';
import type { GameEvent } from '../../src/engine/events';
import type { GameSnapshot } from '../../src/engine/types';

function randomAgents(seed: number, players: number) {
  return Array.from({ length: players }, (_, seat) => createRandomAgent(seed + seat * 0x9e3779b9));
}

async function run(seed: number, players: number, recordEvents = false) {
  const state = createGame({ seed, players, humanSeat: null });
  const events: GameEvent[] = [];
  let eventCount = 0;
  let firstEvent: GameEvent['type'] | undefined;
  let lastEvent: GameEvent['type'] | undefined;
  const result = await runGame(state, {
    agents: randomAgents(seed ^ 0xa5a5a5a5, players),
    onEvent(event, snapshot: GameSnapshot) {
      eventCount += 1;
      firstEvent ??= event.type;
      lastEvent = event.type;
      if (recordEvents) events.push(event);
      assertInvariants(snapshot);
      const coins = snapshot.persons.reduce((sum, person) => sum + person.coins + Number(person.bet !== null), snapshot.publicPool + snapshot.evilPot);
      if (coins !== players) throw new Error('Coin conservation failed');
      const dead = snapshot.seats.filter(s => !s.alive);
      const order = snapshot.eliminationOrder ?? [];
      if (order.length !== dead.length || new Set(order).size !== dead.length ||
          dead.some(s => s.hand.length || !order.includes(s.person))) throw new Error('Invalid elimination history');
    },
  });
  assertInvariants(state);
  return { events, eventCount, firstEvent, lastEvent, result, eliminated: state.seats.filter(s => !s.alive).length };
}

describe('seeded random agent simulations', () => {
  it('R-29 chooses legal cards for select, order, and duel requests', async () => {
    const view = toPlayerView(createGame({ seed: 11, players: 3 }), 0);
    const [first, second, third] = view.hand;
    const agent = createRandomAgent(0x9e3779b9);
    const base = { seat: 0, person: 0, prompt: '测试', coinActions: [] };
    const selected = await agent.decide({
      ...base, id: 1, type: 'selectCards', candidates: [first, second, third], min: 1, max: 2, reason: '测试',
    }, view);
    expect('cardIds' in selected).toBe(true);
    if ('cardIds' in selected) {
      expect(selected.cardIds.length).toBeGreaterThanOrEqual(1);
      expect(selected.cardIds.length).toBeLessThanOrEqual(2);
      expect(selected.cardIds.every((id) => [first.id, second.id, third.id].includes(id))).toBe(true);
    }

    const ordered = await agent.decide({
      ...base, id: 2, type: 'orderCards', cards: [first, second, third],
    }, view);
    expect('cardIds' in ordered).toBe(true);
    if ('cardIds' in ordered) expect(ordered.cardIds.sort()).toEqual([first.id, second.id, third.id].sort());

    const duel = await agent.decide({
      ...base, id: 3, type: 'duelPick', candidates: [first, second],
    }, view);
    expect('cardIds' in duel).toBe(true);
    if ('cardIds' in duel) {
      expect(duel.cardIds.length).toBe(1);
      expect([first.id, second.id]).toContain(duel.cardIds[0]);
    }
  });

  it('R-29 is deterministic for the same seed and seeded agents', async () => {
    const first = await run(0x12345678, 4, true);
    const second = await run(0x12345678, 4, true);

    expect(first.events.length).toBeGreaterThan(2);
    expect(first.result).toEqual(second.result);
    expect(first.events).toEqual(second.events);
  });

  it('R-08 / R-30 seed 1358960583 reaches gameOver with six players', async () => {
    const outcome = await run(1358960583, 6);
    expect(outcome.lastEvent).toBe('gameOver');
    expect(outcome.result.winners.length).toBeGreaterThan(0);
    expect(outcome.result.normalTurns).toBeLessThanOrEqual(120);
  });

  it('R-28/R-29 completes 100 games for each simple-mode table size while preserving invariants', async () => {
    let completed = 0;
    const started = performance.now();
    const summaries: Array<{
      players: number;
      games: number;
      completed: number;
      events: number;
      averageEvents: number;
      elapsedMs: number;
      reasons: Record<string, number>;
      eliminations: number[];
    }> = [];
    for (const players of [3, 4, 5, 6]) {
      const tableStarted = performance.now();
      const eliminations = Array<number>(players).fill(0);
      let eventTotal = 0;
      let tableCompleted = 0;
      const reasons: Record<string, number> = {};
      for (let index = 0; index < 100; index += 1) {
        const seed = 0x51000000 + players * 1000 + index;
        const outcome = await run(seed, players);
        expect(outcome.firstEvent).toBe('gameStarted');
        expect(outcome.lastEvent).toBe('gameOver');
        expect(outcome.eventCount).toBeGreaterThanOrEqual(2);
        expect(outcome.result.winners.length).toBeGreaterThan(0);
        expect(outcome.result.normalTurns).toBeLessThanOrEqual(120);
        reasons[outcome.result.reason] = (reasons[outcome.result.reason] ?? 0) + 1;
        eliminations[outcome.eliminated]++;
        eventTotal += outcome.eventCount;
        tableCompleted++;
        completed++;
      }
      const elapsedMs = performance.now() - tableStarted;
      summaries.push({
        players,
        games: 100,
        completed: tableCompleted,
        events: eventTotal,
        averageEvents: eventTotal / 100,
        elapsedMs,
        reasons, eliminations,
      });
    }
    const elapsedMs = performance.now() - started;
    process.stdout.write(
      `[T-004 simulation] completed=${completed}/400 totalMs=${elapsedMs.toFixed(1)} averageMs=${(elapsedMs / 400).toFixed(3)} ${JSON.stringify(summaries)}\n`,
    );
    expect(completed).toBe(400);
  }, 120_000);
});
