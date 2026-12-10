import type { AbortSignal, Agent, DecisionRequest, DecisionResponse } from '../engine';
import type { Speed } from './settings';

export interface ThinkingState {
  seat: number;
  since: number;
  until: number;
}

export const reaction = {
  baseMs: 700,
  perOptionMs: 110,
  maxOptions: 8,
  jitter: .25,
  minMs: 550,
  maxMs: 2400,
} as const;

const paceScale: Record<Speed, number> = {slow:1.3, medium:1, fast:.45, instant:0};

export function optionCount(request: DecisionRequest): number {
  if ('options' in request) return request.options.length;
  if (request.type === 'selectCards') return request.candidates.length;
  if (request.type === 'orderCards') return request.cards.length;
  if (request.type === 'duelPick') return request.candidates.length;
  return 1;
}

function jitter(seed: number, id: number): number {
  let h = (seed >>> 0) ^ Math.imul(id + 0x9e3779b1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  const unit = (h >>> 0) / 0xffffffff;
  return 1 - reaction.jitter + unit * reaction.jitter * 2;
}

export function reactionMs(request: DecisionRequest, pace: Speed, seed: number): number {
  if (pace === 'instant') return 0;
  const options = Math.max(1, Math.min(reaction.maxOptions, optionCount(request)));
  const base = reaction.baseMs + reaction.perOptionMs * (options - 1);
  const value = base * jitter(seed, request.id) * paceScale[pace];
  return Math.round(Math.min(reaction.maxMs, Math.max(reaction.minMs, value)));
}

export interface ReactionClock {
  now(): number;

  wait(ms: number, signal?: AbortSignal): Promise<void>;
}

function abortError(): Error {
  const error = new Error('对局已中止');
  error.name = 'AbortError';
  return error;
}

export async function waitForReaction(ms: number, clock: ReactionClock,
  paused: () => boolean, skipped: () => boolean, signal?: AbortSignal): Promise<void> {
  let remaining = ms;
  while (remaining > 0) {
    if (signal?.aborted || skipped()) {
      if (signal?.aborted) throw abortError();
      return;
    }
    if (paused()) {

      await clock.wait(remaining, signal);
      continue;
    }
    const started = clock.now();
    await clock.wait(remaining, signal);
    if (signal?.aborted) throw abortError();
    if (skipped()) return;
    const elapsed = Math.max(0, clock.now() - started);
    remaining -= elapsed;
  }
}

export interface ReactionOptions {

  pace(): Speed;
  seed: number;
  clock: ReactionClock;
  paused(): boolean;

  skipped(): boolean;

  thinking?(state: ThinkingState | null): void;
}

export function withReactionTime(agent: Agent, options: ReactionOptions): Agent {
  return {
    pollCoin: agent.pollCoin,
    async decide(request: DecisionRequest, view, signal): Promise<DecisionResponse> {
      const pace = options.pace();
      const ms = reactionMs(request, pace, options.seed);

      if (ms <= 0 || options.skipped()) return agent.decide(request, view, signal);
      const since = options.clock.now();
      options.thinking?.({seat: request.seat, since, until: since + ms});
      try {
        await waitForReaction(ms, options.clock, options.paused, options.skipped, signal);
        if (signal?.aborted) throw abortError();
        return await agent.decide(request, view, signal);
      } finally {
        options.thinking?.(null);
      }
    },
  };
}
