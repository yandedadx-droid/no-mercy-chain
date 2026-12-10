import { expect, it } from 'vitest';
import { assertInvariants, cardImageKey, runGame, toPlayerView, type Agent, type ChainPublic, type DecisionRequest, type DecisionResponse,
  type GameEvent, type GameState } from '../../src/engine';
import { responseOptions } from '../../src/engine/chain';
import { table } from '../helpers/table';

function scenario(digit: number, hands: string[][], black = 'w-discard') {
  const state = table([[black, 'g' + digit, ...hands[0]], ...hands.slice(1)]);
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  return state;
}

type DuelPick = Extract<DecisionRequest, {type: 'duelPick'}>;

async function turn(state: GameState, replies: (string | null)[] = [],
  pick: (request: DuelPick) => DecisionResponse = req => ({cardIds: req.candidates.slice(0, 1).map(c => c.id)})) {
  const events: GameEvent[] = [], requests: DecisionRequest[] = [];
  const [black, carry] = state.seats[0].hand;
  const agent: Agent = { async decide(req, view) {
    requests.push(req);
    switch (req.type) {
      case 'play': return {optionKey: req.options.find(o => o.cardId === black.id && o.carryId === carry.id)!.key};
      case 'confirm': return {optionKey: 'yes'};
      case 'target': return {optionKey: req.options.find(o => o.seat === 1)!.key};
      case 'react': {
        const face = replies.shift();
        const card = view.hand.find(c => cardImageKey(c) === face);
        return {optionKey: card ? 'card:' + card.id : 'pass'};
      }
      case 'duelPick': return pick(req);
      case 'selectCards': return {cardIds: []};
      case 'respond': return {optionKey: 'take'};
      default: throw Error(req.type);
    }
  }};
  await runGame(state, {agents: state.seats.map(() => agent), onEvent(e,s) {
    assertInvariants(s);
    if (e.type === 'gameOver') expect(s.pendingCards).toHaveLength(0);
    events.push(e);
  }});
  return {events, requests};
}

it('R-31 excludes a response that does not fit the carried chain', () => {
  const state = table([['r1'], ['r-d2', 'g-counter', 'b-dodge'], ['y1']], 'r-counter');
  const chain: ChainPublic = { target: 1, deliverer: 0, initiator: 0, lastAdder: 0, total: 0,
    locked: false, verdictColor: null, protected: [], steps: [] };
  const [, greenCounter, nonFitting] = state.seats[1].hand;
  const keys = responseOptions(state, chain).map(option => option.key);
  expect(keys).toContain('respond:' + greenCounter.id);
  expect(keys).not.toContain('respond:' + nonFitting.id);
});

it.each([1,2,3,4])('R-03 checks the ordinary turn boundary at turn %i', async n => {
  const state = scenario(7, [['b1'], ['r1'], ['y1']]);
  state.rules.firstRoundProtection = true;
  state.normalTurns = n - 1;
  state.rules.turnCap = n;
  const {requests} = await turn(state);
  expect(requests.some(r => r.type === 'confirm')).toBe(n > 3);
});

it.each([
  [[], true], [['b-dodge'], false], [['b-counter', null], false],
  [['b-counter', 'r-counter', null], true],
] as [ (string | null)[], boolean ][])('R-23 resolves swap replies %j', async (replies, swaps) => {
  const state = scenario(7, [['r-counter','r5'], ['b-counter','b-dodge','b1'], ['y4']]);
  state.persons[0].isHuman = true;
  state.persons[0].coins = 0;
  state.persons[0].bet = 1;
  state.betOrder = [0];
  const {events} = await turn(state, [...replies]);
  expect(events.some(e => e.type === (swaps ? 'swapDone' : 'swapCancelled'))).toBe(true);
  const seat = state.seats.findIndex(s => s.person === 0);
  expect(seat).toBe(swaps ? 1 : 0);
  const view = toPlayerView(state, seat);
  expect(view.seats[seat]).toMatchObject({coins: 1, bet: null, isHuman: true});
  expect(events).toContainEqual({type: 'coinMoved', from: 'stake', to: seat, amount: 1,
    settlement: {person: 0, eventId: 1, status: 'void', outcome: 'void', principalReturned: 1, potShare: 0, estateShare: 0}});
  expect(view.hand.map(cardImageKey)).toContain(swaps ? 'b1' : 'r5');
  expect(state.current).toBe(1);
});

it.each([false,true])('R-24 opt-out, repeat round and veto parity (second counter %s)', async twice => {
  const state = scenario(10, [['r-counter','r3','r4'], ['b-dodge','b5'], ['y-counter','y1','y2']]);
  const {events,requests} = await turn(state, ['b-dodge','y-counter',twice ? 'r-counter' : null]);
  expect(events.some(e => e.type === (twice ? 'shuffleDone' : 'shuffleCancelled'))).toBe(true);
  expect(state.seats[1].hand.map(cardImageKey)).toEqual(['b5']);
  expect(state.seats.map(s => s.hand.length)).toEqual([twice ? 2 : 3,1,2]);
  expect(requests.filter(r => r.type === 'react').map(r => r.seat)).toEqual([1,2,0,2,0]);
});

it.each(['b-dodge','w-parry8'])('R-21/R-22 %s cancels duel and consumes fixed attack', async card => {
  const state = scenario(0, [['r8','r3'], [card,'b3'], ['y3']], 'w-d6');
  const {events} = await turn(state, [card]);
  expect(events.some(e => e.type === 'duelCancelled')).toBe(true);
  expect(events.some(e => e.type === 'chainStarted')).toBe(false);
  expect(state.eventCounter).toBe(1);
});

it.each([
  ['r9','b3',false,1], ['r9','b3',true,1], ['r4','b4',false,0],
  ['r-ban','b-ban',false,0],
] as const)('R-22 compares %s vs %s after two flips %s', async (a,b,flip,loser) => {
  const state = scenario(0, [[a,'r-counter','w-laststand'], [b,'b-counter','g-ban'], ['y3']], 'w-d6');
  const {events} = await turn(state, flip ? [null,'b-counter','r-counter'] : []);
  expect(events.filter(e => e.type === 'duelModeFlipped')).toHaveLength(flip ? 2 : 0);
  expect(events.filter(e => e.type === 'duelPicked').map(Object.keys)).toEqual([['type','seat'],['type','seat']]);
  expect(events.find(e => e.type === 'drew')).toMatchObject({seat: loser, count: 16});
  expect(events.some(e => e.type === 'chainStarted')).toBe(false);
});

it('§4/R-17/R-26 initiator dies, cannot backlash, winner inherits and no black effect follows', async () => {
  const state = scenario(0, [['r1','w-laststand'], ['b9','b2'], ['y3']], 'w-discard');
  state.killLine = 5;
  state.rules.betPlus3 = true;
  state.persons[0].bet = 1;
  state.persons[0].coins = 1;
  state.persons[2].coins = 0;
  state.betOrder = [0];
  const {events} = await turn(state);
  expect(events.find(e => e.type === 'killMoment')).toMatchObject({seat: 0, initiator: 0, count: 5});
  expect(events.find(e => e.type === 'eliminated')).toMatchObject({ seat: 0, cause: {
    received: 5, flipped: 0, drawn: 5, killLine: 5, source: 'duel', initiator: 0, lastRaiser: null,
    yourLastOptions: { type: 'react', context: 'duelMode', options: [{ key: 'pass' }] },
  } });
  expect(state.seats[0].alive).toBe(false);
  expect(state.persons[1].coins).toBe(2);
  expect(events.some(e => e.type === 'deathEyeUsed' || e.type === 'discardedFromHand' || e.type === 'backlash')).toBe(false);
});

it('R-22 sends both players the duelPick cardIds contract', async () => {
  const state = scenario(0, [['r8','r3'], ['b7','b4'], ['y3']], 'w-d6');
  const {requests} = await turn(state);
  expect(requests.filter(r => r.type === 'duelPick').map(r => r.seat)).toEqual([0,1]);
});

it('R-22 a single flip makes the lower card win', async () => {
  const state = scenario(0, [['r9','r3'], ['b2','b-counter','b5'], ['y3']], 'w-parry4');
  const {events} = await turn(state, [null,'b-counter']);
  expect(events.find(e => e.type === 'duelResult')).toMatchObject({winner: 1, loser: 0, penalty: 14});
});

it('R-17/R-22 settles held cards before publishing a last-survivor victory', async () => {
  const state = scenario(0, [['r9','r3'], ['b2','b5'], ['y3']], 'w-d10');
  state.seats[2].alive = false;
  const {events} = await turn(state);
  expect(events.find(e => e.type === 'drew')).toMatchObject({seat: 1, count: 20});
  expect(state.persons[0].coins).toBe(2);
  expect(state.result).toMatchObject({reason: 'lastAlive', winners: [0]});
  expect(state.pendingCards).toEqual([]);
});

it.each(['fresh', 'stale'] as const)('R-25 refreshes duelPick after mercy (%s card)', async choice => {
  const state = table([['w-d6','g0','r8','b-counter'], ['b7','b4'], ['y3']], 'r2', ['g9','r-counter','w-d10']);
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  state.rules.mercyRedraw = 3;
  const original = state.seats[0].hand[2].id;
  const picks: DuelPick[] = [];
  const run = turn(state, [], req => {
    if (req.seat !== 0) return {cardIds: [req.candidates[0].id]};
    picks.push(req);
    if (picks.length === 1) return {coin: 'mercy'};
    return {cardIds: [choice === 'fresh' ? req.candidates[0].id : original]};
  });
  if (choice === 'fresh') {
    const {events} = await run;
    expect(events.filter(e => e.type === 'duelPicked').map(e => e.seat)).toEqual([0,1]);
    expect(events.find(e => e.type === 'duelRevealed')).toMatchObject({
      actorCard: {color: 'G', value: 9}, targetCard: {color: 'B', value: 7},
    });
  } else {
    await expect(run).rejects.toThrow(/duelPick.*候选范围/);
  }
  expect(picks.map(r => r.candidates.map(cardImageKey))).toEqual([['r8'],['g9']]);
  expect(picks[1].id).toBeGreaterThan(picks[0].id);
  expect(picks[0].coinActions).toContain('mercy');
  expect(picks[1].coinActions).not.toContain('mercy');
  expect(state.publicPool).toBe(1);
});

it.each([
  ['duplicate', /duelPick.*重复/],
  ['two cards', /duelPick.*必须扣一张彩色数字牌/],
  ['wrong reply', /duelPick.*cardIds/],
] as const)('R-22 rejects an invalid duelPick (%s)', async (kind, message) => {
  const state = scenario(0, [['r8','r3'], ['b7','b4'], ['y3']], 'w-d6');
  await expect(turn(state, [], req => {
    const [a,b] = req.candidates;
    if (kind === 'wrong reply') return {optionKey: 'pass'};
    return {cardIds: [a.id, kind === 'duplicate' ? a.id : b.id]};
  })).rejects.toThrow(message);
});

it('R-22/RV-016 rejects an empty duelPick when a colored number is held', async () => {
  const state = scenario(0, [['r8','r3'], ['b7','b4'], ['y3']]);
  await expect(turn(state, [], () => ({cardIds: []}))).rejects.toThrow(/duelPick.*必须扣一张彩色数字牌/);
});

it('R-22/RV-016 skips the absent number, publishes both picks and scores it as zero', async () => {
  const state = scenario(0, [['r-ban','r-counter'], ['b1','b4'], ['y3']]);
  const {events, requests} = await turn(state);
  expect(requests.filter(r => r.type === 'duelPick').map(r => r.seat)).toEqual([1]);
  expect(events.filter(e => e.type === 'duelPicked')).toEqual([{type:'duelPicked', seat:0}, {type:'duelPicked', seat:1}]);
  expect(events.find(e => e.type === 'duelRevealed')).toMatchObject({actorCard:null, targetCard:{value:1}});
  expect(events.find(e => e.type === 'duelResult')).toMatchObject({winner:1, loser:0});
});

it('R-22/R-25 skips the retry after mercy replaces the last numeric candidate', async () => {
  const state = table([['w-d6','g0','r8','b-counter'], ['b7','b4'], ['y3']], 'r2', ['r-counter']);
  state.rules.firstRoundProtection = false;
  state.rules.turnCap = 1;
  state.rules.mercyRedraw = 1;
  const {requests, events} = await turn(state, [], req => req.seat === 0 && req.coinActions.includes('mercy')
    ? {coin:'mercy'} : {cardIds:req.candidates.slice(0, 1).map(c => c.id)});
  expect(requests.filter(r => r.type === 'duelPick').map(r => r.seat)).toEqual([0,1]);
  expect(events.find(e => e.type === 'duelRevealed')).toMatchObject({actorCard:null, targetCard:{value:7}});
});
