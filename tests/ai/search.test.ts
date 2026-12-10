import { afterEach, expect, it, vi } from 'vitest';
import { table } from '../helpers/table';
import { createGame, legalPlays, toPlayerView, type DecisionRequest } from '../../src/engine';
import { rankSearchOptions, rankSearchOptionsWithRollouts, searchOptionsWithRollouts, createSearchAgent } from '../../src/ai/search';
import { createHeuristicAgent } from '../../src/ai/heuristic';
import { sampleInformationSet } from '../../src/ai/sampling';

afterEach(() => vi.restoreAllMocks());

function playRequest(view: ReturnType<typeof toPlayerView>): Extract<DecisionRequest, { type: 'play' }> {
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  if (!options.length || view.seat === null) throw new Error('测试局面没有合法出牌');
  return {
    type: 'play', id: 1, seat: view.seat, person: view.seats[view.seat].person,
    prompt: '', coinActions: [], afterDraw: false, options,
  };
}

it('R-29 信息集抽样只由 PlayerView 决定', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1000);
  const state = table([['r3', 'w-d6'], ['b1', 'g2'], ['g8', 'y7'], ['r1', 'y2']]);
  const actor = state.current;
  const viewBefore = toPlayerView(state, actor);
  const sampleBefore = sampleInformationSet(viewBefore, 29);
  const request = playRequest(viewBefore);
  const rankedBefore = rankSearchOptions(viewBefore, request, { seed: 29, samples: 24, timeBudgetMs: 30 });

  [state.seats[1].hand, state.seats[2].hand] = [state.seats[2].hand, state.seats[1].hand];
  const viewAfter = toPlayerView(state, actor);
  const sampleAfter = sampleInformationSet(viewAfter, 29);
  const rankedAfter = rankSearchOptions(viewAfter, request, { seed: 29, samples: 24, timeBudgetMs: 30 });

  expect(viewAfter.seats.map(seat => seat.handCount)).toEqual(viewBefore.seats.map(seat => seat.handCount));
  expect(sampleAfter).toEqual(sampleBefore);
  expect(rankedAfter).toEqual(rankedBefore);
});

it('高手搜索为每个合法选项返回有限的访问统计', () => {
  const state = createGame({ seed: 7, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  const ranked = rankSearchOptions(view, request, { seed: 7, samples: 12, timeBudgetMs: 30 });
  expect(ranked.map(row => row.optionKey).sort()).toEqual(request.options.map(option => option.key).sort());
  expect(ranked.every(row => Number.isFinite(row.score) && row.visits > 0)).toBe(true);
});

it('R-29 搜索使用注入时钟而不是隐式墙钟', () => {
  const state = createGame({ seed: 70, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  vi.spyOn(Date, 'now').mockImplementation(() => { throw new Error('不应读取全局墙钟'); });
  const ranked = rankSearchOptions(view, request, {
    seed: 70, samples: 4, timeBudgetMs: 30, clock: () => 1000,
  });
  expect(ranked).toHaveLength(request.options.length);
  expect(ranked.every(row => row.visits === 4)).toBe(true);
});

it('大师搜索可注入先验并返回真实 rollout visits', async () => {
  const state = createGame({ seed: 71, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  const targetKey = request.options[request.options.length - 1].key;
  const base = rankSearchOptions(view, request, {seed: 71, samples: 2, clock: () => 1000});
  const withPrior = rankSearchOptions(view, request, {
    seed: 71, samples: 2, clock: () => 1000,
    prior: {[targetKey]: 25}, priorWeight: 2,
  });
  const baseTarget = base.find(row => row.optionKey === targetKey);
  const priorTarget = withPrior.find(row => row.optionKey === targetKey);
  if (!baseTarget || !priorTarget) throw new Error('先验目标动作没有排序结果');
  expect(priorTarget.score - baseTarget.score).toBeCloseTo(50, 8);

  let valueCalls = 0;
  const detailed = await searchOptionsWithRollouts(view, request, {
    seed: 71, samples: 1, rolloutSamples: 1, candidateLimit: 1, timeBudgetMs: 120,
    value: () => { valueCalls += 1; return 0.5; },
  });
  expect(detailed.rollouts).toBeGreaterThan(0);
  expect(detailed.ranked.some(row => row.visits > 0)).toBe(true);
  expect(valueCalls).toBeGreaterThan(0);
});

it('高手 Agent 将真实访问排名交给 onSearch，并可使用 guide', async () => {
  const state = createGame({ seed: 72, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  const reports: Array<readonly { optionKey: string; score: number; visits: number }[]> = [];
  const bot = createSearchAgent({
    seed: 72, timeBudgetMs: 120, samples: 1, clock: () => 1000,
    guide: () => ({rolloutSamples: 4, candidateLimit: 2}),
    onSearch: (_view, _request, ranking) => reports.push(ranking),
  });
  await bot.decide(request, view);
  expect(reports.length).toBeGreaterThan(0);
  const visited = reports[0].filter(row => row.visits > 0);
  expect(visited.length).toBeGreaterThan(1);
  expect(Math.max(...visited.map(row => row.visits))).toBeGreaterThan(Math.min(...visited.map(row => row.visits)));
});

it('高手 Agent 在决策前响应中止信号', async () => {
  const state = createGame({ seed: 8, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  const bot = createSearchAgent({ seed: 8, timeBudgetMs: 20, samples: 8 });
  const signal = { aborted: true, addEventListener() {}, removeEventListener() {} };
  await expect(bot.decide(request, view, signal)).rejects.toThrow('对局已中止');
});

it('搜索首个静态样本到期时停止并保留有限默认分', () => {
  const state = createGame({ seed: 99, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  let calls = 0;
  const ranked = rankSearchOptions(view, request, {
    seed: 99, samples: 48, timeBudgetMs: 40,
    clock: () => calls++ === 0 ? 1000 : 2000,
  });
  expect(ranked).toHaveLength(request.options.length);
  expect(ranked.every(row => Number.isFinite(row.score) && row.visits === 0)).toBe(true);
});

it('高手搜索的前排动作经过真实引擎分支访问', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1000);
  const state = table([['r3'], ['y1'], ['b2']]);
  const actor = state.current;
  const view = toPlayerView(state, actor);
  const request = playRequest(view);
  const ranked = await rankSearchOptionsWithRollouts(view, request, { seed: 1, samples: 4, timeBudgetMs: 120 });
  expect(ranked.length).toBe(request.options.length);
  expect(ranked.some(row => row.visits > 0)).toBe(true);
});

it('真实引擎搜索共享 guide 预算并在到期时精确回退标准策略', async () => {
  const state = createGame({ seed: 2, players: 4 });
  const view = toPlayerView(state, state.current);
  const request = playRequest(view);
  let now = 1000;
  const expert = createSearchAgent({
    seed: 2, samples: 256, timeBudgetMs: 20, clock: () => now,
    guide: () => {
      now = 2000;
      return {rolloutSamples: 8, candidateLimit: 4};
    },
  });
  const standard = createHeuristicAgent({ seed: (2 ^ 0x3c6e_f372) >>> 0 });
  const expected = await standard.decide(request, view);
  const actual = await expert.decide(request, view);
  expect(actual).toEqual(expected);
});
