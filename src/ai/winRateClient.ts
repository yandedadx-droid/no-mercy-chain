import type { PlayerView } from '../engine/view';
import type { WinRateRequest } from './winRate';
import type { WinRateJob, WinRateReply } from './winRate.worker';

interface WinRateWorkerLike {
  onmessage: ((event: { readonly data: WinRateReply }) => void) | null;
  onerror: (() => void) | null;
  postMessage(message: WinRateJob): void;
  terminate(): void;
}
interface BrowserUrlLike { readonly href: string }
declare const Worker: { new (url: string | BrowserUrlLike, options?: { readonly type?: string }): WinRateWorkerLike };
declare const URL: { new (relative: string, base: string): BrowserUrlLike };

let worker: WinRateWorkerLike | undefined;
let nextId = 1;
const pending = new Map<number, (rates: Map<string, number>) => void>();

function ensureWorker(): WinRateWorkerLike | undefined {
  if (worker || typeof Worker === 'undefined' || typeof URL === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./winRate.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const resolve = pending.get(data.id);
      pending.delete(data.id);
      resolve?.(new Map(data.rates ?? []));
    };
    worker.onerror = () => {
      for (const resolve of pending.values()) resolve(new Map());
      pending.clear();
      worker?.terminate();
      worker = undefined;
    };
  } catch {
    worker = undefined;
  }
  return worker;
}

export async function requestWinRates(view: PlayerView, request: WinRateRequest,
  { samples = 8, budgetMs = 400 }: { samples?: number; budgetMs?: number } = {}): Promise<Map<string, number>> {
  const target = ensureWorker();
  if (!target) {
    const { optionWinRates } = await import('./winRate');
    return optionWinRates(view, request, { samples, timeBudgetMs: budgetMs });
  }
  const id = nextId++;
  return new Promise(resolve => {
    pending.set(id, resolve);
    target.postMessage({ id, view, request, samples, budgetMs } satisfies WinRateJob);
  });
}
