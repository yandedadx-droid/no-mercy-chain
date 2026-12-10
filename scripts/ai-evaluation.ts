import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export function integer(raw: string | undefined, name: string, min: number, max = 0xffffffff) {
  const value = Number(raw);
  if (!raw?.trim() || !Number.isSafeInteger(value) || value < min || value > max) {
    throw Error('--' + name + ' 须为 ' + min + ' 到 ' + max + ' 之间的整数');
  }
  return value;
}

export function partition(total: number, workers: number) {
  const n = Math.min(workers, total);
  return Array.from({length: n}, (_, index) => ({
    start: Math.floor(total / n) * index + Math.min(index, total % n),
    count: Math.floor(total / n) + Number(index < total % n),
  }));
}

export async function parallelJobs<T>(script: string, args: string[][]): Promise<T[]> {
  const abort = new AbortController();
  try {
    return await Promise.all(args.map(async argv => {
      const {stdout} = await promisify(execFile)(process.execPath,
        ['--import', 'tsx', fileURLToPath(script), ...argv], {signal: abort.signal});
      return JSON.parse(stdout) as T;
    }));
  } finally {
    abort.abort();
  }
}

export function emptyTally() {
  return {deals: 0, leftWins: 0, rightWins: 0, draws: 0, leftPoints: 0, pairedSquares: 0};
}
type Tally = ReturnType<typeof emptyTally>;

export function tallyDeal(tally: Tally, points: readonly [number, number]) {
  tally.deals++;
  for (const p of points) {
    if (p === 1) tally.leftWins++;
    else if (p === 0) tally.rightWins++;
    else tally.draws++;
    tally.leftPoints += p;
  }
  tally.pairedSquares += ((points[0] + points[1]) / 2) ** 2;
}

function wilson(wins: number, n: number): [number, number] | null {
  if (n === 0) return null;
  const z = 1.959963984540054, p = wins / n, denominator = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / denominator;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denominator;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

export function tournamentSummary(tally: Tally) {
  const {deals, draws, leftWins, rightWins, leftPoints, pairedSquares} = tally;
  const games = deals * 2, decisive = leftWins + rightWins;
  const leftScore = games ? leftPoints / games : 0;
  const pairedSE = deals > 1 ? Math.sqrt(Math.max(0,
    (pairedSquares - deals * leftScore ** 2) / (deals * (deals - 1)))) : null;
  const leftRate = decisive ? leftWins / decisive : null, rightRate = decisive ? rightWins / decisive : null;
  return {games, deals, draws, decisive, leftWins, rightWins, leftPoints, leftScore, pairedSE,
    leftRate, rightRate, leftWilson95: wilson(leftWins, decisive), rightWilson95: wilson(rightWins, decisive)};
}
