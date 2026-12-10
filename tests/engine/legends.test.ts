import { expect, it } from 'vitest';
import { assertInvariants, eventForSeat, legalPlays, runGame, type Agent, type ChainPublic, type GameEvent } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { receiveCards } from '../../src/engine/draw';
import { GameRuntime } from '../../src/engine/runtime';
import { table } from '../helpers/table';

it.each([5, 2, 0])('R-20/R-29 eye exchanges %i cards from the whole hand in private top-first order', async count => {
  const s = table([['w-deatheye', 'g1', 'y2'], ['g2'], ['b3']]);
  s.seats[2].hand.push(...s.drawPile.splice(0, s.drawPile.length - count));
  const upcoming = [...s.drawPile].reverse();
  const remaining = s.seats[0].hand.slice(1);
  const selected = [...remaining, ...upcoming].slice(0, count);
  const returned = [...selected].reverse();
  const requests: string[] = [];
  const events: GameEvent[] = [];
  const agent: Agent = {
    async decide(req, view) {
      requests.push(req.type);
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'color') return { optionKey: 'G' };
      if (req.type === 'selectCards') {
        expect(req).toMatchObject({ min: count, max: count, candidates: [...remaining, ...upcoming] });
        expect(view.hand).toEqual(req.candidates);
        return { cardIds: selected.map(c => c.id) };
      }
      if (req.type === 'orderCards') {
        expect(req.cards).toEqual(selected);
        return { cardIds: returned.map(c => c.id) };
      }
      throw new Error(req.type);
    },
  };
  s.rules.turnCap = 1;
  const agents = s.seats.map(() => agent);
  await runGame(s, { agents, onEvent(e, snapshot) { events.push(e); assertInvariants(snapshot) } });
  expect(requests).toEqual(['play', 'color', 'selectCards', 'orderCards']);
  expect(s.seats[0].hand).toHaveLength(remaining.length);
  if (count > 0) {
    const draw = events.find(e => e.type === 'drew')!;
    expect(eventForSeat(draw, 0)).toMatchObject({ privateTo: { cards: upcoming } });
    expect(eventForSeat(draw, 1)).toEqual({ type: 'drew', seat: 0, count });
  }
  const event = events.find(e => e.type === 'deathEyeUsed')!;
  expect(eventForSeat(event, 0)).toMatchObject({ privateTo: { seat: 0, drawn: upcoming, returned } });
  for (const viewer of [1, null]) expect(eventForSeat(event, viewer)).toEqual({ type: 'deathEyeUsed', seat: 0, count });
  const { drawn } = await receiveCards(new GameRuntime(s, { agents }), 1, count);
  expect(drawn).toEqual(returned);
});

it.each([[23, 10], [5, 2], [5, 0]] as const)(
  'R-07/§7 last stand with %i remaining discards %i', async (remaining, k) => {
    const s = table([['w-laststand'], ['y1'], ['b3']]);
    const rest = s.drawPile.splice(0, remaining);
    s.seats[0].hand.push(...rest);
    const hidden = rest.slice(0, k);
    const events: GameEvent[] = [];
    const agent: Agent = {
      async decide(req) {
        if (req.type === 'play') return { optionKey: req.options.find(o => o.carryId === null)!.key };
        if (req.type === 'color') return { optionKey: 'R' };
        if (req.type === 'respond') return { optionKey: 'take' };
        if (req.type === 'selectCards') {
          expect(req).toMatchObject({ candidates: rest, min: 0, max: Math.min(10, Math.floor(remaining / 2)) });
          return { cardIds: hidden.map(c => c.id) };
        }
        throw new Error(req.type);
      },
    };
    s.rules.turnCap = 1;
    await runGame(s, { agents: s.seats.map(() => agent), onEvent(e, snapshot) { events.push(e); assertInvariants(snapshot) } });
    expect(events).toContainEqual({ type: 'lastStandDiscarded', seat: 0, count: k });
    expect(s.drawPile.slice(0, k)).toEqual(hidden);
    expect(s.seats[0].hand).toEqual(rest.slice(k));
    expect(events.filter(e => e.type === 'chainStarted').map(e => e.chain.total)).toEqual(k ? [k] : []);
  });

it('R-32 Last Stand cannot carry a coloured +4', () => {
  const s = table([['w-laststand', 'g-d4'], ['y1'], ['b3']]);
  const lastStand = s.seats[0].hand[0];
  const options = legalPlays(s.seats[0].hand, s.currentColor, s.currentSymbol);
  expect(options.some(option => option.cardId === lastStand.id && option.carryId === null)).toBe(true);
  expect(options.some(option => option.cardId === lastStand.id && option.carryId !== null)).toBe(false);
});

it('R-31 excludes a chain response that shares neither colour nor symbol', () => {
  const s = table([['r1'], ['r-d2', 'g-counter', 'b-dodge'], ['y1']], 'r-counter');
  const chain: ChainPublic = { target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 0,
    locked: false, verdictColor: null, protected: [], steps: [] };
  const [, greenCounter, blueDodge] = s.seats[1].hand;
  const keys = responseOptions(s, chain).map(option => option.key);
  expect(keys).toContain('respond:' + greenCounter.id);
  expect(keys).not.toContain('respond:' + blueDodge.id);
});

it('R-20 rejects a duplicate in the returned order and preserves every physical card', async () => {
  const s = table([['w-deatheye', 'r1'], ['g1'], ['b1']]);
  const agent: Agent = {
    async decide(req) {
      if (req.type === 'play') return { optionKey: req.options[0].key };
      if (req.type === 'color') return { optionKey: 'R' };
      if (req.type === 'selectCards') return { cardIds: req.candidates.slice(0, req.min).map(c => c.id) };
      if (req.type === 'orderCards') return { cardIds: req.cards.map(() => req.cards[0].id) };
      throw new Error(req.type);
    },
  };
  await expect(runGame(s, { agents: s.seats.map(() => agent) })).rejects.toThrow('同一张牌不能重复选择');
  assertInvariants(s);
});
