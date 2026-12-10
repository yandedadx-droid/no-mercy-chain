import { carriedDigit, numberProtected } from './outcomes';
import { cardLabel, message } from './messages';
import { cardName } from './cards';
import { beginCoinEvent, endCoinEvent } from './coins';
import { DRAW_VALUES } from './config';
import type { DecisionRequest } from './decisions';
import { receivePacket } from './kill';
import { shuffle } from './rng';
import type { GameRuntime } from './runtime';
import { nextAlive } from './state';
import type { Card, CardKind, Seat } from './types';

type Reaction = Pick<Extract<DecisionRequest, {type: 'react'}>, 'context' | 'prompt' | 'promptMessage' | 'ownValue' | 'opponent' | 'high' | 'veto'>;

async function react(runtime: GameRuntime, seat: Seat, kinds: readonly CardKind[], details: Reaction) {
  const player = runtime.state.seats[seat];
  const key = await runtime.chooseOption({
    type: 'react', seat, ...details,
    get options() {
      return [...player.hand.filter(card => kinds.includes(card.kind)).map(card => ({
        key: 'card:' + card.id, label: cardName(card), labelMessage: cardLabel(card),
      })), {key: 'pass', label: '不出', labelMessage: message('option.pass')}];
    },
  });
  if (key === 'pass') return null;
  const index = player.hand.findIndex(card => 'card:' + card.id === key);
  if (index < 0) throw Error('回应牌已不在手中');
  return player.hand.splice(index, 1)[0];
}

async function targetSeat(runtime: GameRuntime, seat: Seat, digit: 0 | 7) {
  const {seats, persons} = runtime.state;
  const options = seats.flatMap((s,i) => s.alive && i !== seat
    ? [{seat: i, key: String(i), labelMessage: message('option.target', { seat: i }), label: persons[s.person].name + '（座位 ' + (i + 1) + '）'}] : []);
  return Number(await runtime.chooseOption({type: 'target', seat, digit, options,
    promptMessage: message('prompt.target', { digit }), prompt: digit === 0 ? '选择决斗对手' : '选择与你换位的玩家'}));
}

function discard(runtime: GameRuntime, cards: Card[]) {

  runtime.state.discardPile.splice(-1, 0, ...cards);
}

async function swap(runtime: GameRuntime, seat: Seat) {
  const target = await targetSeat(runtime, seat, 7);
  await runtime.emit({type: 'swapRequested', seat, target});
  let responder = target;
  for (;;) {
    const other = responder === target ? seat : target;
    const card = await react(runtime, responder, responder === target ? ['counter','dodge'] : ['counter'],
      {context: 'swap', opponent: other,
        promptMessage: message(responder === target ? 'prompt.swap' : 'prompt.swapBounced', { opponent: other }), prompt: responder === target ? '换位请求：闪取消、反弹回，或接受' : '换位被弹回：出反继续，或放弃'});
    if (card) discard(runtime, [card]);
    if (card?.kind === 'counter') {
      await runtime.emit({type: 'swapBounced', seat: responder, card});
      if (await runtime.checkHand(responder)) return;
      responder = other;
      continue;
    }
    if (card || responder === seat) {
      await runtime.emit({type: 'swapCancelled', seat});
      if (card) await runtime.checkHand(responder);
    } else {
      const {seats} = runtime.state;
      [seats[seat].person, seats[target].person] = [seats[target].person, seats[seat].person];
      await runtime.emit({type: 'swapDone', seat, target});
    }
    return;
  }
}

async function shuffleHands(runtime: GameRuntime, actor: Seat) {
  const {state} = runtime;
  const participants = new Set<Seat>();
  let seat = actor;
  do {
    seat = nextAlive(state, seat);
    participants.add(seat);
  } while (seat !== actor);
  let veto = false;
  let changed: boolean;
  do {
    changed = false;
    for (const seat of participants) {
      const card = await react(runtime, seat, ['dodge','counter'], {context: 'shuffle', veto,
        promptMessage: message('prompt.shuffle', { veto }), prompt: '大洗牌' + (veto ? '已被否决' : '将会进行') + '：闪退出、反切换否决，或不出'});
      if (!card) continue;
      discard(runtime, [card]);
      if (card.kind === 'dodge') {
        participants.delete(seat);
        await runtime.emit({type: 'shuffleOptOut', seat, card});
      } else {
        veto = !veto;
        changed = true;
        await runtime.emit({type: 'shuffleVetoChanged', seat, card, veto});
      }
      if (await runtime.checkHand(seat)) return;
    }
  } while (changed);
  if (veto) return runtime.emit({type: 'shuffleCancelled', seat: actor});
  const seats = [...participants];
  const pool = shuffle(seats.flatMap(s => state.seats[s].hand), state.rng);
  for (const s of seats) state.seats[s].hand = pool.splice(0, state.seats[s].hand.length);
  await runtime.emit({type: 'shuffleDone', seats});
}

async function drawPenalty(runtime: GameRuntime, target: Seat, initiator: Seat, count: number, lastAdder: Seat | null) {
  const {state} = runtime;
  const start = state.pendingCards.length;
  while (state.pendingCards.length - start < count) {
    if (!state.drawPile.length) {
      if (state.discardPile.length <= 1) break;
      state.drawPile = shuffle(state.discardPile.splice(0, state.discardPile.length - 1), state.rng);
      await runtime.emit({type: 'reshuffled', count: state.drawPile.length});
    }
    const needed = count - (state.pendingCards.length - start);
    state.pendingCards.push(...state.drawPile.splice(-needed).reverse());
  }
  const cards = state.pendingCards.slice(start);
  if (cards.length) await runtime.emit({type: 'drew', seat: target, count: cards.length, privateTo: {seat: target, cards}});
  await receivePacket(runtime, {target, initiator, lastAdder, source: 'duel'}, cards);
}

async function duel(runtime: GameRuntime, seat: Seat, fixed: number) {
  const {state} = runtime;
  const bonus = await beginCoinEvent(runtime, 'duel');
  const target = await targetSeat(runtime, seat, 0);
  await runtime.emit({type: 'duelStarted', seat, target});
  const refusal = await react(runtime, target, ['dodge','parry4','parry8'],
    {context: 'duelChallenge', promptMessage: message('prompt.duelChallenge'), prompt: '接受决斗，或用弹反取消、用闪拒绝'});
  if (refusal) {
    discard(runtime, [refusal]);
    await runtime.emit({type: 'duelCancelled', seat: target, card: refusal});
    await endCoinEvent(runtime);
    await runtime.checkHand(target);
    return;
  }

  async function checkCommittedHand(s: Seat) {
    if (!state.seats[s].hand.length) {
      await endCoinEvent(runtime);
    }
    return runtime.checkHand(s);
  }
  async function commit(s: Seat) {
    const id = await runtime.duelPick(s);
    let card: Card | null = null;
    if (id !== null) {
      const hand = state.seats[s].hand;
      const index = hand.findIndex(c => c.id === id);
      if (index < 0) throw Error('决斗扣牌已不在手中');
      [card] = hand.splice(index, 1);
      state.pendingCards.push(card);
    }
    await runtime.emit({type: 'duelPicked', seat: s});
    return card;
  }
  const actorCard = await commit(seat);
  if (actorCard && await checkCommittedHand(seat)) return;
  const targetCard = await commit(target);
  if (targetCard && await checkCommittedHand(target)) return;
  const a = actorCard?.value ?? 0, b = targetCard?.value ?? 0;
  let high = true, passes = 0, responder = target;
  while (passes < 2) {
    const ownValue = responder === seat ? a : b;
    const card = await react(runtime, responder, ['counter'], {context: 'duelMode', high, ownValue,
      promptMessage: message('prompt.duelMode', { ownValue, high }), prompt: '你的扣牌为 ' + ownValue + '，当前比' + (high ? '大' : '小') + '，是否出反切换？'});
    if (card) {
      state.pendingCards.push(card);
      high = !high;
      passes = 0;
      await runtime.emit({type: 'duelModeFlipped', seat: responder, card, high});
      if (await checkCommittedHand(responder)) return;
    } else passes++;
    responder = responder === target ? seat : target;
  }
  await runtime.emit({type: 'duelRevealed', seat, target, actorCard, targetCard});
  const actorWins = high ? a > b : a < b;
  const winner = actorWins ? seat : target, loser = actorWins ? target : seat;
  const penalty = Math.floor(state.killLine / 2) + fixed + bonus;
  await runtime.emit({type: 'duelResult', winner, loser, penalty});
  state.coinEvent!.duelWinner = winner;
  await drawPenalty(runtime, loser, seat, penalty, fixed ? seat : null);
  await endCoinEvent(runtime);
}

export async function resolveCarriedNumber(runtime: GameRuntime, seat: Seat, black: Card, carry: Card) {
  const {state} = runtime;
  const digit = carriedDigit(carry);
  if (digit === null || numberProtected(state)) return false;
  const label = {0: '决斗', 7: '换位', 10: '大洗牌'}[digit];
  const key = await runtime.chooseOption({type: 'confirm', seat, digit, promptMessage: message('prompt.activate', { digit }), prompt: '是否发动' + label + '？',
    options: [{key: 'yes', label: '发动' + label, labelMessage: message('option.activate', { digit })}, {key: 'no', label: '不发动', labelMessage: message('option.decline')}]});
  if (key === 'no') return false;
  await runtime.emit({type: 'numberActivated', seat, digit});
  if (digit === 0) await duel(runtime, seat, DRAW_VALUES[black.kind] ?? 0);
  if (digit === 7) await swap(runtime, seat);
  if (digit === 10) await shuffleHands(runtime, seat);
  return digit === 0;
}
