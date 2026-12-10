import { execFile } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { availableCoins } from '../src/engine/coins';
import { auditStats, runAudit } from '../tests/rules/audit';

const { values } = parseArgs({ options: {
  games: { type: 'string', default: '20000' },
  seed: { type: 'string', default: '0' },
  workers: { type: 'string', default: '4' },
  trace: { type: 'boolean', default: false },
} });
function integer(value: string | undefined, min: number, max: number) {
  if (!value || !/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new RangeError('参数须为 ' + min + ' 至 ' + max + ' 之间的整数');
  return Number(value);
}

const startSeed = integer(values.seed, 0, 0xffffffff);
const games = integer(values.games, 1, 2 ** 32 - startSeed);
const workers = Math.min(games, integer(values.workers, 1, 32));
const started = performance.now();
const stats = auditStats();
type Stats = typeof stats;

function add(part: Stats) {
  for (const key of Object.keys(stats) as (keyof Stats)[]) {
    if (key === 'cells') part.cells.forEach((n, i) => { stats.cells[i] += n });
    else if (key === 'endings') {
      for (const reason of Object.keys(part.endings) as (keyof Stats['endings'])[]) stats.endings[reason] += part.endings[reason];
    } else stats[key] += part[key];
  }
}

if (values.trace && games !== 1) throw new Error('--trace 需配合 --games 1');
if (workers === 1) add(await runAudit(games, startSeed, values.trace ? (seed, event, state) => {
  console.error(JSON.stringify({ seed, turn: state.normalTurns, eventId: state.eventCounter,
    publicPool: state.publicPool, event, ...(event.type === 'killMoment' ? {
      coinsBySeat: state.seats.map(s => state.persons[s.person].coins),
      coinChoices: state.seats.map((_, seat) => availableCoins(state, seat)),
    } : {}) }));
} : undefined));
else {
  const exec = promisify(execFile);
  await Promise.all(Array.from({ length: workers }, async (_, worker) => {
    const offset = Math.floor(worker * games / workers);
    const length = Math.floor((worker + 1) * games / workers) - offset;
    const { stdout } = await exec(process.execPath, [...process.execArgv, process.argv[1],
      '--workers', '1', '--games', String(length), '--seed', String(startSeed + offset)]);
    add(JSON.parse(stdout));
  }));
}
console.log(JSON.stringify({ startSeed, workers, elapsedMs: Math.round(performance.now() - started), ...stats }, null, 2));
