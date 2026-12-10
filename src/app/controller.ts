import { configureOpponents, createHeuristicAgent, createRandomAgent, type Level } from '../ai';
export { levelNames, levels, type Level } from '../ai/levels';
import { createTable, GameRecorder } from './gameLog';
import { eventForSeat, eventLogFields, runGame, toPlayerView } from '../engine';
import type { AbortSignal as EngineSignal, CoinAction, RulesConfig, DecisionResponse, GameEvent, GameSnapshot, PlayerView, Seat } from '../engine';
import { describeEvent } from './eventLog';
import { updateDuel } from './duel';
import { HumanAgent } from './humanAgent';
import { WorkerDecisions } from './workerDecisions';
import { TableStore } from './store';
import { AtmosphereTracker, type Atmosphere } from './atmosphere';
import { waitForReaction, withReactionTime } from './pacing';

import { delays, type Speed } from './settings';
export { delays, type Speed } from './settings';

export function eventDuration(event: GameEvent, speed: Speed) {
  const base = delays[speed];
  switch (event.type) {
    case 'killMoment':
    case 'gameOver': return Math.min(2400, Math.round(base * 1.45));
    case 'eliminated': return Math.round(base * 1.2);
    case 'saveRevealed': return Math.round(base * 1.2);
    case 'took': return Math.round(base * 1.25);
    case 'cardPlayed': return Math.round(base * (event.carry ? 1.35 : 1.05));
    case 'chainStarted': return Math.round(base * 1.1);
    case 'chainPassed':
    case 'chainBounced': return Math.round(base * .8);
    case 'drew':
    case 'discardedFromHand':
    case 'lastStandDiscarded': return Math.round(base * 1.2);
    case 'flipped':
    case 'duelRevealed': return Math.round(base * 1.05);
    case 'uno': return Math.round(base * .7);
    case 'killLineChanged': return Math.round(base * .8);
    case 'coinMoved':
    case 'betAttached': return Math.round(base * .5);
    case 'passed':
    case 'chainEnded': return Math.round(base * .65);
    default: return base;
  }
}

export function breathingGap(speed: Speed) {
  return speed === 'slow' ? 220 : speed === 'medium' ? 160 : 0;
}

export function playbackSpeed(speed: Speed, watching: 'playing' | 'choice' | 'fast' | 'finish'): Speed {
  if (watching === 'finish') return 'instant';
  return watching === 'fast' && speed !== 'instant' ? 'fast' : speed;
}

export interface Settings {
  seed: number;
  players: number;
  firstSeat?: Seat;
  rules?: Pick<RulesConfig, 'firstRoundProtection' | 'betPlus3' | 'lastStandCap'>;
  speed: Speed;

  bots?: 'random' | 'standard' | 'legacy';
  difficulty?: Level;
  autoplay?: boolean;
  offloadDecisions?: boolean;
  debug?: boolean;
}

export function botsFromQuery(params: URLSearchParams): NonNullable<Settings['bots']> {
  const bots = params.get('bots');
  return bots === 'random' || bots === 'legacy' ? bots : 'standard';
}

export class GameController {
  private static readonly debugGames = new Set<GameController>();

  static resourceCounts() {
    let timers = 0, subscribers = 0;
    for (const game of GameController.debugGames) {
      if (game.timer !== undefined) timers++;
      subscribers += game.store.subscriberCount;
    }
    return {games: GameController.debugGames.size, timers, subscribers};
  }

  readonly store = new TableStore();
  private readonly abort = new AbortController();
  private readonly human = new HumanAgent((request, view) => {
    if (request) this.fastForwarding = false;
    this.store.update(view ? {request, view} : {request});
    if (request?.type === 'save') this.onSavePrompt?.();
  }, view => {
    const {queuedCoin} = this.store.getSnapshot();
    if (!queuedCoin) return null;
    const available = view.coinActions.includes(queuedCoin);
    this.store.update({queuedCoin: null, coinNotice: available ? null : '安全点时动作已不可用，硬币未使用'});
    return available ? queuedCoin : null;
  });
  private readonly recorder: GameRecorder;
  private readonly atmosphere: AtmosphereTracker;
  private readonly opponents?: ReturnType<typeof configureOpponents>;
  private readonly game;
  private worker?: WorkerDecisions;
  private running?: Promise<void>;
  private fastForwarding = false;
  private timer?: ReturnType<typeof setTimeout>;
  private wake?: () => void;
  private reactionTimer?: ReturnType<typeof setTimeout>;
  private reactionWake?: () => void;

  presentation?: {event: GameEvent; duration: number};
  readonly settings: Settings;
  readonly opening: {readonly seat: Seat; readonly name: string};
  constructor(settings: Settings, private present?: (event: GameEvent, view: PlayerView, speed: Speed, base: number, atmosphere: Atmosphere) => number, private cancelPresentation?: () => void, private onSavePrompt?: () => void) {
    this.settings = {...settings};
    if (settings.difficulty && settings.bots !== 'random' && settings.bots !== 'legacy') this.opponents = configureOpponents(settings.difficulty, settings.seed);
    this.atmosphere = new AtmosphereTracker(settings.seed);
    this.game = createTable(settings);
    this.recorder = new GameRecorder({
      players: settings.players, seed: settings.seed, firstSeat: settings.firstSeat ?? null,
      rules: {...this.game.rules}, bots: settings.bots === 'random' ? 'random' : 'standard', autoplay: !!settings.autoplay,
    });
    const view = toPlayerView(this.game, 0);
    this.opening = {seat:view.current, name:view.seats[view.current].name};
    this.store.update({view});
  }

  replaySettings(seed: number): Settings {
    return {...this.settings, seed, firstSeat:(this.opening.seat + 1) % this.settings.players};
  }

  exportLog() {
    const log = this.recorder.export();
    return {...log, config: {...log.config, ...(this.opponents && {difficulty: this.settings.difficulty})}};
  }

  start() {
    if (this.abort.signal.aborted) return Promise.resolve();
    if (this.settings.debug) GameController.debugGames.add(this);
    if (!this.running && this.settings.offloadDecisions && this.settings.bots !== 'random' && typeof Worker !== 'undefined') {

      try { this.worker = new WorkerDecisions({level: this.opponents ? this.settings.difficulty : undefined, dealSeed: this.settings.seed}); }
      catch { this.worker = undefined; }
    }
    return this.running ??= runGame(this.game, {
      agents: this.game.persons.map((_, i) => {
        if (i === 0 && !this.settings.autoplay) return this.recorder.wrap(this.human, i);
        const seed = ((this.settings.seed >>> 0) + i + 1) >>> 0;
        const bot = this.settings.bots === 'random' ? createRandomAgent(seed)
          : this.opponents?.agent(i) ?? createHeuristicAgent({seed});
        const recorded = this.recorder.wrap(this.worker?.agent(i,seed,bot) ?? bot, i);
        return withReactionTime(recorded, {
          pace: () => playbackSpeed(this.settings.speed, this.store.getSnapshot().watching),
          seed,
          clock: {now: () => Date.now(), wait: (ms, signal) => this.waitReactionFor(ms, signal)},
          paused: () => this.store.getSnapshot().paused,
          skipped: () => this.fastForwarding || this.store.getSnapshot().watching === 'finish' || this.abort.signal.aborted,

          thinking: this.settings.autoplay ? undefined : state => this.store.update({thinking: state}),
        });
      }),
      signal: this.abort.signal,
      onEvent: (event, snapshot) => this.receive(event, snapshot),
    }).then(() => {}, error => {
      if (!this.abort.signal.aborted) this.store.update({ error: String(error) });
    }).finally(() => this.worker?.close());
  }

  private async receive(event: GameEvent, snapshot: GameSnapshot) {

    const seat = snapshot.seats.findIndex(s => s.person === 0);
    const view = toPlayerView(snapshot, seat);
    this.recorder.record(event, view);
    const visible = eventForSeat(event, seat);
    const previous = this.store.getSnapshot();
    const publicEvent = eventForSeat(event, null), humanSeat = this.settings.autoplay ? null : seat;
    const intent = this.opponents?.observe(publicEvent, view.seats, humanSeat, view.topCard) ?? '';
    this.worker?.observe(publicEvent, view.seats, humanSeat, view.topCard);
    const out = !this.settings.autoplay && !view.result && !view.chain && !view.seats[seat].alive && previous.watching === 'playing';
    let killMoment = previous.killMoment;
    switch (visible.type) {
      case 'killMoment':
        killMoment = {seat: visible.seat, count: visible.count, line: view.killLine, reflected: killMoment?.reflected ?? false};
        break;
      case 'backlash':
        killMoment = {seat: visible.to, count: visible.count, line: view.killLine, reflected: true};
        break;
      case 'chainEnded':
      case 'turnStarted':
      case 'gameOver':
        killMoment = null;
        break;
    }
    const speed = playbackSpeed(this.settings.speed, previous.watching);
    const base = eventDuration(visible, speed);
    const atmosphere = this.atmosphere.advance(visible, view);
    const duration = previous.queuedCoin || this.fastForwarding ? 0 : this.present?.(visible, view, speed, base, atmosphere) ?? base;
    this.presentation = {event:visible, duration};
    this.store.update({
      view, atmosphere, killMoment, duel: updateDuel(previous.duel, visible, view),
      ...(visible.type === 'swapDone' && previous.view?.seat !== seat ? {
        swapNotice: '你已换至座位 ' + (seat + 1) + '，现在使用该座位的 ' + view.hand.length + ' 张手牌',
      } : {}),
      ...(!view.seats[seat].alive || view.result ? {queuedCoin: null} : {}),
      log: visible.type === 'gameStarted' ? [] : [{event: visible, text: describeEvent(visible, view), ...(intent && {intent}), ...eventLogFields(visible, view),
        ...((snapshot.coinEvent || visible.type === 'chainEnded') && {group:{
          id:snapshot.eventCounter, kind:snapshot.coinEvent?.kind ?? 'chain',
        }})}, ...previous.log],
      ...(this.settings.debug ? {debugSnapshot: snapshot} : {}),
      ...(out ? {watching: 'choice', paused: true} : {}),
    });
    if (this.abort.signal.aborted) return;
    const mode = this.store.getSnapshot().watching;
    if (mode !== 'finish') {

      const wait = duration + (this.settings.speed === 'instant' || previous.queuedCoin || this.fastForwarding ? 0 : breathingGap(speed));
      await new Promise<void>(resolve => {
        this.wake = resolve;
        this.timer = setTimeout(resolve, wait);
      });
      this.timer = undefined;
      this.wake = undefined;
    }
    while (this.store.getSnapshot().paused && !this.abort.signal.aborted) {
      await new Promise<void>(resolve => { this.wake = resolve; });
      this.wake = undefined;
    }
  }

  private waitReaction(ms: number, signal?: EngineSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (this.reactionTimer !== undefined) {
          clearTimeout(this.reactionTimer);
          this.reactionTimer = undefined;
        }
        if (this.reactionWake === wake) this.reactionWake = undefined;
        signal?.removeEventListener('abort', onAbort);
        if (error) reject(error); else resolve();
      };
      const wake = () => finish();
      const onAbort = () => {
        const error = new Error('对局已中止');
        error.name = 'AbortError';
        finish(error);
      };
      if (signal?.aborted || this.abort.signal.aborted) return onAbort();
      this.reactionWake = wake;
      signal?.addEventListener('abort', onAbort);

      if (!this.store.getSnapshot().paused) this.reactionTimer = setTimeout(wake, Math.max(0, ms));
    });
  }

  private waitReactionFor(ms: number, signal?: EngineSignal) {
    return waitForReaction(ms,
      {now: () => Date.now(), wait: (slice, sig) => this.waitReaction(slice, sig)},
      () => this.store.getSnapshot().paused,
      () => this.fastForwarding || this.store.getSnapshot().watching === 'finish' || this.abort.signal.aborted,
      signal);
  }

  fastForwardToDecision() {
    const {request, paused, view} = this.store.getSnapshot();
    if (request || paused || view?.result || this.fastForwarding || this.abort.signal.aborted) return false;
    this.fastForwarding = true;
    this.cancelPresentation?.();
    if (this.presentation) this.presentation = {...this.presentation, duration:0};
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.wake?.();
    }
    if (this.reactionTimer !== undefined) {
      clearTimeout(this.reactionTimer);
      this.reactionTimer = undefined;
    }
    this.reactionWake?.();
    this.store.update({});
    return true;
  }

  skipKillMoment(event: GameEvent) {
    if (event.type === 'killMoment') this.skipPresentation(event);
  }

  skipPresentation(event: GameEvent) {
    if (!['killMoment','flipped','duelRevealed','saveRevealed','deathEyeUsed'].includes(event.type) || this.store.getSnapshot().log[0]?.event !== event) return;
    clearTimeout(this.timer);
    if (this.timer !== undefined) this.wake?.();
  }

  answer(id: number, response: DecisionResponse) {
    if (this.store.getSnapshot().paused || !this.human.answer(id, response)) return false;
    this.store.update({swapNotice: null, coinNotice: null});
    return true;
  }

  useCoin(action: CoinAction) {
    const {view, request, paused, queuedCoin} = this.store.getSnapshot();
    if (!view || paused || queuedCoin || this.settings.autoplay || this.abort.signal.aborted) return false;
    if (!(request?.coinActions ?? view.coinActions).includes(action)) return false;
    if (request) return this.answer(request.id, {coin: action});
    this.store.update({queuedCoin: action, coinNotice: null});

    if (this.timer !== undefined && this.wake) {
      clearTimeout(this.timer);
      this.cancelPresentation?.();
      this.timer = setTimeout(this.wake, 0);
    }
    return true;
  }

  setSpeed(speed: Speed) { this.settings.speed = speed; }

  pause() {
    this.store.update({paused: true});

    if (this.reactionTimer !== undefined) {
      clearTimeout(this.reactionTimer);
      this.reactionTimer = undefined;
      this.reactionWake?.();
    }
  }
  resume() {
    this.store.update({paused: false});
    if (this.timer === undefined) this.wake?.();
    this.reactionWake?.();
  }

  spectate(watching: 'fast' | 'finish') {
    this.store.update({watching});
    this.resume();
  }

  dispose() {
    this.abort.abort();
    this.worker?.close();
    clearTimeout(this.timer);
    this.wake?.();
    if (this.reactionTimer !== undefined) clearTimeout(this.reactionTimer);
    this.reactionWake?.();
    this.store.dispose();
    GameController.debugGames.delete(this);
  }
}
