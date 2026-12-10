import { DRAW_VALUES } from '../engine/config';
import { backTarget, responseOptions } from '../engine/chain';
import type { DecisionRequest, PlayOption, RespondOption } from '../engine/decisions';
import { legalPlays } from '../engine/play';
import { nextAlive } from '../engine/state';
import type { Card, ChainPublic, GameState } from '../engine/types';
import type { PlayerView } from '../engine/view';
import { buildSampleWorld, sampleInformationSet } from './sampling';
import { rankSearchOptions, type SearchOptions, type SearchScore } from './search';

type MoveRequest = Extract<DecisionRequest, { type: 'play' | 'respond' }>;
type MoveOption = PlayOption | RespondOption;

export interface SearchAdviceOptions extends SearchOptions {

  readonly clock?: () => number;
}

function attackAmount(main: Card | undefined, carry: Card | undefined): number {
  return (DRAW_VALUES[main?.kind ?? 'num'] ?? 0) + (DRAW_VALUES[carry?.kind ?? 'num'] ?? 0);
}

function responseChain(request: Extract<DecisionRequest, { type: 'respond' }>): ChainPublic {
  const chain = request.chain;
  return {
    total: chain.total,
    target: chain.target,
    deliverer: chain.deliverer,
    initiator: chain.initiator,
    lastAdder: chain.lastAdder,
    locked: chain.locked,
    verdictColor: chain.verdictColor,
    protected: [...chain.protected],
    steps: chain.steps.map(step => ({...step})),
  };
}

function canClear(hand: readonly Card[], options: readonly { cardId: number | null; carryId: number | null }[]): boolean {
  return options.some(option => {
    if (option.cardId === null) return false;
    const removed = 1 + Number(option.carryId !== null);
    return removed >= hand.length;
  });
}

interface OneStepResult {
  readonly nextOptions: readonly { cardId: number | null; carryId: number | null }[];
  readonly nextClear: boolean;
  readonly chainOptions: number;
  readonly canRespond: boolean;
  readonly hasChain: boolean;
}

const EMPTY_STEP: OneStepResult = {
  nextOptions: [], nextClear: false, chainOptions: 0, canRespond: false, hasChain: false,
};

function playOneStep(state: GameState, request: Extract<DecisionRequest, { type: 'play' }>, option: PlayOption): OneStepResult {
  const [main, carry] = [
    state.seats[request.seat].hand.find(card => card.id === option.cardId),
    state.seats[request.seat].hand.find(card => card.id === option.carryId),
  ];
  if (!main) return EMPTY_STEP;
  const face = carry ?? main;

  const direction = face.kind === 'counter' ? (state.direction === 1 ? -1 : 1) : state.direction;
  const next = nextAlive(state, request.seat, direction);
  const color = face.color ?? state.currentColor;
  const symbol = face.value ?? face.kind;
  const attack = attackAmount(main, carry);

  const verdictColor = main.kind === 'verdict' ? color : null;
  const locked = face.kind === 'ban' || verdictColor !== null;
  const hasChain = attack > 0 || locked;
  if (!hasChain) {

    if (face.kind === 'dodge') return EMPTY_STEP;
    const nextOptions = legalPlays(state.seats[next].hand, color, symbol);
    return {nextOptions, nextClear: canClear(state.seats[next].hand, nextOptions),
      chainOptions: 0, canRespond: false, hasChain: false};
  }
  const chain: ChainPublic = {
    total: attack,
    target: next,
    deliverer: request.seat,
    initiator: request.seat,
    lastAdder: attack > 0 ? request.seat : null,
    locked,
    verdictColor,
    protected: [],
    steps: [{seat: request.seat, card: main, carry: carry ?? null}],
  };
  const chainOptions = responseOptions(state, chain);
  return {nextOptions: chainOptions, nextClear: canClear(state.seats[next].hand, chainOptions),
    chainOptions: chainOptions.length,
    canRespond: chainOptions.some(response => response.cardId !== null), hasChain: true};
}

function respondOneStep(state: GameState, request: Extract<DecisionRequest, { type: 'respond' }>, option: RespondOption): OneStepResult {
  const chain = responseChain(request);
  if (option.cardId === null) {
    const nextOptions = responseOptions(state, chain);
    return {nextOptions, nextClear: false, chainOptions: nextOptions.length, canRespond: false, hasChain: true};
  }
  const seat = chain.target;
  const main = state.seats[seat].hand.find(card => card.id === option.cardId);
  const carry = state.seats[seat].hand.find(card => card.id === option.carryId) ?? null;
  if (!main) return EMPTY_STEP;
  state.seats[seat].hand = state.seats[seat].hand.filter(card => card !== main && card !== carry);
  const face = carry ?? main;
  chain.steps.push({seat, card: main, carry});
  chain.total += DRAW_VALUES[face.kind] ?? 0;
  if (face.kind === 'ban' || face.kind === 'verdict') chain.locked = true;
  if (face.kind === 'verdict') chain.verdictColor = state.currentColor;
  if (face.kind === 'dodge') chain.protected.push(seat);
  const bounce = ['counter', 'parry4', 'parry8', 'lastStand'].includes(face.kind);
  const target = bounce ? backTarget(state, chain) : nextAlive(state, seat);
  if (target === null) return EMPTY_STEP;
  chain.deliverer = seat;
  chain.target = target;
  state.chain = chain;
  const nextOptions = responseOptions(state, chain);
  return {nextOptions, nextClear: canClear(state.seats[target].hand, nextOptions),
    chainOptions: nextOptions.length,
    canRespond: nextOptions.some(response => response.cardId !== null), hasChain: true};
}

function oneStepAdjustment(view: PlayerView, request: MoveRequest, option: MoveOption,
  sampleSeed: number, publicCards: SearchOptions['publicCards']): number {
  const sample = sampleInformationSet(view, sampleSeed, publicCards);
  const state = buildSampleWorld(view, sample, sampleSeed, publicCards);
  if (request.type === 'play') {
    const result = playOneStep(state, request, option as PlayOption);
    if (result.nextClear) return -90;
    if (!result.hasChain) return 0;
    return result.canRespond ? -result.chainOptions : 30;
  }
  const result = respondOneStep(state, request, option as RespondOption);
  if (option.cardId === null) {
    const incoming = request.chain.total + Number(request.chain.verdictColor !== null);
    return incoming >= view.killLine ? -100 : -incoming * 2;
  }
  if (result.nextClear) return -45;
  return result.canRespond ? -result.chainOptions : 15;
}

export function rankSearchAdvice(view: PlayerView, request: MoveRequest, options: SearchAdviceOptions = {}): SearchScore[] {
  const budget = Math.max(1, Math.min(50, options.timeBudgetMs ?? 20));
  const now = options.clock ?? Date.now;
  const deadline = options.deadline ?? now() + budget;

  const staticStart = now();
  const staticBudget = Math.min(8, budget);
  const staticRows = rankSearchOptions(view, request, {
    ...options,
    timeBudgetMs: staticBudget,
    deadline: Math.min(deadline, staticStart + staticBudget),
  });
  const candidateLimit = Math.min(4, staticRows.length);
  const sampleLimit = Math.max(1, Math.min(2, Math.floor(options.samples ?? 2)));
  const adjustmentTotals = new Map<string, number>();
  const adjustmentVisits = new Map<string, number>();
  const visits = new Map(staticRows.map(row => [row.optionKey, row.visits]));
  const candidateRows = staticRows.slice(0, candidateLimit);
  for (let sampleIndex = 0; sampleIndex < sampleLimit; sampleIndex += 1) {
    if (now() >= deadline) break;
    const sampleSeed = ((options.seed ?? 1) + sampleIndex * 0x9e37_79b9) >>> 0;
    for (const row of candidateRows) {
      if (now() >= deadline) break;
      const option = request.options.find(item => item.key === row.optionKey);
      if (!option) continue;
      const adjustment = oneStepAdjustment(view, request, option, sampleSeed, options.publicCards);
      adjustmentTotals.set(row.optionKey, (adjustmentTotals.get(row.optionKey) ?? 0) + adjustment);
      adjustmentVisits.set(row.optionKey, (adjustmentVisits.get(row.optionKey) ?? 0) + 1);
      visits.set(row.optionKey, (visits.get(row.optionKey) ?? 0) + 1);
    }
  }
  return staticRows.map(row => ({
    optionKey: row.optionKey,

    score: row.score + (adjustmentVisits.has(row.optionKey)
      ? (adjustmentTotals.get(row.optionKey) ?? 0) / (adjustmentVisits.get(row.optionKey) ?? 1)
      : 0),
    visits: visits.get(row.optionKey) ?? row.visits,
  })).sort((left, right) => right.score - left.score);
}
