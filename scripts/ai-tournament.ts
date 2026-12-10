import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createAgent, levels, seatPersonality, type Level } from '../src/ai';
import { strengthGuide } from '../src/ai/modelSearchGuide';
import type { ModelWeights } from '../src/ai/model/infer';
import { PublicCardHistory } from '../src/ai/publicCards';
import { assertInvariants, createGame, eventForSeat, runGame } from '../src/engine';
import { emptyTally, integer, parallelJobs, partition, tallyDeal, tournamentSummary } from './ai-evaluation';

const {values} = parseArgs({options: {
  deals: {type: 'string', default: '500'}, seed: {type: 'string', default: '3100000'},
  left: {type: 'string'}, right: {type: 'string'}, workers: {type: 'string', default: '1'},
  start: {type: 'string'}, weights: {type: 'string'}, all: {type: 'boolean'},
}});
const seed = integer(values.seed, 'seed', 0), deals = integer(values.deals, 'deals', 1);
const workers = integer(values.workers, 'workers', 1, 64);
const start = integer(values.start ?? '0', 'start', 0);
if (seed + start + deals - 1 > 0xffffffff) throw Error('种子范围溢出');

const checkpoint = values.weights ? await readFile(values.weights) : undefined;
const masterGuide = checkpoint ? strengthGuide(JSON.parse(checkpoint.toString('utf8')) as ModelWeights) : undefined;

async function play(left: Level, right: Level, start: number, count: number) {
  const tally = emptyTally();
  for (let deal = start; deal < start + count; deal++) {
    const gameSeed = seed + deal;
    const points: [number, number] = [0, 0];
    for (const exchange of [0, 1] as const) {
      const state = createGame({players: 4, seed: gameSeed, humanSeat: null});
      const history = new PublicCardHistory();
      const isLeft = (person: number) => (person === 0 || person === 1 + deal % 3) !== Boolean(exchange);
      const agents = state.persons.map((_, person) => createAgent(isLeft(person) ? left : right,
        ((gameSeed ^ 0xa5a5a5a5) + person * 0x9e3779b9) >>> 0, seatPersonality(gameSeed, person), history.current, masterGuide ? {guide: masterGuide} : undefined));
      const {winners} = await runGame(state, {agents, onEvent: (e, table) =>
        history.observe(eventForSeat(e, null), table.discardPile.at(-1))});
      assertInvariants(state);
      points[exchange] = winners.filter(isLeft).length / winners.length;
    }
    tallyDeal(tally, points);
  }
  return tally;
}

const pairs = levels.flatMap((left, i) => levels.slice(i + 1).map(right => ({left, right})))
  .filter(({left, right}) => (values.all || (values.left && values.right) || levels.indexOf(right) === levels.indexOf(left) + 1)
    && (!values.left || left === values.left) && (!values.right || right === values.right));
if (!pairs.length) throw Error('无效的难度组合，按由低到高指定 --left 和 --right');
for (const {left, right} of pairs) {
  if (values.start !== undefined) {
    console.log(JSON.stringify(await play(left, right, start, deals)));
    continue;
  }
  const before = performance.now();
  const parts = workers === 1 ? [await play(left, right, 0, deals)] :
    await parallelJobs<ReturnType<typeof emptyTally>>(import.meta.url, partition(deals, workers).map(range =>
      ['--left', left, '--right', right, '--start', String(range.start), '--deals', String(range.count), '--seed', String(seed),
        ...(values.weights ? ['--weights', values.weights] : [])]));
  const total = emptyTally();
  for (const part of parts) for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += part[k];
  const weightsSHA256 = right === 'master' ? createHash('sha256')
    .update(checkpoint ?? await readFile(new URL('../src/ai/model/weights.json', import.meta.url))).digest('hex') : undefined;
  console.log(JSON.stringify({left, right, seed, workers, weightsSHA256, seconds: (performance.now() - before) / 1000, ...tournamentSummary(total)}));
}
