import { expect, it } from 'vitest';
import { backTarget, responseOptions, startChain } from '../../src/engine/chain';
import { GameRuntime } from '../../src/engine/runtime';
import {
  assertInvariants, cardImageKey, runGame, type Agent, type ChainPublic,
  type DeepReadonly, type GameEvent, type GameState,
} from '../../src/engine';
import { table } from '../helpers/table';

function scripted(state: GameState, responses: string[], carry?: string, select = 0): Agent {
  return {
    async decide(req, view) {
      const id = (key: string) => view.hand.find(c => cardImageKey(c) === key)!.id;
      if (req.type === 'play') {
        const carryId = carry ? id(carry) : null;
        return { optionKey: req.options.find(o => o.cardId === view.hand[0].id && o.carryId === carryId)!.key };
      }
      if (req.type === 'color') return { optionKey: 'B' };
      if (req.type === 'selectCards') return { cardIds: req.candidates.slice(0, select).map(c => c.id) };
      if (req.type !== 'respond') throw new Error(req.type);
      expect(req.chain).toEqual(view.chain);
      const action = responses.shift();
      const optionKey = action ? ['respond', ...action.split('/').map(id)].join(':') : 'take';
      expect(req.options.map(o => o.key)).toContain(optionKey);
      expect(state.chain?.target).toBe(req.seat);
      return { optionKey };
    },
  };
}

async function oneTurn(state: GameState, agent: Agent) {
  state.rules.turnCap = 1;
  const events: GameEvent[] = [];
  const transitions: DeepReadonly<ChainPublic>[] = [];
  await runGame(state, {
    agents: state.seats.map(() => agent), onEvent(e, s) {
      assertInvariants(s);
      events.push(e);
      if (e.type === 'chainStarted' || e.type === 'chainPassed' || e.type === 'chainBounced') transitions.push(s.chain!);
    }
  });
  return { events, transitions };
}

it('§5 / R-01 / R-10 five-seat example flips three, draws twenty, then advances from D', async () => {
  const state = table([['w-d6', 'r-d2', 'r3'], ['g-d4', 'y1'], ['g-dodge', 'y2'],
  ['w-verdict', 'y3'], ['w-parry8', 'y4']], 'r2', ['r1', 'w-deatheye', 'b4']);
  const { events, transitions } = await oneTurn(state, scripted(state,
    ['g-d4', 'g-dodge', 'w-verdict', 'w-parry8'], 'r-d2'));
  expect(state.killLine).toBe(15);
  expect(transitions.map(c => [c.total, c.target, c.deliverer, c.initiator, c.lastAdder, c.locked, c.verdictColor, c.protected]))
    .toEqual([
      [8, 1, 0, 0, 0, false, null, []], [12, 2, 1, 0, 1, false, null, []], [12, 3, 2, 0, 1, false, null, [2]],
      [12, 4, 3, 0, 1, true, 'B', [2]], [20, 3, 4, 0, 4, true, 'B', [2]],
    ]);
  expect(transitions.at(-1)!.steps.map(step => cardImageKey(step.card)))
    .toEqual(['w-d6', 'g-d4', 'g-dodge', 'w-verdict', 'w-parry8']);
  expect(events.filter(e => e.type === 'flipped').map(e => cardImageKey(e.card))).toEqual(['r1', 'w-deatheye', 'b4']);
  expect(events).toContainEqual({ type: 'took', seat: 3, flipped: 3, drawn: 20, total: 23 });
  expect(events.filter(e => ['protectedSet', 'chainLocked', 'verdictColorSet', 'chainEnded'].includes(e.type)))
    .toEqual([
      { type: 'protectedSet', seat: 2, active: true }, { type: 'chainLocked', seat: 3 },
      { type: 'verdictColorSet', seat: 3, color: 'B' }, { type: 'chainEnded', taker: 3 },
    ]);
  expect(state.seats[3]).toMatchObject({ alive: false, hand: [] });
  expect(state.persons[4].coins).toBe(1);
  expect(state.publicPool).toBe(1);
  expect(state.current).toBe(4);
  expect(state.chain).toBeNull();
});

it.each([
  ['r-counter', 0, 2, false, []], ['r-ban', 2, 2, true, []], ['r-dodge', 2, 2, false, [1]],
  ['r-d2', 2, 4, false, []], ['r-d4', 2, 6, false, []],
] as const)('R-15 black discard resolves %s before discarding the chosen subset', async (carry, target, total, locked, protectedSeats) => {
  const state = table([['g-d2', 'y3'], ['w-discard', carry, 'r3', 'r4', 'b2'], ['y2']], 'g2');
  const { transitions } = await oneTurn(state, scripted(state, ['w-discard/' + carry], undefined, 1));
  expect(transitions[1]).toMatchObject({ target, total, locked, protected: protectedSeats, deliverer: 1 });
  expect(state.seats[1].hand.map(cardImageKey)).toEqual(['r4', 'b2']);
  expect(cardImageKey(state.discardPile.at(-1)!)).toBe(carry);
});

it('R-12 dodge protection skips a bounce and expires on forward return', async () => {
  const s = table([['r-d2', 'r-d4', 'r3'], ['r-dodge', 'g3'], ['r-counter', 'g2']]);
  const { transitions } = await oneTurn(s, scripted(s, ['r-dodge', 'r-counter', 'r-d4']));
  expect(transitions.map(c => [c.target, c.protected])).toEqual([[1, []], [2, [1]], [0, [1]], [1, []]]);
  expect(s.chain).toBeNull();
});

it('R-31 a response must fit by colour or symbol, except draw-on-draw and black', () => {
  const s = table([['r1'], ['r-d2', 'g-counter', 'b-dodge', 'g-d2', 'w-parry4'], ['y1']], 'r-counter');
  const chain: ChainPublic = { target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 0,
    locked: false, verdictColor: null, protected: [], steps: [] };
  const [redDraw, greenCounter, nonFitting, greenDraw, blackParry] = s.seats[1].hand;
  const keys = responseOptions(s, chain).map(o => o.key);
  expect(keys).toContain('respond:' + redDraw.id);
  expect(keys).toContain('respond:' + greenCounter.id);
  expect(keys).toContain('respond:' + blackParry.id);
  expect(keys).not.toContain('respond:' + nonFitting.id);
  expect(keys).not.toContain('respond:' + greenDraw.id);
});

it('R-19 a last-card parry wins before adding or asking for color', async () => {
  const s = table([['r-d2', 'g3'], ['w-parry8'], ['y4']]);
  const { events } = await oneTurn(s, scripted(s, ['w-parry8']));
  expect(s.result?.winners).toEqual([1]);
  expect(events.map(e => e.type)).not.toContain('colorChosen');
  expect(events.map(e => e.type)).not.toContain('took');
  expect(events.at(-1)?.type).toBe('gameOver');
  expect(s.chain).toBeNull();
});

it.each([
  ['g-d2', 2, 2], ['g-d4', 4, 2], ['w-d6', 6, 2], ['w-d10', 10, 2],
  ['w-parry4', 4, 0], ['w-parry8', 8, 0],
] as const)('§5 %s adds %i and sends the chain to seat %i', async (key, amount, target) => {
  const s = table([['r-d2', 'b4'], [key, 'r1'], ['y1']]);
  const { transitions } = await oneTurn(s, scripted(s, [key]));
  expect(transitions[1]).toMatchObject({ target, total: 2 + amount, lastAdder: 1 });
});

it.each([false, true])('§5 / R-13 / R-15 legal options by physical card for locked=%s', locked => {
  const keys = ['r3', 'r-counter', 'r-ban', 'r-dodge', 'r-d2', 'r-d4', 'r-discard', 'w-d6', 'w-d10',
    'w-parry4', 'w-parry8', 'w-verdict', 'w-discard', 'w-laststand', 'w-deatheye'];
  const s = table([['r1'], keys, ['b1']]);
  const chain: ChainPublic = {
    target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 2,
    verdictColor: null, locked, protected: [], steps: []
  };
  const hand = s.seats[1].hand;
  const expected = ['r-counter', 'r-dodge', 'w-parry4', 'w-parry8', 'w-laststand', 'w-discard/r-counter', 'w-discard/r-dodge', 'take'];
  if (!locked) expected.push('r-ban', 'r-d2', 'r-d4', 'w-d6', 'w-d10', 'w-verdict', 'w-discard/r-ban', 'w-discard/r-d2', 'w-discard/r-d4');
  const keyFor = (id: number) => cardImageKey(hand.find(c => c.id === id)!);
  function names() {
    return responseOptions(s, chain).map(o => o.cardId === null ? o.key :
      [keyFor(o.cardId), ...(o.carryId === null ? [] : [keyFor(o.carryId)])].join('/')).sort();
  }
  expect(names()).toEqual(expected.sort());
  s.seats[0].alive = false;
  expect(backTarget(s, chain)).toBe(2);
  chain.protected.push(2);
  expect(backTarget(s, chain)).toBeNull();
  expect(names()).toEqual(expected.filter(name => !/counter|parry|laststand/.test(name)));
});

it.each([[5, 2], [24, 10], [4, 0]])('R-14 locked last stand with %i remaining chooses %i', async (remaining, k) => {
  const s = table([['w-d6', 'r-ban', 'b4'], ['w-laststand'], ['g1']]);
  const hand = s.seats[1].hand;
  hand.push(...s.drawPile.splice(0, remaining));
  const base = scripted(s, ['w-laststand'], 'r-ban', k);
  const agent: Agent = {
    async decide(req, view) {
      if (req.type === 'selectCards') {
        expect(req).toMatchObject({ min: 0, max: Math.min(10, Math.floor(remaining / 2)), reason: '背水一战' });
        expect(req.candidates).toHaveLength(remaining);
      }
      return base.decide(req, view);
    }
  };
  const hidden = hand.slice(1, 1 + k);
  const { transitions, events } = await oneTurn(s, agent);
  expect(events).toContainEqual({ type: 'lastStandDiscarded', seat: 1, count: k });
  expect(transitions[1]).toMatchObject({ total: 6 + k, target: 0, deliverer: 1, lastAdder: k ? 1 : 0, locked: true });
  expect(s.drawPile.slice(0, k)).toEqual(hidden);
  expect(s.seats[1].hand).toHaveLength(remaining - k);
});

it('R-17 receipt hook sees a separate ordered packet before it joins the hand', async () => {
  const s = table([['g1'], ['g2'], ['g3']], 'r2', ['w-d6', 'b2', 'r3', 'y4']);
  const agent = scripted(s, []);
  const rt = new GameRuntime(s, { agents: [agent, agent, agent] });
  let called = false;
  await startChain(rt, 0, { card: s.discardPile[0], carry: null, total: 2, locked: true, verdictColor: 'B' }, ({ state }, chain, cards) => {
    called = true;
    expect(chain.target).toBe(1);
    expect(state.seats[1].hand.map(cardImageKey)).toEqual(['g2']);
    expect(cards.map(cardImageKey)).toEqual(['w-d6', 'b2', 'r3', 'y4']);
    expect(state.pendingCards).toEqual(cards);
    assertInvariants(state);
    state.seats[1].hand.push(...state.pendingCards.splice(0));
  });
  expect(called).toBe(true);
  expect(s.seats[1].hand).toHaveLength(5);
});

it('R-15 / R-19 selecting the final same-color card ends the chain before the next response', async () => {
  const state = table([['r-d2', 'y1'], ['w-discard', 'g-ban', 'g3'], ['b1']]);
  const { events } = await oneTurn(state, scripted(state, ['w-discard/g-ban'], undefined, 1));
  expect(events.slice(-4).map(e => e.type)).toEqual(['chainPassed', 'discardedFromHand', 'chainEnded', 'gameOver']);
  expect(state.result).toMatchObject({ reason: 'emptyHand', winners: [1] });
});

it('R-16 / R-27 a verdict finds its color after reshuffling and then draws the available penalty', async () => {
  const state = table([['w-verdict', 'b-d2', 'r3'], ['r4'], ['g1']], 'b2', ['w-deatheye']);
  state.seats[2].hand.push(...state.drawPile.splice(0, state.drawPile.length - 1));
  const { events } = await oneTurn(state, scripted(state, [], 'b-d2'));
  const flips = events.filter(e => e.type === 'flipped').map(e => cardImageKey(e.card));
  expect(flips[0]).toBe('w-deatheye');
  expect(flips.at(-1)).toBe('b2');
  expect(events.filter(e => e.type === 'reshuffled')).toEqual([{ type: 'reshuffled', count: 2 }]);
  expect(events).toContainEqual({ type: 'took', seat: 1, flipped: flips.length, drawn: 3 - flips.length, total: 3 });
  expect(state.seats[1].hand).toHaveLength(4);
});

it('R-13 in reverse direction fallback searches from the deliverer and skips the target', () => {
  const state = table([['r1'], ['r3'], ['r4'], ['r5'], ['r6']]);
  state.direction = -1;
  const chain: ChainPublic = {
    target: 2, deliverer: 0, initiator: 4, lastAdder: null, total: 0,
    locked: true, verdictColor: null, protected: [1], steps: []
  };
  state.seats[0].alive = false;
  expect(backTarget(state, chain)).toBe(3);
});

it('R-01/R-17 nineteen drawn plus one verdict flip reaches the kill line', async () => {
  const s = table([['r1'], ['g1'], ['y1']], 'r2', ['b1']);
  const agent = scripted(s, []);
  const events: GameEvent[] = [];
  const rt = new GameRuntime(s, { agents: [agent, agent, agent], onEvent(e) { events.push(e) } });
  await startChain(rt, 0, { card: s.discardPile[0], carry: null, total: 19, locked: true, verdictColor: 'B' });
  expect(events).toContainEqual({ type: 'took', seat: 1, flipped: 1, drawn: 19, total: 20 });
  expect(s.seats[1].alive).toBe(false);
});

it('R-10/R-18 backlash makes the initiator the final taker for turn advancement', async () => {
  const s = table([['w-d10', 'g1'], ['w-laststand', 'y1'], ['b1']]);
  s.killLine = 10;
  const base = scripted(s, []);
  const agent: Agent = {
    decide(req, view) {
      if (req.type === 'save') return Promise.resolve({ optionKey: req.options[0].key });
      return base.decide(req, view);
    },
  };
  const { events } = await oneTurn(s, agent);
  expect(events).toContainEqual({ type: 'chainEnded', taker: 0 });
  expect(s.current).toBe(1);
  expect(s.persons[0].coins).toBe(0);
});
