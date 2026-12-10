import { DRAW_VALUES } from '../engine/config';
import { responseOptions, startChain } from '../engine/chain';
import type { AbortSignal, Agent, DecisionRequest, DecisionResponse, PlayOption, RespondOption } from '../engine/decisions';
import { createRng, nextRandom } from '../engine/rng';
import { makeOrderCards } from '../engine/legends';
import { legalPlays, takePlayStep } from '../engine/play';
import { nextAlive as nextStateAlive } from '../engine/state';
import { checkSignal, GameRuntime, type OptionDecisionInput, type RunOptions } from '../engine/runtime';
import type { GameEvent } from '../engine/events';
import type { Card, CardKind, GameState, Seat } from '../engine/types';
import { toPlayerView, type PlayerView } from '../engine/view';
import { buildSampleWorld, handProfile, sampleInformationSet, type InformationSetSample } from './sampling';
import { createHeuristicAgent, type Personality } from './heuristic';
import { lastLegendTakeWins } from './killReveal';
import { chooseTactic, clearsHand, tacticPriority } from './tactics';
import { estimatedTurns } from './handTempo';
import { moveFeatures } from './moveFeatures';
import type { PublicCards } from './publicCards';

export interface SearchScore {
  readonly optionKey: string;
  readonly score: number;
  readonly visits: number;
}

export type SearchClock = () => number;

export type SearchPrior = ReadonlyMap<string, number> | Readonly<Record<string, number>>;

export type SearchValue = (view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>) => number;

export type SearchPriorFactory = (view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>) => SearchPrior | undefined;

export interface SearchGuide {
  readonly prior?: SearchPrior | SearchPriorFactory;
  readonly priorWeight?: number;
  readonly value?: SearchValue;
  readonly rolloutSamples?: number;
  readonly candidateLimit?: number;
}

export type SearchGuideFactory = (view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>) => SearchGuide | undefined;

export type SearchObserver = (view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, ranking: readonly SearchScore[]) => void;

export interface SearchRolloutResult {
  readonly ranked: SearchScore[];
  readonly complete: boolean;

  readonly rollouts: number;
  readonly elapsedMs: number;
}

export interface SearchOptions {
  readonly seed?: number;
  readonly timeBudgetMs?: number;
  readonly samples?: number;
  readonly exploration?: number;
  readonly publicCards?: PublicCards;
  readonly clock?: SearchClock;

  readonly deadline?: number;
  readonly prior?: SearchPrior;
  readonly priorWeight?: number;
  readonly value?: SearchValue;
  readonly rolloutSamples?: number;
  readonly candidateLimit?: number;
}

const DEFAULT_BUDGET_MS = 45;
const DEFAULT_SAMPLES = 64;
const SEARCH_STRIDE = 0x9e37_79b9;
const DEFENSE: readonly CardKind[] = ['counter', 'parry4', 'parry8', 'dodge', 'deathEye', 'lastStand'];

function searchClock(options: SearchOptions): SearchClock {
  return options.clock ?? Date.now;
}

function priorScore(prior: SearchPrior | undefined, optionKey: string): number {
  if (!prior) return 0;
  const value = typeof prior === 'object' && 'get' in prior && typeof prior.get === 'function'
    ? prior.get(optionKey)
    : (prior as Readonly<Record<string, number>>)[optionKey];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function ownCard(view: PlayerView, id: number | null): Card | undefined {
  return id === null ? undefined : view.hand.find(card => card.id === id);
}

function nextAlive(view: PlayerView, seat: Seat): Seat | null {
  for (let offset = 1; offset <= view.seats.length; offset += 1) {
    const candidate = (seat + view.direction * offset + view.seats.length) % view.seats.length;
    if (view.seats[candidate].alive) return candidate;
  }
  return null;
}

function responseTarget(view: PlayerView, request: Extract<DecisionRequest, { type: 'respond' }>, option: RespondOption): Seat | null {
  if (option.cardId === null) return request.seat;
  const card = ownCard(view, option.cardId);
  const carry = ownCard(view, option.carryId);
  const face = carry ?? card;
  if (face && ['counter', 'parry4', 'parry8', 'lastStand'].includes(face.kind)) {

    return request.chain.deliverer;
  }
  return nextAlive(view, request.seat);
}

function cardAttack(card: Card | undefined): number {
  if (!card) return 0;
  return DRAW_VALUES[card.kind] ?? (card.kind === 'ban' || card.kind === 'verdict' ? 1 : 0);
}

function selectedCards(view: PlayerView, option: PlayOption | RespondOption): [Card | undefined, Card | undefined] {
  return [ownCard(view, option.cardId), ownCard(view, option.carryId)];
}

function baseMoveValue(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, option: PlayOption | RespondOption) {
  const [card, carry] = selectedCards(view, option);
  const face = carry ?? card;
  const attack = cardAttack(card) + cardAttack(carry);
  const next = nextAlive(view, request.seat);
  const target = request.type === 'respond' ? responseTarget(view, request, option) : next;
  if (!card) {
    const packet = request.type === 'respond' ? request.chain.total + Number(request.chain.verdictColor !== null) : 0;
    return {value: -10 - 12 * packet - Number(packet >= view.killLine) * 150, target, attack, lock: false};
  }
  let rest = view.hand.filter(item => item.id !== card.id && item.id !== carry?.id);
  if (card.kind === 'wildDiscard' || card.kind === 'discardAll') {
    const counts = {R: 0, Y: 0, G: 0, B: 0};
    for (const other of rest) if (other.color) counts[other.color]++;
    const color = face?.color ?? rest.find(other => other.color && counts[other.color] === Math.max(...Object.values(counts)))?.color;
    rest = rest.filter(other => !color || other.color !== color);
  }
  let tempo = estimatedTurns(rest);
  if (card.kind === 'lastStand') tempo *= 0.62;
  const defense = rest.filter(item => DEFENSE.includes(item.kind)).length;
  const playableLast = rest.length === 1 && (rest[0].color === null || rest[0].kind !== 'num');
  const lock = card.kind === 'verdict' || face?.kind === 'ban';
  let value = -23 * tempo - 5 * rest.length + 10 * Math.min(defense, 2) + 20 * Number(playableLast);
  if (!rest.length) value += 600;
  if (request.type === 'play' && face?.kind === 'dodge') value += 26;
  if (carry?.kind === 'num' && carry.value === 7 && view.normalTurns > view.seats.length) {
    const smallest = Math.min(...view.seats.filter((s, i) => i !== request.seat && s.alive).map(s => s.handCount));
    value += Math.max(0, rest.length - smallest - 1) * 9;
  }
  return {value, target, attack, lock};
}

type MoveContext = ReturnType<typeof baseMoveValue>;
const preparedMoves = new WeakMap<PlayerView, WeakMap<PlayOption | RespondOption, MoveContext>>();
const sampledProfiles = new WeakMap<readonly Card[], ReturnType<typeof handProfile>>();

function sampleValue(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, option: PlayOption | RespondOption,
  sample: ReturnType<typeof sampleInformationSet>, exploration: number): number {
  let moves = preparedMoves.get(view);
  if (!moves) { moves = new WeakMap(); preparedMoves.set(view, moves); }
  let context = moves.get(option);
  if (!context) { context = baseMoveValue(view, request, option); moves.set(option, context); }
  const target = sample.opponents.find(item => item.seat === context.target);
  if (!target) return context.value;
  let profile = sampledProfiles.get(target.cards);
  if (!profile) { profile = handProfile(target.cards); sampledProfiles.set(target.cards, profile); }

  const pressure = context.attack + (context.lock ? 4 : 0);
  const vulnerable = context.lock ? profile.defense === 0 : profile.defense + profile.attack === 0;
  const attackValue = pressure * (vulnerable ? 4 : 0.6) - Number(pressure > 0 && !vulnerable && target.handCount <= 2) * 32;
  return context.value + attackValue + exploration * (profile.flexible - profile.attack * 0.4);
}

function optionKeyList(request: Extract<DecisionRequest, { type: 'play' | 'respond' }>): readonly (PlayOption | RespondOption)[] {
  return request.options;
}

function actionMechanism(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>,
  option: PlayOption | RespondOption): string {
  if (option.cardId === null) return 'take';
  const [main, carry] = selectedCards(view, option);
  const face = carry ?? main;
  const features = moveFeatures(request, option, view);
  if (features[1] === 1) return 'clear';
  if (main?.kind === 'wildDiscard' || main?.kind === 'discardAll') return 'batch-discard';
  if (face?.kind === 'dodge') return 'extra-play';
  if (face && DEFENSE.includes(face.kind)) return 'defense';
  if (cardAttack(main) + cardAttack(carry) > 0 || face?.kind === 'ban' || face?.kind === 'verdict') return 'attack';
  if (face?.color === null) return 'wild';
  return 'plain';
}

function diverseCandidates(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>,
  rows: readonly SearchScore[], standardKey: string | undefined, limit: number, prior?: SearchPrior): readonly SearchScore[] {
  const byKey = new Map(rows.map(row => [row.optionKey, row]));
  const policyKey = prior && rows.reduce((best, row) =>
    priorScore(prior, row.optionKey) > priorScore(prior, best.optionKey) ? row : best).optionKey;
  const ordered = [standardKey, policyKey, ...rows.map(row => row.optionKey)].filter((key): key is string => key !== undefined);
  const selected: SearchScore[] = [];
  const mechanisms = new Set<string>();
  for (const key of ordered) {
    const row = byKey.get(key);
    const option = request.options.find(item => item.key === key);
    if (!row || !option) continue;
    const mechanism = actionMechanism(view, request, option);
    if (selected.includes(row) || (mechanisms.has(mechanism) && key !== policyKey)) continue;
    mechanisms.add(mechanism);
    selected.push(row);
    if (selected.length >= limit) return selected;
  }
  for (const row of rows) {
    if (selected.some(item => item.optionKey === row.optionKey)) continue;
    selected.push(row);
    if (selected.length >= limit) break;
  }
  return selected;
}

function seedFor(options: SearchOptions, request: DecisionRequest): number {
  return ((options.seed ?? 1) ^ Math.imul(request.id + 1, 0x85eb_ca6b)) >>> 0;
}

type MaterializedGuide = Omit<SearchGuide, 'prior'> & { readonly prior?: SearchPrior };

function materializeGuide(guide: SearchGuide | undefined, view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>): MaterializedGuide | undefined {
  if (!guide) return undefined;
  const prior = typeof guide.prior === 'function' ? guide.prior(view, request) : guide.prior;
  return {...guide, prior};
}

export function rankSearchOptions(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, options: SearchOptions = {}): SearchScore[] {
  const legal = optionKeyList(request);
  if (!legal.length) return [];
  const budget = Math.max(1, Math.min(DEFAULT_BUDGET_MS, options.timeBudgetMs ?? DEFAULT_BUDGET_MS));
  const sampleLimit = Math.max(1, Math.min(256, Math.floor(options.samples ?? DEFAULT_SAMPLES)));
  const exploration = options.exploration ?? 0.15;
  const clock = searchClock(options);
  const deadline = options.deadline ?? clock() + budget;
  const seed = seedFor(options, request);
  const totals = legal.map(() => 0);
  const visits = legal.map(() => 0);
  for (let sampleIndex = 0; sampleIndex < sampleLimit; sampleIndex += 1) {
    if (clock() >= deadline) break;
    const sample = sampleInformationSet(view, (seed + Math.imul(sampleIndex, SEARCH_STRIDE)) >>> 0, options.publicCards);
    for (let optionIndex = 0; optionIndex < legal.length; optionIndex += 1) {

      if (clock() >= deadline) break;
      totals[optionIndex] += sampleValue(view, request, legal[optionIndex], sample, exploration);
      visits[optionIndex] += 1;
    }
  }
  const rng = createRng(seed ^ 0xa5a5_a5a5);
  const weight = options.prior ? (options.priorWeight ?? 40) : 0;
  return legal.map((option, index) => ({
    optionKey: option.key,
    score: totals[index] / Math.max(1, visits[index]) + tacticPriority(request, option, view)
      + weight * priorScore(options.prior, option.key),
    visits: visits[index],
    tie: nextRandom(rng),
  })).sort((a, b) => b.score - a.score || b.tie - a.tie)
    .map(({ optionKey, score, visits }) => ({ optionKey, score, visits }));
}

export function searchOption(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, options: SearchOptions = {}): string {
  const ranked = rankSearchOptions(view, request, options);
  if (!ranked.length) throw new Error('高手搜索收到空的合法选项');
  return ranked[0].optionKey;
}

class RolloutSignal implements AbortSignal {
  private abortedValue = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deadline: number, private readonly clock: SearchClock) {}

  get aborted(): boolean {

    return this.abortedValue || this.clock() >= this.deadline;
  }

  addEventListener(type: 'abort', listener: () => void): void {
    if (type === 'abort') this.listeners.add(listener);
  }

  removeEventListener(type: 'abort', listener: () => void): void {
    if (type === 'abort') this.listeners.delete(listener);
  }

  abort() {
    if (this.abortedValue) return;
    this.abortedValue = true;
    for (const listener of this.listeners) listener();
  }
}

function rolloutSignal(parent: AbortSignal | undefined, deadline: number, clock: SearchClock) {
  const signal = new RolloutSignal(deadline, clock);
  const parentAbort = () => signal.abort();
  parent?.addEventListener('abort', parentAbort);
  return {
    signal,
    stop() {
      parent?.removeEventListener('abort', parentAbort);
    },
  };
}

function rolloutAgents(state: GameState, rootPerson: number, rootKey: string, seed: number,
  personality: Personality | undefined, forced: { value: boolean }): RunOptions {
  const agents = state.persons.map((_, person): Agent => {
    const base = createHeuristicAgent({
      seed: (seed + Math.imul(person + 1, SEARCH_STRIDE)) >>> 0,
      personality: person === rootPerson ? personality : undefined,
    });
    return {
      pollCoin: base.pollCoin,
      async decide(request, view, signal) {
        checkSignal(signal);
        if (!forced.value && person === rootPerson && request.type === 'play' &&
            request.options.some(option => option.key === rootKey)) {
          forced.value = true;
          return { optionKey: rootKey };
        }
        return base.decide(request, view, signal);
      },
    };
  });
  return { agents };
}

function cloneChain(chain: NonNullable<GameState['chain']>): NonNullable<GameState['chain']> {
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

class SearchChainRuntime extends GameRuntime {
  private anchored = false;
  private forced = false;

  constructor(state: GameState, options: RunOptions, private readonly anchor: NonNullable<GameState['chain']>,
    private readonly rootKey: string) {
    super(state, options);
  }

  override async emit(event: GameEvent): Promise<void> {
    if (!this.anchored && event.type === 'chainStarted' && this.state.chain) {
      Object.assign(this.state.chain, cloneChain(this.anchor));
      this.anchored = true;
    }
    await super.emit(event);
  }

  override async chooseOption(input: OptionDecisionInput): Promise<string> {
    if (!this.forced && input.type === 'respond') {
      this.forced = true;
      if (!input.options.some(option => option.key === this.rootKey)) {
        throw new Error(`高手搜索根回应 ${this.rootKey} 不在锚定连锁的合法选项中`);
      }
      return this.rootKey;
    }
    return super.chooseOption(input);
  }
}

function rolloutValue(state: GameState, rootPerson: number, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, value?: SearchValue): number {
  const rootSeat = state.seats.findIndex(seat => seat.person === rootPerson);
  if (state.result?.winners.includes(rootPerson)) return 1_200;
  if (state.result && !state.result.winners.includes(rootPerson)) return -1_200;
  if (rootSeat < 0 || !state.seats[rootSeat].alive) return -1_200;
  const hand = state.seats[rootSeat].hand;
  const ownHand = hand.length;
  const handTempo = estimatedTurns(hand);
  const blackCards = hand.filter(card => card.color === null).length;
  const defenses = hand.filter(card => DEFENSE.includes(card.kind)).length;
  const deathEyes = hand.filter(card => card.kind === 'deathEye').length;
  const lastStands = hand.filter(card => card.kind === 'lastStand').length;
  const opponents = state.seats
    .filter((seat, index) => index !== rootSeat && seat.alive)
    .map(seat => seat.hand.length);
  const nearestThreat = opponents.length ? Math.min(...opponents) : 0;
  let nextSeat = rootSeat;
  for (let offset = 1; offset <= state.seats.length; offset += 1) {
    const candidate = (rootSeat + state.direction * offset + state.seats.length) % state.seats.length;
    if (state.seats[candidate].alive) {
      nextSeat = candidate;
      break;
    }
  }
  const nextThreat = state.seats[nextSeat].hand.length <= 1 ? -180
    : state.seats[nextSeat].hand.length <= 2 ? -80 : 0;
  const clearDistance = ownHand - nearestThreat;
  const chain = state.chain;
  const chainTotal = chain ? chain.total + Number(chain.verdictColor !== null) : 0;
  const chainRisk = !chain ? 0 : chain.target === rootSeat
    ? (chainTotal >= state.killLine ? -300 : -chainTotal * 8)
      - (chain.locked ? 45 : 0) - (chain.verdictColor !== null ? 35 : 0)
      + (deathEyes * 24 + lastStands * 20)
    : chainTotal * 3 + Number(chain.locked) * 20;
  const person = state.persons[rootPerson];
  const coinValue = (person?.coins ?? 0) * 10
    + (state.coinSaveWindow && person?.coins ? 18 : 0)
    + state.publicPool * 1.5 + state.evilPot * 0.75
    + Number(person?.bet !== null && person?.bet !== undefined) * 4;
  const heuristic = 440 - ownHand * 9 - handTempo * 24 - clearDistance * 3 + blackCards * 4 + defenses * 7
    + deathEyes * 10 + lastStands * 8 + nearestThreat * 2 + nextThreat + chainRisk + coinValue;
  if (!value) return heuristic;
  const publicView = toPlayerView(state, rootSeat);
  const injected = value(publicView, request);
  if (!Number.isFinite(injected)) return heuristic;

  return (Math.max(0, Math.min(1, injected)) * 2 - 1) * 1_200;
}

function isAbortError(error: unknown, signal: RolloutSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === 'AbortError');
}

async function simulatePlayOption(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' }>, optionKey: string,
  sample: InformationSetSample, seed: number, deadline: number, parentSignal: AbortSignal | undefined,
  personality: Personality | undefined, options: SearchOptions): Promise<number | null> {
  const clock = searchClock(options);

  if (request.afterDraw || clock() >= deadline) return null;
  const state = buildSampleWorld(view, sample, seed, options.publicCards);
  state.current = request.seat;
  const timed = rolloutSignal(parentSignal, deadline, clock);
  const forced = { value: false };
  const rootPerson = view.seats[request.seat].person;
  const rolloutOptions = rolloutAgents(state, rootPerson, optionKey, seed, personality, forced);
  const runtime = new GameRuntime(state, {...rolloutOptions, signal: timed.signal});
  const orderCards = makeOrderCards(state, {...rolloutOptions, signal: timed.signal});
  try {
    checkSignal(timed.signal);
    const legal = legalPlays(state.seats[request.seat].hand, state.currentColor, state.currentSymbol);
    if (!legal.some(option => option.key === optionKey)) return null;
    let seat = request.seat;
    let lastTaker: Seat | null = null;
    let bonus = false;
    for (let step = 0; step < 2; step += 1) {
      const move = await takePlayStep(runtime, seat, bonus, orderCards);
      checkSignal(timed.signal);
      if (move.taker !== null) lastTaker = move.taker;
      if (!move.extraPlay || state.result) break;
      const rootSeat = state.seats.findIndex(item => item.person === rootPerson);
      if (rootSeat < 0 || !state.seats[rootSeat].alive || move.taker === rootSeat) break;

      seat = rootSeat;
      bonus = true;
    }

    if (!state.result) {

      const anchor = lastTaker ?? request.seat;
      const opponent = nextStateAlive(state, anchor);
      if (opponent !== request.seat && state.seats[opponent].alive &&
          state.normalTurns < state.rules.turnCap) {
        state.current = opponent;
        state.normalTurns += 1;
        await takePlayStep(runtime, opponent, false, orderCards);
        checkSignal(timed.signal);
      }
    }
    return rolloutValue(state, rootPerson, request, options.value);
  } catch (error) {
    if (isAbortError(error, timed.signal)) return null;
    throw error;
  } finally {
    timed.stop();
  }
}

async function simulateRespondOption(view: PlayerView, request: Extract<DecisionRequest, { type: 'respond' }>, optionKey: string,
  sample: InformationSetSample, seed: number, deadline: number, parentSignal: AbortSignal | undefined,
  personality: Personality | undefined, options: SearchOptions): Promise<number | null> {
  const clock = searchClock(options);
  if (clock() >= deadline) return null;
  const state = buildSampleWorld(view, sample, seed, options.publicCards);
  if (!state.chain) return null;
  const legal = responseOptions(state, state.chain);
  const option = legal.find(item => item.key === optionKey);
  if (!option) return null;
  const rootPerson = view.seats[request.seat].person;
  const anchor = cloneChain(state.chain);
  const timed = rolloutSignal(parentSignal, deadline, clock);
  const forced = { value: false };
  const rolloutOptions = rolloutAgents(state, rootPerson, optionKey, seed, personality, forced);
  const runtime = new SearchChainRuntime(state, {...rolloutOptions, signal: timed.signal}, anchor, optionKey);
  try {
    checkSignal(timed.signal);

    delete state.coinEvent;
    const first = anchor.steps[0];
    if (!first) return null;
    const start = {
      card: first.card,
      carry: first.carry,
      total: 0,
      locked: false,
      verdictColor: null,
    };

    await startChain(runtime, anchor.initiator, start);
    checkSignal(timed.signal);
    return rolloutValue(state, rootPerson, request, options.value);
  } catch (error) {
    if (isAbortError(error, timed.signal)) return null;
    throw error;
  } finally {
    timed.stop();
  }
}

async function searchWithRollouts(view: PlayerView, request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, options: SearchOptions,
  parentSignal: AbortSignal | undefined, personality: Personality | undefined): Promise<SearchRolloutResult> {
  const legal = optionKeyList(request);
  const clock = searchClock(options);
  const started = clock();
  const deadline = options.deadline ?? started + Math.max(1, Math.min(DEFAULT_BUDGET_MS, options.timeBudgetMs ?? DEFAULT_BUDGET_MS));
  const staticRanking = rankSearchOptions(view, request, {
    ...options,
    timeBudgetMs: Math.max(1, Math.min(20, deadline - clock())),
    clock,
  });
  const standard = createHeuristicAgent({
    seed: ((options.seed ?? 1) ^ 0x3c6e_f372) >>> 0,
    personality,
  });

  const standardReply = await standard.decide({...request, coinActions: []}, view, parentSignal);
  const standardKey = 'optionKey' in standardReply ? standardReply.optionKey : undefined;
  const tacticKey = chooseTactic(request, view)?.optionKey;

  const sampleLimit = Math.max(1, Math.min(64, Math.floor(options.rolloutSamples ?? options.samples ?? 2)));
  const candidateLimit = Math.min(legal.length, Math.max(1, Math.min(8, Math.floor(options.candidateLimit ?? 5))));
  const candidates = diverseCandidates(view, request, staticRanking, standardKey ?? tacticKey, candidateLimit, options.prior);
  const totals = new Map(staticRanking.map(row => [row.optionKey, 0]));
  const visits = new Map(staticRanking.map(row => [row.optionKey, 0]));
  const sumSquares = new Map<string, number>();
  let rollouts = 0;
  let complete = true;
  const evaluate = async (row: SearchScore, sample: InformationSetSample, sampleSeed: number): Promise<number | null> => {
    checkSignal(parentSignal);
    if (clock() >= deadline) return null;
    return request.type === 'play'
      ? simulatePlayOption(view, request, row.optionKey, sample, sampleSeed, deadline, parentSignal, personality, options)
      : simulateRespondOption(view, request, row.optionKey, sample, sampleSeed, deadline, parentSignal, personality, options);
  };

  if (candidates.length) {
    const firstSeed = options.seed ?? 1;
    const firstSample = sampleInformationSet(view, firstSeed >>> 0, options.publicCards);
    for (const row of candidates) {
      const value = await evaluate(row, firstSample, firstSeed >>> 0);
      if (value === null) { complete = false; break; }
      rollouts += 1;
      totals.set(row.optionKey, (totals.get(row.optionKey) ?? 0) + value);
      visits.set(row.optionKey, (visits.get(row.optionKey) ?? 0) + 1);
      sumSquares.set(row.optionKey, (sumSquares.get(row.optionKey) ?? 0) + value * value);
    }
    for (let sampleIndex = 1; complete && sampleIndex < sampleLimit; sampleIndex += 1) {
      checkSignal(parentSignal);
      if (clock() >= deadline) { complete = false; break; }
      const sampleSeed = ((options.seed ?? 1) + Math.imul(sampleIndex, SEARCH_STRIDE)) >>> 0;
      const sample = sampleInformationSet(view, sampleSeed, options.publicCards);
      const totalVisits = [...visits.values()].reduce((sum, value) => sum + value, 0);
      const selected = candidates.slice().sort((left, right) => {
        const leftVisits = visits.get(left.optionKey) ?? 0;
        const rightVisits = visits.get(right.optionKey) ?? 0;
        const leftMean = (totals.get(left.optionKey) ?? 0) / Math.max(1, leftVisits);
        const rightMean = (totals.get(right.optionKey) ?? 0) / Math.max(1, rightVisits);
        const leftUcb = leftMean + 190 * Math.sqrt(Math.log(totalVisits + 1) / Math.max(1, leftVisits));
        const rightUcb = rightMean + 190 * Math.sqrt(Math.log(totalVisits + 1) / Math.max(1, rightVisits));
        return rightUcb === leftUcb ? leftVisits - rightVisits : rightUcb - leftUcb;
      })[0];
      const value = await evaluate(selected, sample, sampleSeed);
      if (value === null) { complete = false; break; }
      rollouts += 1;
      totals.set(selected.optionKey, (totals.get(selected.optionKey) ?? 0) + value);
      visits.set(selected.optionKey, (visits.get(selected.optionKey) ?? 0) + 1);
      sumSquares.set(selected.optionKey, (sumSquares.get(selected.optionKey) ?? 0) + value * value);
    }
  }
  const baselineKey = standardKey && candidates.some(row => row.optionKey === standardKey)
    ? standardKey : candidates[0]?.optionKey;
  const baselineMean = baselineKey ? (totals.get(baselineKey) ?? 0) / (visits.get(baselineKey) || 1) : 0;
  const visitedScores = new Map<string, number>();
  for (const row of staticRanking) {
    const n = visits.get(row.optionKey) ?? 0;
    if (!n) continue;
    const mean = (totals.get(row.optionKey) ?? 0) / n;

    const variance = Math.max(0, (sumSquares.get(row.optionKey) ?? 0) / n - mean ** 2);
    const uncertainty = n > 1 ? Math.sqrt(variance / (n - 1)) : 0;
    const score = row.score * 0.20 + mean - baselineMean - 0.35 * uncertainty
      + (row.optionKey === standardKey ? 12 : 0);
    visitedScores.set(row.optionKey, score);
  }
  const visitedFloor = visitedScores.size ? Math.min(...visitedScores.values()) - 1 : undefined;
  const ranked = staticRanking.map(row => ({
    optionKey: row.optionKey,
    score: visitedScores.get(row.optionKey) ?? (visitedFloor === undefined
      ? row.score : Math.min(row.score * 0.35, visitedFloor)),
    visits: visits.get(row.optionKey) ?? 0,
  })).sort((left, right) => right.score - left.score);
  return {ranked, complete, rollouts, elapsedMs: Math.max(0, clock() - started)};
}

export async function rankSearchOptionsWithRollouts(view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, options: SearchOptions = {},
  signal?: AbortSignal, personality?: Personality): Promise<SearchScore[]> {
  return (await searchWithRollouts(view, request, options, signal, personality)).ranked;
}

export async function searchOptionsWithRollouts(view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, options: SearchOptions = {},
  signal?: AbortSignal, personality?: Personality): Promise<SearchRolloutResult> {
  return searchWithRollouts(view, request, options, signal, personality);
}

function isPlayOrResponse(request: DecisionRequest): request is Extract<DecisionRequest, { type: 'play' | 'respond' }> {
  return request.type === 'play' || request.type === 'respond';
}

export interface SearchAgentOptions {
  readonly seed: number;
  readonly timeBudgetMs?: number;
  readonly samples?: number;
  readonly clock?: SearchClock;
  readonly personality?: Personality;
  readonly knownCards?: () => PublicCards;
  readonly guide?: SearchGuide | SearchGuideFactory;
  readonly onSearch?: SearchObserver;
}

export function createSearchAgent({ seed, timeBudgetMs = DEFAULT_BUDGET_MS, samples = DEFAULT_SAMPLES,
  clock, personality, knownCards, guide, onSearch }: SearchAgentOptions): Agent {
  const fallback = createHeuristicAgent({ seed: (seed ^ 0x3c6e_f372) >>> 0, personality });
  let decisionCount = 0;
  return {
    pollCoin: fallback.pollCoin,
    async decide(request, view, signal): Promise<DecisionResponse> {
      checkSignal(signal);
      const decisionClock = clock ?? Date.now;
      const decisionBudget = Math.max(1, Math.min(DEFAULT_BUDGET_MS, timeBudgetMs));
      const decisionDeadline = decisionClock() + decisionBudget;
      if (isPlayOrResponse(request)) {
        const clear = request.options.find(option => clearsHand(request, option, view));
        if (clear) return {optionKey: clear.key};

        if (request.type === 'respond' && request.options.every(option => option.key === 'take') &&
            lastLegendTakeWins(request, view)) return {optionKey: 'take'};
      }
      const tactic = chooseTactic(request, view);
      if (tactic?.coin && request.coinActions.includes(tactic.coin)) return { coin: tactic.coin };
      if (tactic?.optionKey && 'options' in request && request.options.some(option => option.key === tactic.optionKey)) {
        return { optionKey: tactic.optionKey };
      }
      if (tactic?.cardIds && (request.type === 'selectCards' || request.type === 'orderCards' || request.type === 'duelPick')) {
        return { cardIds: [...tactic.cardIds] };
      }
      if (!isPlayOrResponse(request) || request.options.length === 1 || (request.type === 'play' && request.afterDraw)) {
        return fallback.decide(request, view, signal);
      }
      const seedForDecision = (seed + Math.imul(decisionCount++, SEARCH_STRIDE)) >>> 0;
      const publicCards = knownCards?.();
      const configuredGuide = typeof guide === 'function' ? guide(view, request) : guide;
      const resolvedGuide = materializeGuide(configuredGuide, view, request);
      const result = await searchWithRollouts(view, request, {
        seed: seedForDecision,
        timeBudgetMs: decisionBudget,
        deadline: decisionDeadline,
        samples,
        clock,
        publicCards,
        ...resolvedGuide,
      }, signal, personality);
      if (result.rollouts > 0) onSearch?.(view, request, result.ranked);
      if (!result.complete || !result.ranked.length) {

        return fallback.decide(request, view, signal);
      }
      const optionKey = result.ranked[0].optionKey;
      checkSignal(signal);
      return { optionKey };
    },
  };
}

export interface WinRateOptions {
  readonly samples?: number;
  readonly timeBudgetMs?: number;
  readonly seed?: number;
  readonly clock?: SearchClock;
  readonly publicCards?: PublicCards;
}

export async function estimateOptionWinRates(view: PlayerView,
  request: Extract<DecisionRequest, { type: 'play' | 'respond' }>, value: SearchValue,
  { samples = 8, timeBudgetMs = 400, seed, clock, publicCards }: WinRateOptions = {},
  signal?: AbortSignal): Promise<Map<string, number>> {
  const options: SearchOptions = { value, clock, publicCards, seed };
  const now = searchClock(options);
  const deadline = now() + Math.max(1, timeBudgetMs);
  const base = seedFor(options, request);
  const totals = new Map<string, { sum: number; n: number }>();
  for (let s = 0; s < Math.max(1, samples); s += 1) {
    if (now() >= deadline || signal?.aborted) break;
    const worldSeed = (base + Math.imul(s, SEARCH_STRIDE)) >>> 0;
    const sample = sampleInformationSet(view, worldSeed, publicCards);
    for (const option of request.options) {
      if (now() >= deadline || signal?.aborted) break;
      const scored = request.type === 'play'
        ? await simulatePlayOption(view, request, option.key, sample, worldSeed, deadline, signal, undefined, options)
        : await simulateRespondOption(view, request, option.key, sample, worldSeed, deadline, signal, undefined, options);
      if (scored === null || !Number.isFinite(scored)) continue;

      const p = Math.max(0, Math.min(1, (scored / 1_200 + 1) / 2));
      const total = totals.get(option.key) ?? { sum: 0, n: 0 };
      total.sum += p;
      total.n += 1;
      totals.set(option.key, total);
    }
  }
  return new Map([...totals].map(([key, { sum, n }]) => [key, sum / n]));
}
