import { expect, it } from 'vitest';
import { createHeuristicAgent } from '../../src/ai';
import { createGame, eventForSeat, runGame, toPlayerView,
  type Agent, type ChainPublic, type Color, type GameEvent, type PlayerView } from '../../src/engine';
import { startChain } from '../../src/engine/chain';
import { GameRuntime } from '../../src/engine/runtime';
import { table } from '../helpers/table';

function chain(total: number, verdictColor: Color | null): ChainPublic {
  return { total, verdictColor, target: 1, initiator: 0, deliverer: 0, lastAdder: 0,
    locked: verdictColor !== null, protected: [], steps: [] };
}

it.each([
  [0, 'B', 0, 0, 'safe'], [19, 'B', 19, 19, 'safe'], [20, 'B', 20, 20, 'certain'],
  [0, null, 0, 0, 'safe'], [18, null, 18, 18, 'safe'], [19, null, 19, 19, 'safe'], [20, null, 19, 19, 'safe'],
] as const)('R-01/R-27 base 19, available %i, color %s gives %i..%i (%s)', (count, color, min, max, verdict) => {
  const state = table([['r1'], ['y1'], ['g1']]);
  state.chain = chain(19, color);
  state.seats[2].hand.push(...state.drawPile.splice(count));

  state.discardPile.unshift(...state.drawPile.splice(1));
  expect(toPlayerView(state, 1).takePreview).toMatchObject({
    min, max, killLine: 20, verdict,
    breakdown: { base: 19, available: count, drawCount: Math.min(1, count),
      recyclable: Math.max(0, count - 1), verdictColor: color },
  });
  expect(toPlayerView(state, 0).takePreview).toBeNull();
  expect(toPlayerView(state, null).takePreview).toBeNull();
});

it('R-29 public counts give identical possible ranges under different order and hidden hands', () => {
  const s = table([['r1'], ['b1'], ['y1']], 'r2', ['b3', 'g1']);
  s.chain = chain(1, 'B');
  const before = toPlayerView(s, 1);
  const pile = s.drawPile, other = s.seats[2].hand;
  [other[0], pile[0]] = [pile[0], other[0]];
  pile.reverse();
  const after = toPlayerView(s, 1);
  expect(after).toEqual(before);
  expect(after.takePreview).toMatchObject({ min: 2, max: 102, verdict: 'possible',
    breakdown: { flipped: { min: 1, max: 102 }, drawn: { min: 0, max: 1 } } });
});

it('R-01/R-27 seed 458 turn five naturally offers a certain 15..92 receipt on blue', async () => {
  const seed = 458;
  const s = createGame({ seed, players: 4, humanSeat: null });
  const previews: PlayerView['takePreview'][] = [];
  const agents: Agent[] = s.persons.map((_, i) => {
    const bot = createHeuristicAgent({ seed: ((seed ^ 0xa5a5a5a5) + i * 0x9e3779b9) >>> 0 });
    return { pollCoin: bot.pollCoin, decide(req, view, signal) {
      if (req.type === 'respond' && req.seat === 1 && view.normalTurns === 5 &&
          req.chain.total === 14 && req.chain.verdictColor === 'B') previews.push(view.takePreview);
      return bot.decide(req, view, signal);
    } };
  });
  await runGame(s, { agents });
  expect(previews).toContainEqual(expect.objectContaining({
    min: 15, max: 92, killLine: 15, verdict: 'certain',
  }));
});

it('R-16/R-27 a guess can exhaust both piles without a match; all 3 flips count and no draw follows', async () => {
  const s = table([['r1'], ['y1'], ['g1']], 'r2', ['g3', 'r3', 'w-d10']);
  const remaining = s.drawPile.splice(-3);
  s.seats[2].hand.push(...s.drawPile.splice(0));
  s.drawPile.push(remaining.pop()!);
  s.discardPile.unshift(...remaining);
  const agent: Agent = { async decide(req, view) {
    expect(req.type).toBe('respond');
    expect(view.takePreview).toMatchObject({ min: 2, max: 3,
      breakdown: { base: 1, available: 3, drawCount: 1, recyclable: 2 } });
    return { optionKey: 'take' };
  } };
  const events: GameEvent[] = [];
  const rt = new GameRuntime(s, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  await startChain(rt, 0, { card: s.discardPile.at(-1)!, carry: null, total: 1, locked: true, verdictColor: 'B' });
  expect(events.find(e => e.type === 'reshuffled')).toMatchObject({ count: 2 });
  expect(events.find(e => e.type === 'took')).toMatchObject({ flipped: 3, drawn: 0, total: 3 });
});

it('R-01/R-27 reaches the lower bound with the first matching flip from a recycled pile', async () => {
  const s = table([['r1'], ['y1'], ['g1']]);
  const cards = s.drawPile.splice(0);
  s.discardPile.unshift(...cards.filter(c => c.color === 'B'));
  s.seats[2].hand.push(...cards.filter(c => c.color !== 'B'));
  const agent: Agent = { async decide(req, view) {
    expect(req.type).toBe('respond');
    expect(view.takePreview).toMatchObject({ min: 20, max: 21, killLine: 20, verdict: 'certain',
      breakdown: { drawCount: 0, recyclable: 21 } });
    return { optionKey: 'take' };
  } };
  const events: GameEvent[] = [];
  const rt = new GameRuntime(s, { agents: [agent, agent, agent], onEvent(e) { events.push(e); } });
  await startChain(rt, 0, { card: s.discardPile.at(-1)!, carry: null, total: 19, locked: true, verdictColor: 'B' });
  expect(events.find(e => e.type === 'took')).toMatchObject({ flipped: 1, drawn: 19, total: 20 });
});

it('R-18 records the reflected initiator’s own play request, independent of the reflector’s save', async () => {
  const s = table([['w-d10', 'b3', 'r4'], ['w-laststand', 'y1'], ['g1']]);
  s.rules.turnCap = 1;
  s.killLine = 10;
  s.persons[0].coins = 0;
  s.publicPool = 1;
  const [black, carry] = s.seats[0].hand;
  const keys: string[] = [];
  const agent: Agent = { async decide(req) {
    if (req.type === 'play') {
      keys.push(...req.options.map(o => o.key));
      return { optionKey: req.options.find(o => o.cardId === black.id && o.carryId === carry.id)!.key };
    }
    if (req.type === 'respond') return { optionKey: 'take' };
    if (req.type === 'save') return { optionKey: 'lastStand' };
    throw Error(req.type);
  } };
  const events: GameEvent[] = [];
  await runGame(s, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  const event = events.find(e => e.type === 'eliminated');
  expect(event).toMatchObject({ seat: 0, cause: { source: 'backlash', yourLastOptions: {
    type: 'play', coinActions: [], options: keys.map(key => ({ key })),
  } } });
});

it.each([false, true])('R-01/R-17/R-18 propagates the original packet counts through a backlash (%s)', async reflect => {
  const s = table([['r1'], reflect ? ['w-laststand', 'y1'] : ['r-counter', 'y1'], ['g1']], 'r2', ['b1']);
  s.publicPool = 1;
  s.persons[0].coins = 0;
  const events: GameEvent[] = [];
  const agent: Agent = { async decide(req) {
    if (req.type === 'respond') return { optionKey: 'take' };
    if (req.type === 'save') return { optionKey: 'lastStand' };
    throw Error(req.type);
  } };
  const rt = new GameRuntime(s, { agents: [agent, agent, agent], onEvent(e, snapshot) {
    if (e.type === 'took') expect(toPlayerView(snapshot, 1).takePreview).toBeNull();
    events.push(e);
  } });
  const counter = s.seats[1].hand[0].id;
  await startChain(rt, 0, { card: s.discardPile[0], carry: null, total: 19, locked: true, verdictColor: 'B' });
  const event = events.find(e => e.type === 'eliminated')!;
  const expected = { received: 20, flipped: 1, drawn: 19, killLine: 20,
    source: reflect ? 'backlash' : 'chain', initiator: 0, lastRaiser: reflect ? 1 : 0 };
  expect(event).toMatchObject({ cause: expected });
  if (!reflect) {
    const owner = eventForSeat(event, 1);
    expect(owner).toMatchObject({ cause: { yourLastOptions: {
      type: 'respond', options: [{ key: 'respond:' + counter }, { key: 'take' }] } } });
  }
  for (const observer of [2, null]) {
    expect(eventForSeat(event, observer)).toMatchObject({ cause: { ...expected, yourLastOptions: null } });
  }
});
