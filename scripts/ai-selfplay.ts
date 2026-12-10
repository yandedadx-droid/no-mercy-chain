import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { createGzip } from 'node:zlib';
import { createAgent, seatPersonality } from '../src/ai/agents';
import { strengthGuide } from '../src/ai/modelSearchGuide';
import { encodeOption, encodeState, type ModelWeights } from '../src/ai/model/infer';
import { PublicCardHistory } from '../src/ai/publicCards';
import { assertInvariants, createGame, eventForSeat, runGame } from '../src/engine';
import { integer, parallelJobs, partition } from './ai-evaluation';

const {values} = parseArgs({options: {
  games: {type: 'string', default: '200'}, players: {type: 'string', default: '3,4,5,6'},
  seed: {type: 'string', default: '72022'}, policy: {type: 'string', default: 'search'},
  output: {type: 'string', default: 'tools/ai/data/expert-iteration'}, weights: {type: 'string'},
  workers: {type: 'string', default: '1'}, start: {type: 'string'},
}});
const games = integer(values.games, 'games', 1, 1_000_000), seed = integer(values.seed, 'seed', 0);
const workers = integer(values.workers, 'workers', 1, 64);
const playerCounts = values.players!.split(',').map(raw => integer(raw, 'players', 3, 6));
const policy = values.policy!, output = resolve(values.output!);
const start = integer(values.start ?? '0', 'start', 0);
if (seed + start + games - 1 > 0xffffffff) throw Error('种子范围溢出');
if (policy !== 'search' && policy !== 'guided') throw Error('--policy 可选 search、guided');
if (policy === 'search' && values.weights) throw Error('--weights 仅用于 guided 搜索');
const checkpoint = policy === 'guided' ? await readFile(values.weights ?? 'src/ai/model/weights.json') : undefined;
const weightsSHA256 = checkpoint && createHash('sha256').update(checkpoint).digest('hex');

interface Sample {
  game: number; players: number; requestId: number; requestType: string; person: number;
  state: number[]; options: number[][]; visits: number[];
}
interface Shard {
  file: string; firstSeed: number; games: number; decisions: number; options: number;
  multiVisited: number; nonuniform: number; visits: number; weightsSHA256?: string;
}

async function writeShard(offset: number, count: number): Promise<Shard> {
  const file = 'part-' + String(offset).padStart(7, '0') + '.jsonl.gz';
  const stats: Shard = {file, firstSeed: seed + offset, games: count, decisions: 0, options: 0,
    multiVisited: 0, nonuniform: 0, visits: 0, weightsSHA256};
  const guide = checkpoint ? strengthGuide(JSON.parse(checkpoint.toString('utf8')) as ModelWeights) : undefined;
  async function* trajectories() {
    for (let index = offset; index < offset + count; index++) {
      const game = seed + index, players = playerCounts[index % playerCounts.length];
      const state = createGame({seed: game, players, humanSeat: null});
      const history = new PublicCardHistory();
      const rows: Sample[] = [];
      const agents = state.persons.map((_, person) => createAgent(guide ? 'master' : 'expert',
        ((game ^ 0xa5a5a5a5) + person * 0x9e3779b9) >>> 0, seatPersonality(game, person), history.current, {guide,
        onSearch(view, request, ranking) {
          const byKey = new Map(ranking.map(row => [row.optionKey, row.visits]));
          const visits = request.options.map(option => byKey.get(option.key) ?? 0);
          const total = visits.reduce((a, b) => a + b, 0);
          if (!total) return;
          stats.decisions++;
          stats.options += visits.length;
          stats.visits += total;
          stats.multiVisited += Number(visits.filter(v => v > 0).length > 1);
          stats.nonuniform += Number(new Set(visits.filter(v => v > 0)).size > 1);
          rows.push({game, players, requestId: request.id, requestType: request.type, person,
            state: encodeState(view), options: request.options.map(option => encodeOption(request, option, view)), visits});
        },
      }));
      const result = await runGame(state, {agents, onEvent: (e, table) =>
        history.observe(eventForSeat(e, null), table.discardPile.at(-1))});
      assertInvariants(state);
      for (const row of rows) yield JSON.stringify({...row, value: Number(result.winners.includes(row.person))}) + '\n';
    }
  }
  const target = join(output, file);
  await pipeline(trajectories(), createGzip({level: 3}), createWriteStream(target + '.partial', {flags: 'wx'}));
  await rename(target + '.partial', target);
  return stats;
}

if (values.start !== undefined) {
  console.log(JSON.stringify(await writeShard(start, games)));
} else {
  const before = performance.now();
  await mkdir(dirname(output), {recursive: true});

  await mkdir(output);
  const ranges = partition(games, workers);
  const shards = ranges.length === 1 ? [await writeShard(0, games)] : await parallelJobs<Shard>(import.meta.url,
    ranges.map(range => ['--start', String(range.start), '--games', String(range.count),
      '--seed', String(seed), '--players', values.players!, '--policy', policy, '--output', output,
      ...(values.weights ? ['--weights', values.weights] : [])]));
  if (shards.some(shard => shard.weightsSHA256 !== weightsSHA256)) throw Error('采集期间权重发生变化');
  const manifest = {format: 2, complete: true, policy, weightsSHA256, seed, games, players: playerCounts, workers: shards.length,
    decisions: shards.reduce((total, shard) => total + shard.decisions, 0),
    visits: shards.reduce((total, shard) => total + shard.visits, 0), seconds: (performance.now() - before) / 1000, shards};
  if (!manifest.decisions) throw Error('未采集到完成的搜索访问');
  const dest = join(output, 'manifest.json');
  await writeFile(dest + '.partial', JSON.stringify(manifest, null, 2) + '\n', {flag: 'wx'});
  await rename(dest + '.partial', dest);
  console.log(JSON.stringify(manifest));
}
