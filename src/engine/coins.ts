import type { CoinAction } from './decisions';
import { receiveCards } from './draw';
import type { GameRuntime } from './runtime';
import type { BetSettlement, GameSnapshot, GameState, PersonId, PublicBet, Seat } from './types';

const BET_BONUS = 3;

function outstandingBettors(state: GameSnapshot): readonly PersonId[] {
  return state.betOrder ?? state.persons.flatMap((person, id) => person.bet === null ? [] : [id]);
}

export function publicBets(state: GameSnapshot): PublicBet[] {
  const bets: PublicBet[] = [...(state.betHistory ?? [])];
  for (const person of outstandingBettors(state)) {
    const eventId = state.persons[person].bet!;
    const attached = state.coinEvent !== undefined && state.eventCounter === eventId;
    bets.push({ person, eventId, status: attached ? 'attached' : 'waiting' });
  }
  return bets;
}

export function betBonus(state: GameSnapshot, eventId: number): number {
  if (!state.rules.betPlus3) return 0;
  return outstandingBettors(state).filter(id => state.persons[id].bet === eventId).length * BET_BONUS;
}

type CoinSaveWindow = { coinSaveSeat?: Seat };

export function setCoinSaveSeat(state: GameState & CoinSaveWindow, seat: Seat | null) {
  if (seat === null) {
    delete state.coinSaveSeat;
    delete state.coinSaveWindow;
  } else {
    state.coinSaveSeat = seat;
    state.coinSaveWindow = true;
  }
}

export function availableCoins(state: GameSnapshot & Readonly<CoinSaveWindow>, seat: Seat | null): CoinAction[] {
  if (seat === null || !state.seats[seat].alive || state.result) return [];
  const person = state.persons[state.seats[seat].person];
  if (!person.coins) return [];
  const actions: CoinAction[] = state.coinSaveSeat === seat ? [] : ['mercy'];
  if (person.bet === null) actions.push('malice');
  return actions;
}

export async function spendCoin(runtime: GameRuntime, seat: Seat, action: CoinAction) {
  const { state } = runtime;
  if (!availableCoins(state, seat).includes(action)) throw Error('当前不可用的硬币动作');
  const player = state.seats[seat];
  const person = state.persons[player.person];
  person.coins--;
  if (action === 'mercy') {
    state.publicPool++;
    state.drawPile.unshift(...player.hand.splice(0));
    await runtime.emit({ type: 'coinMoved', from: seat, to: 'public', amount: 1, reason: 'mercy' });
    const { drawn } = await receiveCards(runtime, seat, state.rules.mercyRedraw);
    await runtime.emit({ type: 'mercyUsed', seat, count: drawn.length, backlash: false });
  } else {
    const eventId = state.eventCounter + 1;
    (state.betOrder ??= [...outstandingBettors(state)]).push(player.person);
    person.bet = eventId;
    await runtime.emit({ type: 'coinMoved', from: seat, to: 'stake', amount: 1, reason: 'bet' });
    await runtime.emit({ type: 'betPlaced', seat, eventId });
  }
}

export async function beginCoinEvent(runtime: GameRuntime, kind: 'chain' | 'duel') {
  const { state } = runtime;
  if (state.coinEvent) throw Error('上一个押注事件尚未结算');
  const eventId = ++state.eventCounter;
  state.coinEvent = { kind, eliminationStart: state.eliminationOrder.length };
  const bets = outstandingBettors(state).filter(id => state.persons[id].bet === eventId);
  for (const person of bets) {
    const seat = state.seats.findIndex(s => s.person === person);
    await runtime.emit({ type: 'betAttached', seat, eventId });
  }
  return betBonus(state, eventId);
}

function closeStake(state: GameState, settlement: BetSettlement) {
  state.persons[settlement.person].bet = null;
  if (state.betOrder) state.betOrder.splice(state.betOrder.indexOf(settlement.person), 1);
  (state.betHistory ??= []).push(settlement);
}

export async function voidFutureBets(runtime: GameRuntime) {

  if (runtime.eventDataVersion === 1) return;
  const { state } = runtime;
  for (const person of [...outstandingBettors(state)]) {
    const eventId = state.persons[person].bet!;
    if (eventId <= state.eventCounter) continue;
    const seat = state.seats.findIndex(s => s.person === person);
    const settlement: Extract<BetSettlement, { status: 'void' }> = {
      person, eventId, status: 'void', outcome: 'void', principalReturned: 1, potShare: 0, estateShare: 0,
    };
    closeStake(state, settlement);
    state.persons[person].coins++;
    await runtime.emit({ type: 'coinMoved', from: 'stake', to: seat, amount: 1, settlement });
  }
}

export async function endCoinEvent(runtime: GameRuntime, duelWinner?: Seat) {
  const { state } = runtime;
  const event = state.coinEvent;
  if (!event) return;

  if (event.kind === 'duel') {
    state.discardPile.splice(-1, 0, ...state.pendingCards.splice(0));
    duelWinner ??= event.duelWinner;
  }
  const dead = state.eliminationOrder.slice(event.eliminationStart);

  if (dead.length && state.seats.filter(s => s.alive).length === 1) await voidFutureBets(runtime);
  const stakes = [...outstandingBettors(state)].filter(person =>
    state.persons[person].bet === state.eventCounter || dead.includes(person));
  const winners = stakes.filter(person => dead.length && !dead.includes(person))
    .map(person => state.seats.findIndex(s => s.person === person));
  const heir = event.kind === 'duel' && duelWinner !== undefined && state.seats[duelWinner].alive ? duelWinner : 'public';

  const payouts: { from: Seat | 'pot'; to: Seat | 'public' }[] = [];
  function allocate(from: Seat | 'pot', amount: number) {
    for (let i = 0; i < amount; i++) {
      payouts.push({ from, to: winners.length ? winners[payouts.length % winners.length] : heir });
    }
  }
  if (winners.length) allocate('pot', state.evilPot);
  for (const person of dead) {
    allocate(state.seats.findIndex(s => s.person === person), state.persons[person].coins);
  }
  for (const person of stakes) {
    const eventId = state.persons[person].bet!;
    const seat = state.seats.findIndex(s => s.person === person);
    const outcome = dead.includes(person) ? 'dead' : dead.length ? 'hit' : 'miss';
    const shares = payouts.filter(move => move.to === seat);
    const potShare = shares.filter(move => move.from === 'pot').length;
    const settlement: Extract<BetSettlement, { status: 'settled' }> = {
      person, eventId, outcome, status: 'settled', principalReturned: Number(outcome === 'hit'),
      potShare, estateShare: shares.length - potShare,
    };
    closeStake(state, settlement);
    if (outcome === 'hit') {
      state.persons[person].coins++;
      await runtime.emit({ type: 'coinMoved', from: 'stake', to: seat, amount: 1, reason: 'refund' });
    } else if (outcome === 'dead') {
      state.publicPool++;
      await runtime.emit({ type: 'coinMoved', from: 'stake', to: 'public', amount: 1, reason: 'deadStake' });
    } else {
      state.evilPot++;
      await runtime.emit({ type: 'coinMoved', from: 'stake', to: 'pot', amount: 1, reason: 'miss' });
    }
    await runtime.emit({ type: 'betResolved', eventId, seat, outcome, settlement });
  }
  for (const { from, to } of payouts) {
    if (from === 'pot') state.evilPot--;
    else state.persons[state.seats[from].person].coins--;
    if (to === 'public') state.publicPool++;
    else state.persons[state.seats[to].person].coins++;
    await runtime.emit({ type: 'coinMoved', from, to, amount: 1, reason: from === 'pot' ? 'payout' : 'inherit' });
  }
  delete state.coinEvent;
}
