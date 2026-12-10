import type { DecisionRequest } from '../engine/decisions';
import { DRAW_VALUES } from '../engine/config';
import type { Card, CardKind } from '../engine/types';
import type { PlayerView } from '../engine/view';
import { moveFeatures } from './moveFeatures';
import { lastLegendTakeWins } from './killReveal';
import { rankOptions } from './model/infer';
import type { AdviceWorkerError, AdviceWorkerRequest, AdviceWorkerResponse } from './adviceWorkerProtocol';
import type { PublicCards } from './publicCards';
import type { SearchScore } from './search';
import { chooseTactic, tacticForOption, TACTIC_NAMES } from './tactics';

export interface Advice {
  optionKey: string;
  score: number;
  reason: string;
}

export interface AdviceOptions {
  method?: 'model' | 'search';
  seed?: number;
  samples?: number;
  budgetMs?: number;
  publicCards?: PublicCards;
  workerFactory?: AdviceWorkerFactory;
  clock?: () => number;
}

export interface AdviceWorkerMessage {
  readonly data: AdviceWorkerResponse | AdviceWorkerError;
}

export interface AdviceWorkerLike {
  onmessage: ((event: AdviceWorkerMessage) => void) | null;
  onerror: (() => void) | null;
  postMessage(message: AdviceWorkerRequest): void;
  terminate(): void;
}

export type AdviceWorkerFactory = () => AdviceWorkerLike;

let nextWorkerRequestId = 0;

interface BrowserUrlLike { readonly href: string; }
interface BrowserWorkerConstructor {
  new (url: string | BrowserUrlLike, options?: {readonly type?: string}): AdviceWorkerLike;
}
interface BrowserUrlConstructor { new (relative: string, base: string): BrowserUrlLike; }
interface BrowserRuntime {
  readonly performance?: {now(): number};
  readonly setTimeout?: (callback: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
}

declare const Worker: BrowserWorkerConstructor;
declare const URL: BrowserUrlConstructor;
declare global {
  interface ImportMeta { url: string; }
}

const browserRuntime = globalThis as unknown as BrowserRuntime;

const moveReasons: Partial<Record<CardKind, string>> = {
  ban: '锁住连锁，限制对手的回应。', dodge: '主动出闪，争取再出一张。',
  counter: '改变方向，把回合交给另一侧。', verdict: '指定翻牌颜色并上锁。',
  wildDiscard: '指定颜色后可以继续弃牌。', discardAll: '一次弃掉手里的同色牌。',
  lastStand: '暗弃手牌，把相应张数加入惩罚。', deathEye: '查看并安排牌堆顶。',
};

function reasons(request: Extract<DecisionRequest, {options: readonly unknown[]}>, view: PlayerView) {
  const result = new Map<string, string>();
  if (request.type !== 'play' && request.type !== 'respond') {
    for (const option of request.options) {
      let reason = option.label;
      if (request.type === 'color') reason = '指定' + option.label + '，影响下一手的合法出法。';
      if (request.type === 'confirm') reason = option.key === 'yes' ? '发动这张数字牌的效果。' : '保留当前局面。';
      if (request.type === 'target') reason = '选择' + option.label + '作为目标。';
      if (request.type === 'react' && option.key === 'pass') reason = '保留手牌，让效果继续结算。';
      result.set(option.key, reason);
    }
    return result;
  }
  const hand = new Map(view.hand.map(c => [c.id, c]));
  const hasCounter = view.hand.some(c => c.kind === 'counter');
  for (const option of request.options) {
    const main = option.cardId === null ? undefined : hand.get(option.cardId);
    const carry = option.carryId === null ? undefined : hand.get(option.carryId);
    const tactic = tacticForOption(request, option, view);
    let reason = main ? moveReasons[main.kind] ?? '打出这张牌，减少手牌。' : '接下惩罚，保留手里的回应牌。';
    if (request.type === 'play' && main?.kind === 'num' && hasCounter) reason = '先出数字牌，留反，遇到上锁的连锁也能退回。';
    if (request.type === 'play' && main && DRAW_VALUES[main.kind]) {
      reason = '发起加牌连锁，起始惩罚为 ' + ((DRAW_VALUES[main.kind] ?? 0) + (carry ? DRAW_VALUES[carry.kind] ?? 0 : 0)) + ' 张。';
    }
    if (request.type === 'respond' && main) reason = option.preview + '。';
    if (!main && request.type === 'respond' && request.options.every(item => item.key === 'take') &&
      lastLegendTakeWins(request, view)) {
      reason = view.hand[0]?.kind === 'deathEye'
        ? '接下必进斩杀，亮出最后的死亡之眼，清手获胜。'
        : '接下必进斩杀，亮出最后的背水一战，清手获胜。';
    }
    if (request.type === 'play' && carry && main?.kind !== 'wildDiscard' &&
      !DRAW_VALUES[main?.kind ?? 'num']) reason = '一次打出两张牌，以带牌决定后续牌色。';
    if (request.type === 'play' && carry?.kind === 'num' && carry.value === 0) reason = '用黑牌带零，符合条件时可以发动决斗。';
    if (tactic) reason = '尝试' + TACTIC_NAMES[tactic] + '。';
    const [immediateWin, canShedHand] = moveFeatures(request, option, view);
    if (canShedHand) reason = '这次结算有机会弃光同色手牌。';
    if (immediateWin) reason = '打出后立即清手获胜。';
    result.set(option.key, reason);
  }
  return result;
}

function rankCards(request: Extract<DecisionRequest, {type: 'selectCards' | 'orderCards' | 'duelPick'}>): Advice[] {
  const cards = request.type === 'orderCards' ? request.cards : request.candidates;
  const keep = (card: Card) => card.kind === 'deathEye' || card.kind === 'lastStand' ? 5
    : card.color === null ? 4 : card.kind === 'counter' || card.kind === 'dodge' ? 3 : card.kind === 'num' ? 0 : 1;
  return cards.map(card => {
    const duel = request.type === 'duelPick', order = request.type === 'orderCards';
    const score = duel ? card.value ?? 0 : order ? keep(card) : -keep(card);
    const reason = duel ? '决斗起始比大，可扣这张数字牌。'
      : order ? '排在前面的牌会先被摸到。' : '可选这张牌，保留更灵活的手牌。';
    return {optionKey: 'card:' + card.id, score, reason};
  }).sort((a, b) => b.score - a.score);
}

function modelScores(request: Extract<DecisionRequest, {options: readonly unknown[]}>, view: PlayerView): SearchScore[] {
  return rankOptions(request, view).map(({option, score}) => ({optionKey: option.key, score, visits: 0}));
}

function finaliseOptionAdvice(view: PlayerView,
  request: Extract<DecisionRequest, {options: readonly unknown[]}>, scores: readonly SearchScore[]): Advice[] {
  const tactic = chooseTactic(request, view);
  const text = reasons(request, view);

  let preferred = tactic?.optionKey;
  if (request.type === 'play' || request.type === 'respond') {
    const clear = request.options.find(option => moveFeatures(request, option, view)[0]);
    preferred = clear?.key ?? preferred;
    if (!clear && request.type === 'respond' && request.options.every(option => option.key === 'take') &&
        lastLegendTakeWins(request, view)) preferred = 'take';
  }
  const top = (scores[0]?.score ?? 0) + 1;
  return scores.map(({optionKey, score}) => ({
    optionKey, score: optionKey === preferred ? top : score, reason: text.get(optionKey)!,
  })).sort((a, b) => b.score - a.score);
}

function finaliseCards(view: PlayerView,
  request: Extract<DecisionRequest, {type: 'selectCards' | 'orderCards' | 'duelPick'}>): Advice[] {
  const tactic = chooseTactic(request, view);
  const rows = rankCards(request);
  if (!tactic?.cardIds) return rows;
  const order = new Map(tactic.cardIds.map((id, i, ids) => ['card:' + id, ids.length - i]));
  return rows.map(row => ({...row, score: order.get(row.optionKey) ?? 0,
    reason: order.has(row.optionKey) ? '为' + TACTIC_NAMES[tactic.tactic] + '优先选这张。' : row.reason}))
    .sort((a, b) => b.score - a.score);
}

function browserWorkerFactory(): AdviceWorkerFactory | undefined {
  if (typeof Worker === 'undefined' || typeof URL === 'undefined') return undefined;
  return () => new Worker(new URL('./advice.worker.ts', import.meta.url), {type: 'module'});
}

function modelAdvice(view: PlayerView, request: Extract<DecisionRequest, {options: readonly unknown[]}>): Advice[] {
  return finaliseOptionAdvice(view, request, modelScores(request, view));
}

function workerAdvice(view: PlayerView, request: Extract<DecisionRequest, {type: 'play' | 'respond'}>,
  opts: AdviceOptions, fallback: Advice[], now: () => number, deadline: number): Promise<Advice[]> {
  const factory = opts.workerFactory ?? browserWorkerFactory();
  if (!factory) return Promise.resolve(fallback);
  if (!browserRuntime.setTimeout || !browserRuntime.clearTimeout) return Promise.resolve(fallback);

  const remaining = deadline - now();
  if (remaining <= 0) return Promise.resolve(fallback);
  let worker: AdviceWorkerLike;
  try {
    worker = factory();
  } catch {
    return Promise.resolve(fallback);
  }
  const afterStartup = deadline - now();
  if (afterStartup <= 0) {
    worker.terminate();
    return Promise.resolve(fallback);
  }
  const id = ++nextWorkerRequestId;
  return new Promise(resolve => {
    let settled = false;
    const finish = (result: Advice[]) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) browserRuntime.clearTimeout?.(timer);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      resolve(result);
    };

    const timer = browserRuntime.setTimeout?.(() => finish(fallback), Math.max(1, Math.ceil(afterStartup)));
    worker.onmessage = event => {
      if (event.data.id !== id) return;

      if (now() >= deadline) return finish(fallback);
      if (!('scores' in event.data)) return finish(fallback);

      const advice = finaliseOptionAdvice(view, request, event.data.scores);
      if (now() >= deadline) return finish(fallback);
      finish(advice);
    };
    worker.onerror = () => finish(fallback);
    try {
      if (now() >= deadline) {
        finish(fallback);
        return;
      }
      const remainingForPost = deadline - now();
      if (remainingForPost <= 0) {
        finish(fallback);
        return;
      }
      worker.postMessage({
        id, view, request,
        options: {
          seed: opts.seed, samples: opts.samples,
          budgetMs: Math.min(50, Math.max(1, remainingForPost)),
          deadlineAt: Date.now() + remainingForPost,
          publicCards: opts.publicCards,
        },
      });
    } catch {
      finish(fallback);
    }
  });
}

function adviseSync(view: PlayerView, request: DecisionRequest): Advice[] {
  if (!('options' in request)) return finaliseCards(view, request);

  const scores = modelScores(request, view);
  return finaliseOptionAdvice(view, request, scores);
}

export function advise(view: PlayerView, request: DecisionRequest,
  opts: AdviceOptions & {method: 'search'}): Promise<Advice[]>;
export function advise(view: PlayerView, request: DecisionRequest,
  opts?: AdviceOptions & {method?: 'model'}): Advice[];
export function advise(view: PlayerView, request: DecisionRequest, opts: AdviceOptions = {}): Advice[] | Promise<Advice[]> {
  return opts.method === 'search' ? adviseAsync(view, request, opts) : adviseSync(view, request);
}

export function adviseAsync(view: PlayerView, request: DecisionRequest,
  opts: AdviceOptions = {}): Promise<Advice[]> {
  if (opts.method !== 'search' || !('options' in request) ||
      (request.type !== 'play' && request.type !== 'respond')) {
    return Promise.resolve(adviseSync(view, request));
  }
  const budget = Math.max(1, Math.min(50, opts.budgetMs ?? 50));
  const now = opts.clock ?? (() => browserRuntime.performance?.now() ?? Date.now());
  const deadline = now() + budget;
  const fallback = modelAdvice(view, request);
  return workerAdvice(view, request, opts, fallback, now, deadline);
}
