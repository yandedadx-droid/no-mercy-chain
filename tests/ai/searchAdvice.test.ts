import { expect, it, vi } from 'vitest';
import { responseOptions } from '../../src/engine/chain';
import { buildDeck, createGame, legalPlays, toPlayerView, type Card, type DecisionRequest } from '../../src/engine';
import { advise, adviseAsync, type AdviceWorkerLike } from '../../src/ai/advisor';
import { rankSearchAdvice } from '../../src/ai/searchAdvice';
import { rankSearchOptions } from '../../src/ai/search';
import type { PublicCards } from '../../src/ai/publicCards';

function playRequest(view: ReturnType<typeof toPlayerView>): Extract<DecisionRequest, { type: 'play' }> {
  if (view.seat === null) throw new Error('建议测试需要玩家座位');
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  if (!options.length) throw new Error('建议测试没有合法出牌');
  return {type: 'play', id: 1, seat: view.seat, person: view.seats[view.seat].person,
    prompt: '', coinActions: [], afterDraw: false, options};
}

function controlledPlay(targetCard: Card) {
  const deck = buildDeck('simple');
  const attack = deck.find(card => card.kind === 'plus2' && card.color === 'R');
  const plain = deck.find(card => card.kind === 'num' && card.color === 'R' && card.value === 1);
  const top = deck.find(card => card.kind === 'num' && card.color === 'R' && card.value === 0);
  if (!attack || !plain || !top) throw new Error('测试牌组缺少固定牌');
  const used = new Set([attack.id, plain.id, top.id, targetCard.id]);
  const state = createGame({seed: 101, players: 3, humanSeat: null, firstSeat: 0});
  state.current = 0;
  state.direction = 1;
  state.currentColor = 'R';
  state.currentSymbol = 0;
  state.seats[0].hand = [attack, plain];
  state.seats[1].hand = [targetCard];
  state.seats[2].hand = [];
  state.discardPile = [top];
  state.drawPile = deck.filter(card => !used.has(card.id));
  const view = toPlayerView(state, 0);
  const request = playRequest(view);
  const publicCards: PublicCards = {
    discard: [top],
    hands: new Map([[1, [targetCard]]]),
  };
  return {view, request, publicCards, attackKey: `play:${attack.id}`};
}

it('G-17 同步一步建议覆盖全部合法出牌', () => {
  const state = createGame({seed: 45, players: 4});
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  const rows = rankSearchAdvice(view, request, {seed: 45, samples: 2, timeBudgetMs: 20});
  expect(rows.map(row => row.optionKey).sort()).toEqual(request.options.map(option => option.key).sort());
  expect(rows.every(row => Number.isFinite(row.score) && row.visits >= 0)).toBe(true);
});

it('G-17 同步一步建议使用真实连锁回应选项', () => {
  const state = createGame({seed: 46, players: 4});
  const seat = state.current;
  const deliverer = (seat + 3) % 4;
  state.chain = {total: 2, target: seat, deliverer, initiator: deliverer, lastAdder: deliverer,
    locked: false, verdictColor: null, protected: [], steps: []};
  const view = toPlayerView(state, seat);
  const options = responseOptions(state, state.chain);
  const request = {type: 'respond', id: 2, seat, person: view.seats[seat].person,
    prompt: '', coinActions: [], chain: view.chain!, options} as const;
  const rows = rankSearchAdvice(view, request, {seed: 46, samples: 2, timeBudgetMs: 20});
  expect(rows.map(row => row.optionKey).sort()).toEqual(options.map(option => option.key).sort());
  expect(rows.every(row => Number.isFinite(row.score))).toBe(true);
});

it('G-17 帮助下家清手的攻击动作应被一步搜索降分', () => {
  const deck = buildDeck('simple');
  const targetCard = deck.find(card => card.kind === 'dodge');
  if (!targetCard) throw new Error('测试牌组缺少闪');
  const {view, request, publicCards, attackKey} = controlledPlay(targetCard);
  const searchOptions = {seed: 202, samples: 2, timeBudgetMs: 8, publicCards};
  const staticRow = rankSearchOptions(view, request, searchOptions).find(row => row.optionKey === attackKey);
  const adviceRow = rankSearchAdvice(view, request, {...searchOptions, timeBudgetMs: 20})
    .find(row => row.optionKey === attackKey);
  if (!staticRow || !adviceRow) throw new Error('固定攻击动作没有排序结果');
  expect(adviceRow.score).toBeLessThan(staticRow.score);
});

it('G-17 无解硬接与可回应的下家在一步搜索中方向相反', () => {
  const deck = buildDeck('simple');
  const noResponseCard = deck.find(card => card.kind === 'num' && card.color === 'Y' && card.value === 1);
  const responseCard = deck.find(card => card.kind === 'dodge');
  if (!noResponseCard || !responseCard) throw new Error('测试牌组缺少比较牌');
  const forcedTake = controlledPlay(noResponseCard);
  const canRespond = controlledPlay(responseCard);
  const searchOptions = {seed: 203, samples: 2, timeBudgetMs: 8};
  const noResponsePublic = {...searchOptions, publicCards: forcedTake.publicCards};
  const responsePublic = {...searchOptions, publicCards: canRespond.publicCards};
  const staticTake = rankSearchOptions(forcedTake.view, forcedTake.request, noResponsePublic)
    .find(row => row.optionKey === forcedTake.attackKey);
  const adviceTake = rankSearchAdvice(forcedTake.view, forcedTake.request, {...noResponsePublic, timeBudgetMs: 20})
    .find(row => row.optionKey === forcedTake.attackKey);
  const staticResponse = rankSearchOptions(canRespond.view, canRespond.request, responsePublic)
    .find(row => row.optionKey === canRespond.attackKey);
  const adviceResponse = rankSearchAdvice(canRespond.view, canRespond.request, {...responsePublic, timeBudgetMs: 20})
    .find(row => row.optionKey === canRespond.attackKey);
  if (!staticTake || !adviceTake || !staticResponse || !adviceResponse) throw new Error('固定攻击动作没有排序结果');
  expect(adviceTake.score).toBeGreaterThan(staticTake.score);
  expect(adviceResponse.score).toBeLessThan(staticResponse.score);
});

it('R-29 一步建议只依赖公开视图', () => {
  const state = createGame({seed: 47, players: 4});
  const actor = state.current;
  const original = toPlayerView(state, actor);
  const request = playRequest(original);
  const clock = () => 1_000_000;
  const before = rankSearchAdvice(original, request, {seed: 47, samples: 1, timeBudgetMs: 20, clock});
  for (let seat = 0; seat < state.seats.length; seat += 1) {
    if (seat === actor) continue;
    state.seats[seat].hand = state.seats[seat].hand.map((card, index) => ({
      id: 2000 + seat * 20 + index, kind: 'deathEye', color: null, value: null,
    }));
  }
  const after = toPlayerView(state, actor);
  expect(after).toEqual(original);
  expect(rankSearchAdvice(after, request, {seed: 47, samples: 1, timeBudgetMs: 20, clock})).toEqual(before);
});

it('同步一步建议使用注入时钟在截止点停止，而不依赖墙钟', () => {
  const state = createGame({seed: 48, players: 4});
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  let calls = 0;
  const clock = () => calls++ === 0 ? 1_000 : 1_100;
  const rows = rankSearchAdvice(view, request, {seed: 48, samples: 1, timeBudgetMs: 5, clock});
  expect(calls).toBeGreaterThanOrEqual(2);
  expect(rows.every(row => row.visits === 0 && Number.isFinite(row.score))).toBe(true);
});

it('G-17 异步搜索建议使用 Worker，并保留中文理由和合法选项', async () => {
  const state = createGame({seed: 49, players: 4});
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  let posted = false;
  let terminated = false;
  const worker: AdviceWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      posted = true;
      queueMicrotask(() => this.onmessage?.({data: {
        id: message.id,
        scores: message.request.options.map((option, index) => ({
          optionKey: option.key, score: 100 - index, visits: 1,
        })),
      }}));
    },
    terminate() { terminated = true; },
  };
  const rows = await adviseAsync(view, request, {
    method: 'search', seed: 49, budgetMs: 50, clock: () => 1_000,
    workerFactory: () => worker,
  });
  expect(posted).toBe(true);
  expect(terminated).toBe(true);
  expect(rows.map(row => row.optionKey).sort()).toEqual(request.options.map(option => option.key).sort());
  expect(rows.every(row => /[\u3400-\u9fff]/u.test(row.reason))).toBe(true);
});

it('G-17 异步搜索按绝对截止线拒绝迟到 Worker 消息', async () => {
  const state = createGame({seed: 51, players: 4});
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  let postedId: number | undefined;
  let postedDeadline = 0;
  let lateChecks = 0;
  let terminated = false;
  const worker: AdviceWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message) { postedId = message.id; postedDeadline = message.options.deadlineAt; },
    terminate() { terminated = true; },
  };
  const pending = adviseAsync(view, request, {
    method: 'search', seed: 51, budgetMs: 50,
    clock: () => postedId === undefined ? 1_000 : lateChecks++ === 0 ? 1_049 : 1_050,
    workerFactory: () => worker,
  });
  expect(postedId).toBeDefined();
  expect(postedDeadline).toBeGreaterThan(Date.now());
  worker.onmessage?.({data: {
    id: postedId!, scores: request.options.map((option, index) => ({
      optionKey: option.key, score: 10_000 - index, visits: 1,
    })),
  }});
  const rows = await pending;
  const modelRows = advise(view, request, {method: 'model'});
  expect(terminated).toBe(true);
  expect(rows.map(row => row.optionKey)).toEqual(modelRows.map(row => row.optionKey));
  expect(rows.map(row => row.score)).toEqual(modelRows.map(row => row.score));
});

it('G-17 异步搜索硬截止后终止 Worker 并直接回退模型排序', async () => {
  vi.useFakeTimers();
  try {
    const state = createGame({seed: 50, players: 4});
    const view = toPlayerView(state, state.current);
    const request = playRequest(view);
    let terminated = false;
    const worker: AdviceWorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage() {},
      terminate() { terminated = true; },
    };
    const pending = adviseAsync(view, request, {
      method: 'search', seed: 50, budgetMs: 50, clock: () => 1_000,
      workerFactory: () => worker,
    });
    await vi.advanceTimersByTimeAsync(50);
    const rows = await pending;
    const modelRows = advise(view, request, {method: 'model'});
    expect(terminated).toBe(true);
    expect(rows.map(row => row.optionKey)).toEqual(modelRows.map(row => row.optionKey));
    expect(rows.map(row => row.score)).toEqual(modelRows.map(row => row.score));
  } finally {
    vi.useRealTimers();
  }
});
