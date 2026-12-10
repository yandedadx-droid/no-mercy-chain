import { afterEach, expect, it, vi } from 'vitest';
import { createGame, toPlayerView, type Agent, type DecisionRequest, type PlayerView } from '../../src/engine';
import { GameController } from '../../src/app/controller';
import { reactionMs, waitForReaction, withReactionTime, type ReactionClock } from '../../src/app/pacing';
import { cardMotion, maxFlights } from '../../src/ui/fx/flights';

afterEach(() => vi.useRealTimers());

function request(options: number, id = 1): DecisionRequest {
  return {
    id, seat: 1, person: 1, type: 'play', afterDraw: false, prompt: '', coinActions: [],
    options: Array.from({length:options}, (_, i) => ({key:'o'+i, label:'o'+i, cardId:i, carryId:null, preview:''})),
  } as DecisionRequest;
}

it('T-032 reactionMs is deterministic for the same seed and request id', () => {
  const value = reactionMs(request(3, 17), 'medium', 42);
  expect(reactionMs(request(3, 17), 'medium', 42)).toBe(value);
  expect(reactionMs(request(3, 18), 'medium', 42)).not.toBe(value);
  expect(reactionMs(request(3, 17), 'medium', 43)).not.toBe(value);
});

it('T-032 reactionMs grows with legal options up to the eight-option cap', () => {
  const one = reactionMs(request(1, 9), 'medium', 7);
  const four = reactionMs(request(4, 9), 'medium', 7);
  const eight = reactionMs(request(8, 9), 'medium', 7);
  expect(four).toBeGreaterThan(one);
  expect(eight).toBeGreaterThan(four);
  expect(reactionMs(request(20, 9), 'medium', 7)).toBe(eight);
});

it('T-032 reactionMs scales by pace, is zero at instant and stays in bounds', () => {
  for (let seed = 0; seed < 40; seed++) {
    const req = request(1 + seed % 8, seed + 1);
    const slow = reactionMs(req, 'slow', seed);
    const medium = reactionMs(req, 'medium', seed);
    const fast = reactionMs(req, 'fast', seed);
    expect(slow).toBeGreaterThanOrEqual(medium);
    expect(medium).toBeGreaterThanOrEqual(fast);
    for (const value of [slow, medium, fast]) {
      expect(value).toBeGreaterThanOrEqual(550);
      expect(value).toBeLessThanOrEqual(2400);
    }
    expect(reactionMs(req, 'instant', seed)).toBe(0);
  }
});

it('T-032 a wrapped robot returns the same decision and reports its thinking seat', async () => {
  let now = 1_000;
  const clock: ReactionClock = {now:() => now, wait:async ms => { now += ms; }};
  const inner: Agent = {
    decide:vi.fn(async () => ({optionKey:'keep'})),
    pollCoin:vi.fn(() => null),
  };
  const states: unknown[] = [];
  const agent = withReactionTime(inner, {
    pace:() => 'medium', seed:11, clock, paused:() => false, skipped:() => false,
    thinking:state => states.push(state),
  });
  await expect(agent.decide(request(2, 5), {} as PlayerView)).resolves.toEqual({optionKey:'keep'});
  expect(inner.decide).toHaveBeenCalledOnce();
  expect(states[0]).toMatchObject({seat:1, since:1_000, until:1_000 + reactionMs(request(2, 5), 'medium', 11)});
  expect(states.at(-1)).toBeNull();

  expect(agent.pollCoin!({} as PlayerView)).toBeNull();
  expect(inner.pollCoin).toHaveBeenCalledOnce();
});

it('T-032 paused time does not consume the reaction countdown', async () => {
  let now = 0;
  let paused = false;
  let wake: (() => void) | undefined;
  const clock: ReactionClock = {
    now:() => now,
    wait:() => new Promise<void>(resolve => { wake = resolve; }),
  };
  const wait = waitForReaction(600, clock, () => paused, () => false);
  now += 200;
  wake?.();
  await Promise.resolve();
  paused = true;
  now += 5_000;
  wake?.();
  await Promise.resolve();
  paused = false;
  now += 400;
  wake?.();
  await wait;
});

it('T-032 a skipped or aborted wait resolves immediately', async () => {
  const clock: ReactionClock = {now:() => 0, wait:() => new Promise<void>(() => {})};
  await expect(waitForReaction(700, clock, () => false, () => true)).resolves.toBeUndefined();
  const abort = new AbortController();
  abort.abort();
  await expect(waitForReaction(700, clock, () => false, () => false, abort.signal)).rejects.toMatchObject({name:'AbortError'});
});

it('T-032 pausing a live robot freezes its reaction; fast-forward then skips it', async () => {
  vi.useFakeTimers();
  const present = vi.fn(() => 400);

  const game = new GameController({players:4, seed:7, speed:'medium', firstSeat:1}, present);
  const done = game.start();
  try {
    for (let i = 0; i < 80 && !game.store.getSnapshot().thinking; i++) await vi.advanceTimersByTimeAsync(50);
    const thinking = game.store.getSnapshot().thinking;
    expect(thinking).toMatchObject({seat:1});
    const event = game.presentation?.event.type;
    game.pause();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(game.store.getSnapshot().thinking).toEqual(thinking);
    expect(game.presentation?.event.type).toBe(event);
    game.resume();
    expect(game.fastForwardToDecision()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    await vi.runAllTimersAsync();
    expect(game.store.getSnapshot().request).not.toBeNull();
    expect(game.store.getSnapshot().error).toBeNull();
  } finally {
    game.dispose();
    await done;
  }
});

it('T-032 cardMotion bounds penalty packets and keeps every destination explicit', () => {
  const view = toPlayerView(createGame({players:4, seed:7}), 0);
  const large = cardMotion({type:'drew', seat:0, count:16}, view, 900)!;
  expect(large.flights).toHaveLength(maxFlights);
  expect(large.total).toBe(16);
  expect(large.counter).toBe(true);
  expect(large.flights.every(flight => flight.from === 'draw' && flight.to === 'hand' && flight.face === null)).toBe(true);

  const robot = cardMotion({type:'took', seat:2, flipped:2, drawn:18, total:20}, view, 900)!;
  expect(robot.flights).toHaveLength(2);
  expect(robot.total).toBe(2);
  expect(robot.counter).toBe(false);
  expect(robot.flights.every(flight => flight.from === 'discard' && flight.to === 'seat' && flight.toSeat === 2)).toBe(true);
  expect(cardMotion({type:'took', seat:2, flipped:0, drawn:20, total:20}, view, 900)).toBeNull();
});

it('T-032 cardMotion shows faces when discarding and backs when hiding a packet', () => {
  const view = toPlayerView(createGame({players:4, seed:7}), 0);
  const cards = view.hand.slice(0, 3);
  const discard = cardMotion({type:'discardedFromHand', seat:0, cards}, view, 900)!;
  expect(discard.flights).toHaveLength(3);
  expect(discard.flights.map(flight => flight.face)).toEqual(cards);
  expect(discard.flights[0]).toMatchObject({from:'hand', to:'discard', sound:'card.discard'});
  expect(discard.replaces).toContain('card.discard');
  const lastStand = cardMotion({type:'lastStandDiscarded', seat:1, count:4}, view, 900)!;
  expect(lastStand.flights).toHaveLength(4);
  expect(lastStand.flights.every(flight => flight.face === null && flight.to === 'draw' && flight.fromSeat === 1)).toBe(true);
  const flip = cardMotion({type:'flipped', seat:1, card:cards[0]}, view, 900)!;
  expect(flip.flights[0]).toMatchObject({face:cards[0], from:'draw', to:'discard', sound:'chain.flip'});
  expect(flip.replaces).toContain('chain.flip');
});
