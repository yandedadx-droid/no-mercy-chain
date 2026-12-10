import { message } from './messages';
import { endCoinEvent, setCoinSaveSeat } from './coins';
import type { DecisionOption } from './decisions';
import type { GameRuntime } from './runtime';
import type { Card, ChainPublic, GameResult, Seat } from './types';

type Receipt = Pick<ChainPublic, 'target' | 'initiator' | 'lastAdder'>;
type IncomingReceipt = Receipt & { flipped?: number; source?: 'chain' | 'duel' };
type DeadCoinHook = (runtime: GameRuntime, seat: Seat, receipt: Receipt) => void | Promise<void>;

export async function distributeDeadCoins(runtime: GameRuntime, seat: Seat) {
  const { state } = runtime;
  const person = state.persons[state.seats[seat].person];
  if (state.coinEvent) return;
  const amount = person.coins;
  if (!amount) return;
  person.coins = 0;
  state.publicPool += amount;
  await runtime.emit({ type: 'coinMoved', from: seat, to: 'public', amount, reason: 'inherit' });
}

async function finishReceipt(runtime: GameRuntime, reason: GameResult['reason'], winner: Seat, taker: Seat) {
  await endCoinEvent(runtime);
  if (runtime.state.chain) {
    runtime.state.chain = null;
    await runtime.emit({ type: 'chainEnded', taker });
  }
  await runtime.finish(reason, [winner]);
}

async function eliminate(runtime: GameRuntime, receipt: Receipt, packet: Card[], distribute: DeadCoinHook,
  source: 'chain' | 'duel' | 'backlash', flipped: number) {
  const { state } = runtime;
  const { target, lastAdder } = receipt;
  const player = state.seats[target];
  state.drawPile.unshift(...player.hand.splice(0), ...packet);
  player.alive = false;
  state.eliminationOrder.push(player.person);
  await runtime.emit({ type: 'eliminated', seat: target, lastAdder, cause: {
    received: packet.length, flipped, drawn: packet.length - flipped, killLine: state.killLine,
    source, initiator: receipt.initiator, lastRaiser: lastAdder, yourLastOptions: runtime.lastOptionsFor(target),
  } });

  const previous = state.killLine;
  state.killLine = Math.max(state.rules.killLineMin, previous - state.rules.killLineStep);
  if (previous !== state.killLine) await runtime.emit({ type: 'killLineChanged', previous, current: state.killLine });

  if (lastAdder !== null && state.seats[lastAdder].alive && state.publicPool > 0) {
    state.publicPool--;
    state.persons[state.seats[lastAdder].person].coins++;
    await runtime.emit({ type: 'coinMoved', from: 'public', to: lastAdder, amount: 1, reason: 'reward' });
  }
  await distribute(runtime, target, receipt);
  const alive = state.seats.flatMap((s, i) => s.alive ? [i] : []);
  if (alive.length === 1) await finishReceipt(runtime, 'lastAlive', alive[0], target);
}

export async function receivePacket(runtime: GameRuntime, receipt: IncomingReceipt, cards: readonly Card[],
  distribute: DeadCoinHook = distributeDeadCoins): Promise<Seat> {
  const { state } = runtime;
  const count = cards.length;
  const release = () => state.pendingCards.splice(state.pendingCards.length - count);
  if (count < state.killLine) {
    state.seats[receipt.target].hand.push(...release());
    return receipt.target;
  }
  setCoinSaveSeat(state, receipt.target);
  try {
    return await resolveKillMoment(runtime, receipt, count, release, distribute);
  } finally {
    setCoinSaveSeat(state, null);
  }
}

async function resolveKillMoment(runtime: GameRuntime, receipt: IncomingReceipt, count: number,
  release: () => Card[], distribute: DeadCoinHook) {
  const { state } = runtime;
  const { initiator } = receipt;
  let { target, lastAdder } = receipt;
  let reflected = false;
  for (;;) {
    const player = state.seats[target];
    const person = state.persons[player.person];
    await runtime.emit({ type: 'killMoment', seat: target, count, initiator });
    const options: DecisionOption[] = [];
    if (player.hand.some(c => c.kind === 'deathEye')) options.push({ key: 'deathEye', labelMessage: message('option.save.deathEye'), label: '亮出死亡之眼' });
    if (target !== initiator && player.hand.some(c => c.kind === 'lastStand')) {
      options.push({ key: 'lastStand', labelMessage: message('option.save.lastStand'), label: '亮出背水一战' });
    }
    if (reflected && person.coins > 0) options.push({ key: 'mercy', labelMessage: message('option.save.mercy'), label: '花一枚硬币使用仁慈' });
    const key = options.length ? await runtime.chooseOption({
      type: 'save', seat: target, options, promptMessage: message('prompt.save'), prompt: '斩杀时刻，请选择自救方式',
    }) : 'noSave';
    if (key === 'noSave') {
      await eliminate(runtime, { target, initiator, lastAdder }, release(), distribute,
        reflected ? 'backlash' : receipt.source ?? 'chain', receipt.flipped ?? 0);
      return target;
    }
    if (key === 'mercy') {

      state.drawPile.unshift(...release());
      person.coins--;
      state.publicPool++;
      await runtime.emit({ type: 'coinMoved', from: target, to: 'public', amount: 1, reason: 'backlash' });
      await runtime.emit({ type: 'mercyUsed', seat: target, count: 0, backlash: true });
      return target;
    }
    const [card] = player.hand.splice(player.hand.findIndex(c => c.kind === key), 1);
    state.discardPile.splice(state.discardPile.length - 1, 0, card);
    await runtime.emit({ type: 'saveRevealed', seat: target, card });
    if (!player.hand.length) {
      state.drawPile.unshift(...release());
      await finishReceipt(runtime, 'emptyHand', target, target);
      return target;
    }
    if (key === 'deathEye') {
      player.hand.push(...release());
      return target;
    }

    if (player.hand.length === 1) await runtime.checkHand(target);
    setCoinSaveSeat(state, initiator);
    await runtime.emit({ type: 'backlash', from: target, to: initiator, count });
    lastAdder = target;
    target = initiator;
    reflected = true;
  }
}
