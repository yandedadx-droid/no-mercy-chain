import type { AbortSignal, Agent, DecisionRequest, DecisionResponse, LastDecisionOptions } from './decisions';
import { EVENT_DATA_VERSION, eventForVersion, type EventDataVersion, type GameEvent } from './events';
import { voidFutureBets } from './coins';
import { message } from './messages';
import { immutableCopy } from './snapshot';
import type { GameResult, GameSnapshot, GameState, Seat } from './types';
import { toPlayerView } from './view';

export interface RunOptions {

  agents: readonly Agent[];

  eventDataVersion?: EventDataVersion;

  onEvent?(event: GameEvent, snapshot: GameSnapshot): void | Promise<void>;
  signal?: AbortSignal;
}

type EngineFields = 'id' | 'person' | 'coinActions';
type OptionRequest = Extract<DecisionRequest, { options: readonly unknown[] }>;
type RequestInput<R> = R extends DecisionRequest ? Omit<R, EngineFields> : never;
export type OptionDecisionInput = RequestInput<OptionRequest>;
export type SelectCardsInput = RequestInput<Extract<DecisionRequest, { type: 'selectCards' }>>;

type DuelPickInput = RequestInput<Extract<DecisionRequest, { type: 'duelPick' }>>;

function abortError(): Error {
  const error = new Error('对局已中止');
  error.name = 'AbortError';
  return error;
}

export function checkSignal(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw abortError();
}

async function waitFor<T>(signal: AbortSignal | undefined, start: () => T | Promise<T>): Promise<T> {
  checkSignal(signal);
  if (!signal) return start();
  let onAbort!: () => void;
  const aborted = new Promise<never>((_, reject) => { onAbort = () => reject(abortError()) });
  signal.addEventListener('abort', onAbort);
  try {
    const result = await Promise.race([aborted, Promise.resolve().then(() => {
      checkSignal(signal);
      return start();
    })]);
    checkSignal(signal);
    return result;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

function invalid(request: DecisionRequest, message: string): Error {
  return new Error(`座位 ${request.seat + 1} 的 ${request.type} 决策 #${request.id} 无效：${message}`);
}

export class GameRuntime {
  private readonly latestRequests = new Map<number, DecisionRequest>();

  constructor(readonly state: GameState, private readonly options: RunOptions) {}

  protected recordDecision(request: DecisionRequest) {
    this.latestRequests.set(request.person, request);
  }

  lastOptionsFor(seat: Seat): LastDecisionOptions | null {
    const req = this.latestRequests.get(this.state.seats[seat].person);
    if (!req) return null;
    const base = { id: req.id, type: req.type, coinActions: req.coinActions };
    if ('options' in req) {
      const options = req.options.map(({ key, labelMessage }) => labelMessage ? { key, labelMessage } : { key });
      return req.type === 'react' ? { ...base, options, context: req.context } : { ...base, options };
    }
    const cards = req.type === 'orderCards' ? req.cards : req.candidates;
    const required = req.type === 'duelPick' ? 1 : cards.length;
    const { min, max } = req.type === 'selectCards' ? req : { min: required, max: required };
    return { ...base, options: [], selection: { min, max, cardIds: cards.map(card => card.id) } };
  }

  get eventDataVersion(): EventDataVersion {
    return this.options.eventDataVersion ?? EVENT_DATA_VERSION;
  }

  async emit(event: GameEvent): Promise<void> {
    const { signal, onEvent } = this.options;
    checkSignal(signal);
    if (onEvent) await waitFor(signal, () => onEvent(immutableCopy(eventForVersion(event, this.eventDataVersion)), immutableCopy(this.state)));
  }

  private async ask(input: OptionDecisionInput | SelectCardsInput | DuelPickInput) {
    const { state } = this;
    const person = state.seats[input.seat].person;
    const req: DecisionRequest = immutableCopy({ ...input, id: ++state.decisionCounter, person, coinActions: [] });
    this.recordDecision(req);
    const reply: DecisionResponse = await waitFor(this.options.signal, () =>
      this.options.agents[person].decide(req, toPlayerView(state, input.seat), this.options.signal));
    if (!reply || typeof reply !== 'object') throw invalid(req, '需要一个决策回复对象');
    if ('coin' in reply) throw invalid(req, '当前没有可用的硬币动作');
    return { req, reply };
  }

  async chooseOption(input: OptionDecisionInput): Promise<string> {
    const { req, reply } = await this.ask(input);
    if (!('optionKey' in reply)) throw invalid(req, '请用 optionKey 指定一个合法选项');
    if (!('options' in req) || !req.options.some(option => option.key === reply.optionKey)) {
      throw invalid(req, `不存在的 optionKey「${reply.optionKey}」`);
    }
    return reply.optionKey;
  }

  selectCards(input: SelectCardsInput): Promise<number[]> {
    return this.chooseCardIds(input, input.min, input.max);
  }

  async duelPick(seat: Seat): Promise<number | null> {
    const candidates = this.state.seats[seat].hand.filter(card => card.kind === 'num' && card.color !== null);
    if (candidates.length === 0) return null;
    const ids = await this.chooseCardIds({ type: 'duelPick', seat, candidates,
      promptMessage: message('prompt.duelPick'), prompt: '扣一张彩色数字牌（有就必须扣）' }, 1, 1);
    return ids[0];
  }

  private async chooseCardIds(input: SelectCardsInput | DuelPickInput, min: number, max: number): Promise<number[]> {
    const { req, reply } = await this.ask(input);
    if (!('cardIds' in reply) || !Array.isArray(reply.cardIds)) throw invalid(req, '请用 cardIds 指定所选卡牌');
    const ids = [...reply.cardIds];
    if (new Set(ids).size !== ids.length) throw invalid(req, '同一张牌不能重复选择');
    if (ids.length < min || ids.length > max) {
      throw invalid(req, input.type === 'duelPick' ? '必须扣一张彩色数字牌' : `请选 ${min} 至 ${max} 张牌`);
    }
    const eligible = new Set(input.candidates.map(card => card.id));
    if (ids.some(id => !eligible.has(id))) throw invalid(req, 'cardIds 包含候选范围以外的卡牌');
    return ids;
  }

  async finish(reason: GameResult['reason'], seats: Seat[]): Promise<GameResult> {
    const { state } = this;
    const result = { reason, winners: seats.map(seat => state.seats[seat].person), normalTurns: state.normalTurns };
    await voidFutureBets(this);
    state.result = result;
    await this.emit({ type: 'gameOver', result });
    return result;
  }

  async checkHand(seat: Seat): Promise<boolean> {

    const count = this.state.seats[seat].hand.length;
    if (count === 0) {
      await this.finish('emptyHand', [seat]);
      return true;
    }
    if (count === 1) await this.emit({ type: 'uno', seat });
    return false;
  }
}
