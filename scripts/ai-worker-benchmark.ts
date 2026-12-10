import { Worker as NodeWorker } from 'node:worker_threads';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import { advise, type AdviceWorkerLike } from '../src/ai/advisor';
import { createGame, legalPlays, toPlayerView } from '../src/engine';
import { integer } from './ai-evaluation';

const {values} = parseArgs({options: {samples: {type: 'string', default: '64'}, seed: {type: 'string', default: '8542200'}}});
const samples = integer(values.samples, 'samples', 1), seed = integer(values.seed, 'seed', 0);
const built = await build({configFile: false, logLevel: 'error', build: {
  write: false, lib: {entry: 'src/ai/advisor.ts', formats: ['es']},
}});
const output = Array.isArray(built) ? built[0] : built;
if (!('output' in output)) throw Error('Worker 打包失败');
const asset = output.output.find(item => item.type === 'asset' && /advice\.worker-.*\.js$/.test(item.fileName));
if (!asset || asset.type !== 'asset') throw Error('建议入口未打包 Worker 模块');
const js = typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8');
const bootstrap = [
  "const {parentPort} = require('node:worker_threads');",
  'globalThis.postMessage = value => parentPort.postMessage(value);', js,
  "parentPort.on('message', data => globalThis.onmessage({data}));",
].join('\n');
let workerReplies = 0, workerErrors = 0, modelEquivalent = 0;
function factory(): AdviceWorkerLike {
  const thread = new NodeWorker(bootstrap, {eval: true, execArgv: []});
  const transport: AdviceWorkerLike = {onmessage: null, onerror: null,
    postMessage: message => thread.postMessage(message), terminate: () => { void thread.terminate(); }};
  thread.on('message', data => { workerReplies++; transport.onmessage?.({data}); });
  thread.on('error', () => { workerErrors++; transport.onerror?.(); });
  return transport;
}

const elapsed: number[] = [];
for (let i = 0; i < samples; i++) {
  const state = createGame({seed: seed + i, players: 4, humanSeat: null});
  const view = toPlayerView(state, state.current);
  const options = legalPlays(view.hand, view.currentColor, view.currentSymbol);
  if (!options.length) continue;
  const req = {id: i, type: 'play', afterDraw: false, seat: state.current, person: view.seats[state.current].person,
    prompt: '', coinActions: [], options} as const;
  const model = advise(view, req);
  const before = performance.now();
  const result = await advise(view, req, {method: 'search', workerFactory: factory, budgetMs: 50});
  elapsed.push(performance.now() - before);
  if (result.length !== options.length || new Set(result.map(row => row.optionKey)).size !== options.length) {
    throw Error('Worker 建议遗漏或重复合法选项');
  }
  if (JSON.stringify(model) === JSON.stringify(result)) modelEquivalent++;
}
elapsed.sort((a, b) => a - b);
console.log(JSON.stringify({requests: elapsed.length, workerReplies, workerErrors, modelEquivalent,
  distinctSearchResults: elapsed.length - modelEquivalent, p95: elapsed[Math.ceil(elapsed.length * 0.95) - 1],
  max: elapsed.at(-1), asset: asset.fileName, source: 'vite-browser-worker/node:worker_threads'}));
if (workerErrors || !elapsed.length || !workerReplies) process.exitCode = 1;
