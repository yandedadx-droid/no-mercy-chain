import { optionWinRates, type WinRateRequest } from './winRate';
import type { PlayerView } from '../engine/view';

export interface WinRateJob { id: number; view: PlayerView; request: WinRateRequest; samples?: number; budgetMs?: number }
export interface WinRateReply { id: number; rates?: [string, number][]; error?: string }

interface WinRateWorkerScope {
  onmessage: ((event: { readonly data: WinRateJob }) => void) | null;
  postMessage(message: WinRateReply): void;
}

const scope = globalThis as unknown as WinRateWorkerScope;

scope.onmessage = async ({ data }) => {
  let reply: WinRateReply;
  try {
    const rates = await optionWinRates(data.view, data.request, { samples: data.samples, timeBudgetMs: data.budgetMs });
    reply = { id: data.id, rates: [...rates] };
  } catch (error) {
    reply = { id: data.id, error: String(error) };
  }
  scope.postMessage(reply);
};
