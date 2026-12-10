import { lastStandLimit } from './outcomes';
import { spendCoin } from './coins';
import { message } from './messages';
import type { CoinAction, DecisionRequest } from './decisions';
import { toPlayerView } from './view';
import { makeOrderCards } from './legends';
import { legalPlays, takePlayStep } from './play';
import { checkSignal, GameRuntime, type OptionDecisionInput, type SelectCardsInput, type RunOptions } from './runtime';
import { nextAlive } from './state';
import type { Card, GameResult, GameState, Seat } from './types';

export type { RunOptions } from './runtime';

const running = new WeakSet<GameState>();

class CoinReply {
  constructor(readonly action: CoinAction) {}
}
class RefreshPlay {
  constructor(readonly drawnId: number | undefined, readonly prompt: string) {}
}

function coinTransport(options: RunOptions, remember: (request: DecisionRequest) => void): RunOptions {
  return { ...options, agents: options.agents.map(agent => ({
    async decide(request, view, signal) {
      const presented = Object.freeze({ ...request, coinActions: view.coinActions });
      remember(presented);
      const reply = await agent.decide(presented, view, signal);
      if (reply && typeof reply === 'object' && 'coin' in reply) {
        if (!view.coinActions.includes(reply.coin)) throw Error(`${request.type} 决策的硬币动作不可用`);
        throw new CoinReply(reply.coin);
      }
      return reply;
    },
  })) };
}

class CoinRuntime extends GameRuntime {
  private refreshedPlay?: RefreshPlay;
  private readonly order: ReturnType<typeof makeOrderCards>;
  constructor(state: GameState, private readonly source: RunOptions) {
    const transport = coinTransport(source, request => this.recordDecision(request));
    super(state, transport);
    this.order = makeOrderCards(state, transport);
  }

  async poll(forSeat?: Seat) {
    const { state } = this;
    let redrawn = false;
    for (let i = 0; i < state.seats.length; i++) {
      checkSignal(this.source.signal);
      const seat = (state.current + i) % state.seats.length;
      const player = state.seats[seat];
      const agent = this.source.agents[player.person];
      if (!player.alive || !agent.pollCoin) continue;
      const action = agent.pollCoin(toPlayerView(state, seat));
      if (action !== null) {
        await spendCoin(this, seat, action);
        if (seat === forSeat && action === 'mercy') redrawn = true;
      }
    }
    return redrawn;
  }

  private async request<T>(seat: Seat, send: (redrawn: boolean) => Promise<T>, alreadyPolled = false): Promise<T> {
    let redrawn = alreadyPolled ? false : await this.poll(seat);
    for (;;) {
      try {
        return await send(redrawn);
      } catch (reply) {
        if (!(reply instanceof CoinReply)) throw reply;
        checkSignal(this.source.signal);
        await spendCoin(this, seat, reply.action);
        redrawn = await this.poll(seat) || redrawn || reply.action === 'mercy';
      }
    }
  }

  override chooseOption(input: OptionDecisionInput) {
    if (input.type === 'play') {
      const previous = this.refreshedPlay;
      this.refreshedPlay = undefined;
      const drawnId = input.afterDraw ? this.state.seats[input.seat].hand.at(-1)!.id : previous?.drawnId;
      const prompt = previous?.drawnId !== undefined ? previous.prompt : input.prompt;
      return this.request(input.seat, redrawn => {
        if (redrawn) throw new RefreshPlay(drawnId, prompt);
        if (drawnId === undefined) return super.chooseOption(input);
        const options = input.options.filter(o => o.cardId === drawnId || o.carryId === drawnId);
        return super.chooseOption({ ...input, options, afterDraw: true, prompt, promptMessage: message('prompt.afterDraw') });
      }, !!previous && !input.afterDraw);
    }
    return this.request(input.seat, async () => {
      if (input.type === 'save' && !this.state.persons[this.state.seats[input.seat].person].coins) {
        const options = input.options.filter(option => option.key !== 'mercy');
        if (!options.length) return 'noSave';
        return super.chooseOption({ ...input, options });
      }
      return super.chooseOption(input);
    });
  }

  override duelPick(seat: Seat) {

    return this.request(seat, () => super.duelPick(seat));
  }

  override selectCards(input: SelectCardsInput) {
    return this.request(input.seat, redrawn => {
      if (!redrawn) return super.selectCards(input);
      const hand = this.state.seats[input.seat].hand;
      if (input.promptMessage?.key === 'prompt.lastStand') {
        const max = lastStandLimit(this.state.rules, hand.length);
        return super.selectCards({ ...input, candidates: hand, max, promptMessage: message('prompt.lastStand', { max }), prompt: `选择暗弃到牌堆底的牌，最多 ${max} 张` });
      }
      if (input.promptMessage?.key === 'prompt.discardExtras') {
        const candidates = hand.filter(card => card.color === this.state.currentColor);
        return super.selectCards({ ...input, candidates, max: candidates.length });
      }
      const count = Math.min(input.max, hand.length);
      return super.selectCards({ ...input, candidates: hand, min: count, max: count,
        promptMessage: message('prompt.deathEye', { count }), prompt: `选择放回牌堆顶的 ${count} 张牌` });
    });
  }

  async playStep(seat: Seat, bonus: boolean) {
    for (;;) {
      try {
        const step = await takePlayStep(this, seat, bonus, this.orderCards.bind(this));
        this.refreshedPlay = undefined;
        return step;
      } catch (change) {
        if (!(change instanceof RefreshPlay)) throw change;
        const { currentColor, currentSymbol, seats } = this.state;

        if (change.drawnId !== undefined &&
            !legalPlays(seats[seat].hand, currentColor, currentSymbol, change.drawnId).length) {
          await this.emit({ type: 'passed', seat });
          return { extraPlay: false, taker: null };
        }
        this.refreshedPlay = change;
      }
    }
  }

  async orderCards(seat: Seat, cards: Card[]) {

    const { state } = this;
    const hand = state.seats[seat].hand;
    const pending = state.pendingCards.length;
    state.pendingCards.push(...cards);
    hand.splice(0, hand.length, ...hand.filter(card => !cards.includes(card)));
    try {
      return await this.request(seat, () => this.order(seat, cards));
    } finally {
      hand.push(...state.pendingCards.splice(pending));
    }
  }
}

export async function runGame(state: GameState, options: RunOptions): Promise<GameResult> {
  checkSignal(options.signal);
  if (running.has(state)) throw new Error('此对局已在运行中');
  if (state.result) return state.result;
  if (options.agents.length !== state.persons.length || state.persons.some((_, i) => !options.agents[i]?.decide)) {
    throw new Error('每位玩家都需要一个能做决策的 Agent');
  }
  running.add(state);
  try {
    return await playTurns(new CoinRuntime(state, options));
  } finally {
    running.delete(state);
  }
}

async function playTurns(runtime: CoinRuntime): Promise<GameResult> {
  const { state } = runtime;
  await runtime.emit({ type: 'gameStarted', firstSeat: state.current });

  while (!state.result) {
    const alive = state.seats.flatMap((s, i) => s.alive ? [i] : []);
    if (alive.length === 0) throw new Error('对局中没有存活玩家');
    const empty = alive.find(seat => state.seats[seat].hand.length === 0);
    if (empty !== undefined) return runtime.finish('emptyHand', [empty]);
    if (alive.length === 1) return runtime.finish('lastAlive', alive);

    if (state.normalTurns >= state.rules.turnCap) {
      const least = Math.min(...alive.map(seat => state.seats[seat].hand.length));
      return runtime.finish('turnCap', alive.filter(seat => state.seats[seat].hand.length === least));
    }

    if (!state.seats[state.current].alive) state.current = nextAlive(state, state.current);
    const seat = state.current;
    await runtime.poll();
    await runtime.emit({ type: 'turnStarted', seat, normalTurns: ++state.normalTurns });
    let lastTaker: Seat | null = null;
    let isBonusPlay = false;
    do {
      const { taker, extraPlay } = await runtime.playStep(seat, isBonusPlay);
      if (state.result) return state.result;
      if (taker !== null) lastTaker = taker;
      isBonusPlay = extraPlay && state.seats[seat].alive && taker !== seat;
    } while (isBonusPlay);

    state.current = nextAlive(state, lastTaker ?? seat);
  }
  return state.result;
}
