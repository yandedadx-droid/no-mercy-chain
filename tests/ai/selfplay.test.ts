import { afterEach, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';

const temporary: string[] = [];
afterEach(async () => { await Promise.all(temporary.splice(0).map(path => rm(path, {recursive: true, force: true}))); });

it('G-17 writes disjoint games and actual search visits aligned to legal moves across two processes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nomercy-selfplay-'));
  temporary.push(root);
  const output = join(root, 'expert');
  await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/ai-selfplay.ts',
    '--output', output, '--workers', '2', '--games', '2', '--players', '3,4', '--seed', '82201']);
  const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8'));
  expect(manifest.games).toBe(2);
  expect(manifest.shards).toHaveLength(2);
  const multivisit: boolean[] = [];
  for (const [index, shard] of manifest.shards.entries()) {
    expect(shard.games).toBe(1);
    const rows = gunzipSync(await readFile(join(output, shard.file))).toString().trim().split('\n').map(line => JSON.parse(line));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.game).toBe(82201 + index);
      expect(row.players).toBe(3 + index);
      expect(row.value === 0 || row.value === 1).toBe(true);
      expect(row.options).toHaveLength(row.visits.length);
      expect(row.visits.every((v: number) => Number.isSafeInteger(v) && v >= 0)).toBe(true);
      expect(Math.max(...row.visits)).toBeGreaterThan(0);
      multivisit.push(row.visits.filter((v: number) => v > 0).length > 1);
    }
  }
  expect(multivisit).toContain(true);
}, 120_000);
