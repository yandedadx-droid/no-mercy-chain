import { parseArgs } from 'node:util';
import { advise, adviseAsync, createAgent } from '../src/ai';
import { rankOptions } from '../src/ai/model/infer';
import { PublicCardHistory } from '../src/ai/publicCards';
import { rankSearchAdvice } from '../src/ai/searchAdvice';
import { createGame, eventForSeat, runGame, type Agent, type DecisionRequest } from '../src/engine';

const {values} = parseArgs({options: {
  games: {type: 'string', default: '64'}, seed: {type: 'string', default: '4100000'},
}});
const games = Number(values.games), seed = Number(values.seed);
if (!(Number.isSafeInteger(games) && games > 0 && Number.isSafeInteger(seed))) throw Error('需要整数种子和正整数局数');
const inference: number[] = [], modelAdvice: number[] = [], searchAdvice: number[] = [], asyncSearchAdvice: number[] = [];
const expertDecisions: number[] = [];
let maxOptions = 0;
const worst = new Map<number[], {ms: number; cpuMs: number; seed: number; type: string; options: number}>();
function record(timings: number[], ms: number, cpu: NodeJS.CpuUsage, game: number, req: DecisionRequest) {
  timings.push(ms);
  if (ms > (worst.get(timings)?.ms ?? -1)) {
    const used = process.cpuUsage(cpu);
    worst.set(timings, {ms, cpuMs: (used.user + used.system) / 1000, seed: game,
      type: req.type, options: 'options' in req ? req.options.length : 0});
  }
}
function measure(timings: number[], game: number, req: DecisionRequest, action: () => unknown) {
  const cpu = process.cpuUsage();
  const start = performance.now();
  action();
  record(timings, performance.now() - start, cpu, game, req);
}
async function measureAsync(timings: number[], game: number, req: DecisionRequest, action: () => Promise<unknown>) {
  const cpu = process.cpuUsage();
  const start = performance.now();
  await action();
  record(timings, performance.now() - start, cpu, game, req);
}
for (let i = 0; i < games; i++) {
  const state = createGame({seed: (seed + i) >>> 0, players: 3 + i % 4, humanSeat: null});
  const history = new PublicCardHistory();
  const agents = state.persons.map((_, p): Agent => {
    const bot = createAgent('standard', seed + i + p);
    const expert = createAgent('expert', seed + i + p, undefined, history.current);
    return { pollCoin: bot.pollCoin, async decide(req, view) {
      if ('options' in req) {
        maxOptions = Math.max(maxOptions, req.options.length);
        measure(inference, seed + i, req, () => rankOptions(req, view));
      }
      measure(modelAdvice, seed + i, req, () => advise(view, req));
      if (req.type === 'play' || req.type === 'respond') {

        measure(searchAdvice, seed + i, req,
          () => rankSearchAdvice(view, req, {seed: seed + i, samples: 2, timeBudgetMs: 50,
            publicCards: history.current()}));
        await measureAsync(asyncSearchAdvice, seed + i, req,
          () => adviseAsync(view, req, {method: 'search', budgetMs: 50, publicCards: history.current()}));
      }
      const cpu = process.cpuUsage();
      const before = performance.now();
      await expert.decide(req, view);
      record(expertDecisions, performance.now() - before, cpu, seed + i, req);
      return bot.decide(req, view);
    }};
  });
  await runGame(state, {agents, onEvent: e => history.observe(eventForSeat(e, null))});
}
function stats(times: number[]) {
  times.sort((a, b) => a - b);
  return {n: times.length, p95: times[Math.ceil(0.95 * times.length) - 1], max: times.at(-1), worst: worst.get(times)};
}
console.log(JSON.stringify({games, seed, maxOptions, workerAvailable: typeof Worker !== 'undefined',
  expert: stats(expertDecisions), inference: stats(inference), modelAdvice: stats(modelAdvice),
  searchAdvice: stats(searchAdvice), asyncSearchAdvice: stats(asyncSearchAdvice)}));
