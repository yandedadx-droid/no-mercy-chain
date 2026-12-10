import { readFile } from 'node:fs/promises';
import { verifyReplay } from '../src/app/replay';

try {
  const file = process.argv[2];
  if (!file) throw new Error('请指定对局日志 JSON 文件');
  console.log(await verifyReplay(JSON.parse(await readFile(file, 'utf8'))));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
