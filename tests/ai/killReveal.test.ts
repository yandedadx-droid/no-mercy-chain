import { expect, it } from 'vitest';
import * as ai from '../../src/ai';
import { lastLegendTakeWins } from '../../src/ai/killReveal';
import { createHeuristicAgent } from '../../src/ai/heuristic';
import { runGame } from '../../src/engine';
import { responseOptions, startChain } from '../../src/engine/chain';
import type { Agent, DecisionRequest, RespondOption } from '../../src/engine/decisions';
import type { GameEvent } from '../../src/engine/events';
import { GameRuntime } from '../../src/engine/runtime';
import type { ChainPublic } from '../../src/engine/types';
import { toPlayerView } from '../../src/engine/view';
import { table } from '../helpers/table';

const base = { id: 1, prompt: '' };

function respondRequest(seat: number, chain: ChainPublic, options: readonly RespondOption[], coinActions: readonly ('mercy' | 'malice')[] = []) {
  return {...base, type: 'respond' as const, seat, person: 0, chain, coinActions, options} as const;
}

function reviewCase(level: ai.Level, seed = 7) {
  const state = table([['w-d10', 'r4'], ['w-d10', 'r5'], ['w-deatheye']]);
  state.persons[state.seats[2].person].coins = 1;
  const holder = ai.createAgent(level, seed, 'guardian');
  let holderReply: unknown;
  const agents = [0, 1, 2].map((seat): Agent => {
    const fallback = createHeuristicAgent({seed: seat + 31});
    if (seat === 2) {
      return {
        pollCoin: holder.pollCoin?.bind(holder),
        async decide(request: DecisionRequest, view, signal) {
          const reply = await holder.decide(request, view, signal);
          if (request.type === 'respond' && request.seat === 2) holderReply = reply;
          return reply;
        },
      };
    }
    return {
      pollCoin: fallback.pollCoin?.bind(fallback),
      async decide(request: DecisionRequest, view, signal) {

        if (seat === 0 && request.type === 'play') {
          const wild = view.hand.find(card => card.kind === 'wild10');
          if (wild) return {optionKey: request.options.find(option => option.cardId === wild.id && option.carryId === null)!.key};
        }
        if (seat === 1 && request.type === 'respond') {
          const option = request.options.find(item => item.cardId !== null);
          if (option) return {optionKey: option.key};
        }
        if (request.type === 'color') return {optionKey: 'R'};
        return fallback.decide(request, view, signal);
      },
    };
  });
  return {state, agents, holderReply: () => holderReply};
}

it.each(ai.levels)('R-17/R-19 item 13: %s takes a certain lethal chain with a last Death Eye and wins', async level => {
  const {state, agents, holderReply} = reviewCase(level);
  const events: GameEvent[] = [];
  const result = await runGame(state, {agents, onEvent: event => { events.push(event); }});
  expect(holderReply()).toEqual({optionKey: 'take'});
  expect(events.some(event => event.type === 'mercyUsed')).toBe(false);
  expect(events.some(event => event.type === 'saveRevealed' && event.seat === 2 && event.card.kind === 'deathEye'))
    .toBe(true);
  expect(result.reason).toBe('emptyHand');
  expect(result.winners).toEqual([state.seats[2].person]);
});

it('R-17/R-19 item 13: the shared advice ranks the winning take first', () => {
  const {state} = reviewCase('standard');

  const chain: ChainPublic = {total: state.killLine, locked: false, target: 2, initiator: 0,
    deliverer: 1, lastAdder: 1, protected: [], verdictColor: null, steps: []};
  state.chain = chain;
  state.persons[state.seats[2].person].coins = 1;
  const view = toPlayerView(state, 2);
  const options = responseOptions(state, chain);
  expect(options.map(option => option.key)).toEqual(['take']);
  const request = {...base, id: 2, type: 'respond' as const, seat: 2, person: view.seats[2].person,
    chain, coinActions: ['mercy'] as const, options} as const;
  const rows = ai.advise(view, request);
  expect(rows.map(row => row.optionKey)).toEqual(['take']);
  expect(rows[0].reason).toContain('死亡之眼');
});

it.each(['standard', 'expert', 'master'] as const)(
  'R-02: %s does not count a last Last Stand as a take-to-win in its own chain', async level => {
    const state = table([['w-laststand'], ['r1'], ['g1']], 'r2');
    state.direction = 1;
    const chain: ChainPublic = {total: state.killLine, locked: false, target: 0, initiator: 0,
      deliverer: 2, lastAdder: 2, verdictColor: null, protected: [1, 2], steps: []};
    state.chain = chain;
    state.persons[state.seats[0].person].coins = 1;
    const view = toPlayerView(state, 0);
    const options = responseOptions(state, chain);

    expect(options.map(option => option.key)).toEqual(['take']);
    const request = respondRequest(0, chain, options, ['mercy']);
    expect(lastLegendTakeWins({...request, person: view.seats[0].person}, view)).toBe(false);
    expect(await ai.createAgent(level, 4, 'guardian').decide(
      {...request, person: view.seats[0].person}, view)).toEqual({coin: 'mercy'});
  });

it.each(['standard', 'expert', 'master'] as const)(
  'R-19: %s plays a last Last Stand as a chain response and wins before any backlash', async level => {
    const state = table([['r1'], ['w-laststand'], ['g1']], 'r2');
    const events: GameEvent[] = [];
    const idle: Agent = {async decide() { throw new Error('unexpected decision'); }};
    const runtime = new GameRuntime(state, {
      agents: [idle, ai.createAgent(level, 5, 'guardian'), idle],
      onEvent: event => { events.push(event); },
    });
    const taker = await startChain(runtime, 0, {
      card: state.discardPile[0], carry: null, total: state.killLine, locked: false, verdictColor: null,
    });
    expect(taker).toBeNull();
    expect(state.result?.reason).toBe('emptyHand');
    expect(state.result?.winners).toEqual([state.seats[1].person]);
    expect(events.some(event => event.type === 'saveRevealed')).toBe(false);
    expect(events.some(event => event.type === 'backlash')).toBe(false);
    expect(state.discardPile.some(card => card.kind === 'lastStand')).toBe(true);
  });

it.each(['standard', 'expert', 'master'] as const)(
  'R-19/R-02: %s also prefers a last Last Stand response when it started the chain', async level => {
    const state = table([['w-laststand'], ['r1'], ['g1']], 'r2');
    state.direction = 1;
    const chain: ChainPublic = {total: state.killLine, locked: false, target: 0, initiator: 0,
      deliverer: 2, lastAdder: 2, verdictColor: null, protected: [], steps: []};
    state.chain = chain;
    const view = toPlayerView(state, 0);
    const options = responseOptions(state, chain);

    const lastStand = options.find(option => option.cardId !== null)!;
    expect(lastStand).toBeDefined();
    expect(await ai.createAgent(level, 6, 'guardian').decide(
      {...respondRequest(0, chain, options), person: view.seats[0].person}, view))
      .toEqual({optionKey: lastStand.key});
  });

it('R-01/R-27: a short pile does not make a last Death Eye a certain take-to-win', async () => {
  const state = table([['r1'], ['w-deatheye'], ['g1']], 'r2');
  state.drawPile.length = state.killLine - 1;
  state.discardPile.length = 1;
  const chain: ChainPublic = {total: state.killLine, locked: false, target: 1, initiator: 0,
    deliverer: 0, lastAdder: 0, verdictColor: null, protected: [], steps: []};
  state.chain = chain;
  const view = toPlayerView(state, 1);
  const options = responseOptions(state, chain);
  const request = respondRequest(1, chain, options);
  expect(options.map(option => option.key)).toEqual(['take']);
  expect(lastLegendTakeWins({...request, person: view.seats[1].person}, view)).toBe(false);
  expect(await createHeuristicAgent({seed: 1}).decide({...request, person: view.seats[1].person}, view))
    .toEqual({optionKey: 'take'});

  const events: GameEvent[] = [];
  const idle: Agent = {async decide() { throw new Error('unexpected decision'); }};
  const runtime = new GameRuntime(state, {
    agents: [idle, createHeuristicAgent({seed: 1}), idle],
    onEvent: event => { events.push(event); },
  });
  await startChain(runtime, 0, {
    card: state.discardPile[0], carry: null, total: state.killLine, locked: false, verdictColor: null,
  });
  expect(state.result).toBeNull();
  expect(state.seats[1].hand).toHaveLength(state.killLine);
  expect(events.some(event => event.type === 'killMoment')).toBe(false);
  expect(events.some(event => event.type === 'saveRevealed')).toBe(false);
});

it('R-17/R-19: the take-to-win predicate needs one legend, certainty, and R-02', () => {
  const chain: ChainPublic = {total: 20, locked: false, target: 1, initiator: 0,
    deliverer: 0, lastAdder: 0, verdictColor: null, protected: [], steps: []};
  const eye = table([['r1'], ['w-deatheye'], ['g1']], 'r2');
  const eyeRequest = respondRequest(1, chain, []);
  expect(lastLegendTakeWins({...eyeRequest, person: 1}, toPlayerView(eye, 1))).toBe(true);
  eye.drawPile.length = 19;
  expect(lastLegendTakeWins({...eyeRequest, person: 1}, toPlayerView(eye, 1))).toBe(false);

  const own = table([['w-laststand'], ['r1'], ['g1']], 'r2');
  const ownChain: ChainPublic = {...chain, target: 0, initiator: 0, deliverer: 2, protected: [1, 2]};
  expect(lastLegendTakeWins({...respondRequest(0, ownChain, []), person: 0}, toPlayerView(own, 0))).toBe(false);

  const other = table([['r1'], ['w-laststand'], ['g1']], 'r2');
  expect(lastLegendTakeWins({...respondRequest(1, chain, []), person: 1}, toPlayerView(other, 1))).toBe(true);

  const extra = table([['r1'], ['w-deatheye', 'g1'], ['y1']], 'r2');
  expect(lastLegendTakeWins({...respondRequest(1, chain, []), person: 1}, toPlayerView(extra, 1))).toBe(false);
});
