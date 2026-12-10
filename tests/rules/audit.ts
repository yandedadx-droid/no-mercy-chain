import { createRandomAgent } from '../../src/ai/random';
import {
  createGame, createRng, nextRandom, runGame, toPlayerView,
  type Agent, type Card, type Color, type DecisionRequest, type GameSnapshot, type GameEvent,
} from '../../src/engine';
import { expectedPlays, expectedResponses } from './options';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sameOptions(actual: string[], expected: string[], rule: string) {
  const keys = new Set(actual);
  if (actual.length !== keys.size || actual.length !== expected.length || expected.some(key => !keys.has(key))) {
    throw new Error(rule + ' actual=' + JSON.stringify(actual) + ' expected=' + JSON.stringify(expected));
  }
}

function nextSeat(state: GameSnapshot, seat: number) {
  for (let n = 0; n < state.seats.length; n++) {
    seat = (seat + state.direction + state.seats.length) % state.seats.length;
    if (state.seats[seat].alive) return seat;
  }
  throw new Error('§9 no surviving seat');
}

function returnSeat(state: GameSnapshot, from: number, target: number, protectedSeats: ReadonlySet<number>) {
  const size = state.seats.length;
  for (let offset = 0; offset < size; offset++) {
    const seat = (from - state.direction * offset + size) % size;
    if (seat !== target && state.seats[seat].alive && !protectedSeats.has(seat)) return seat;
  }
  return null;
}

const printedDraw: Partial<Record<Card['kind'], number>> = { plus2: 2, plus4: 4, wild6: 6, wild10: 10, parry4: 4, parry8: 8 };
const printed = (card: Card | null) => card ? printedDraw[card.kind] ?? 0 : 0;

export function gameConfig(seed: number) {
  const players = 3 + seed % 4;
  const mask = Math.floor(seed / 4) % 8;
  return {
    seed, players, humanSeat: null, firstSeat: Math.floor(seed / 32) % players,
    rules: { firstRoundProtection: !!(mask & 1), betPlus3: !!(mask & 2), lastStandCap: mask & 4 ? 5 : 10 },
  };
}

export function auditStats() {
  return {
    games: 0, cells: Array<number>(32).fill(0), events: 0, decisions: 0, turns: 0,
    plays: 0, afterDraw: 0, responses: 0, lockedResponses: 0, bounces: 0,
    takes: 0, kills: 0, eliminations: 0, saves: 0, activations: 0, duelPicks: 0,
    r25SaveActionSamples: 0, r26LivingRewardSamples: 0, r26DeadRewardSamples: 0,
    bets: 0, mercy: 0, shuffles: 0, swaps: 0, endings: { lastAlive: 0, emptyHand: 0, turnCap: 0 },
  };
}

function conservation(state: GameSnapshot, counts: Uint8Array) {
  counts.fill(0);
  let total = 0;
  function visit(zone: readonly Card[]) {
    for (const card of zone) {
      check(Number.isInteger(card.id) && card.id >= 0 && card.id < 106 && !counts[card.id], '§2 physical card ID ' + card.id);
      counts[card.id] = 1;
      total++;
    }
  }
  visit(state.drawPile);
  visit(state.discardPile);
  visit(state.pendingCards);
  let coins = state.publicPool + state.evilPot;
  for (const seat of state.seats) {
    visit(seat.hand);
    check(seat.alive || !seat.hand.length, '§6 dead hand');
  }
  for (const p of state.persons) {
    check(Number.isInteger(p.coins) && p.coins >= 0, '§8 negative or fractional balance');
    coins += p.coins + Number(p.bet !== null);
  }
  check(total === 106, '§2 card count ' + total);
  check(state.publicPool >= 0 && state.evilPot >= 0 && coins === state.seats.length, '§8 coin conservation');
}

type AuditObserver = (seed: number, event: GameEvent, snapshot: GameSnapshot) => void;

async function playSeed(seed: number, stats: ReturnType<typeof auditStats>, inspect?: AuditObserver) {
  const config = gameConfig(seed);
  const state = createGame(config);
  const seen = new Uint8Array(106);
  const protectedSeats = new Set<number>();
  let locked = false, deliverer = -1, target = -1, total = 0;
  let normalSeat = -1, turns = 0, taker: number | null = null;
  let chainReceiver: number | null = null, lastAdder: number | null = null;
  let declaredColor: Color | null = null, verdict: Color | null = null;
  let flipped = 0, matched = false;
  let rewardDue: { seat: number; dead: boolean } | null = null;
  let actorPerson = -1, killInitiator = -1;
  let duelLoser = -1, duelAmount = 0;
  let activePlay: Extract<GameEvent, { type: 'cardPlayed' }> | undefined;
  let replyFace: Card | undefined, lastStandCount = 0, dueled = false;
  let afterDrawId: number | undefined, mercyDrawing = false;
  let expectedKill: {seat: number; count: number} | null = null;
  let reflected = false, ended = false;
  let selectedBottom: number[] = [], topFirst: number[] = [];
  let attached = 0;
  const duelPicks = new Map<number, number | null>();
  let checkpoint = 'setup';

  function decision(req: DecisionRequest) {
    stats.decisions++;
    checkpoint = req.type + ' #' + req.id;
    check(req.seat >= 0 && state.seats[req.seat].alive && state.seats[req.seat].person === req.person, 'R-29 decision owner');
    const hand = state.seats[req.seat].hand;
    if (req.type === 'play' || req.type === 'respond') {
      const actual = req.options.map(o => o.cardId === null ? 'take' :
        [req.type, o.cardId, ...(o.carryId === null ? [] : [o.carryId])].join(':'));
      if (req.type === 'play') {
        stats.plays++;
        if (req.afterDraw) {
          stats.afterDraw++;
          check(afterDrawId !== undefined, 'R-30 missing new card');
        }
        sameOptions(actual, expectedPlays(hand, state.currentColor, state.currentSymbol, req.afterDraw ? afterDrawId : undefined), 'R-05/R-30');
      } else {
        stats.responses++;
        if (locked) stats.lockedResponses++;
        check(req.seat === target && req.chain.locked === locked && req.chain.total === total && req.chain.lastAdder === lastAdder, '§5 recipient, lock or amount');
        check(req.chain.verdictColor === verdict && req.chain.protected.length === protectedSeats.size && req.chain.protected.every(s => protectedSeats.has(s)), 'R-12 protected seats');
        sameOptions(actual, expectedResponses(hand, state.currentColor, state.currentSymbol, locked, returnSeat(state, deliverer, target, protectedSeats) !== null), 'R-13/R-15');
      }
    } else if (req.type === 'duelPick') {
      stats.duelPicks++;
      const digits = hand.filter(c => c.color !== null && c.kind === 'num').map(c => String(c.id));
      sameOptions(req.candidates.map(c => String(c.id)), digits, 'R-22 duel candidates');
      check(digits.length > 0, 'R-22 no digit requires no pick');
    } else if (req.type === 'save') {
      stats.saves++;

      function expectedCoinActions(seat: number): string[] {
        const seatState = state.seats[seat];
        const person = state.persons[seatState.person];
        if (!seatState.alive || state.result || person.coins <= 0) return [];
        const actions: string[] = seat === req.seat ? [] : ['mercy'];
        if (person.bet === null) actions.push('malice');
        return actions;
      }
      for (const [seat, seatState] of state.seats.entries()) {
        if (!seatState.alive) continue;
        stats.r25SaveActionSamples++;
        sameOptions([...toPlayerView(state, seat).coinActions], expectedCoinActions(seat),
          `R-25 save seat=${seat} req.seat=${req.seat}`);
      }
      sameOptions([...req.coinActions], expectedCoinActions(req.seat), `R-25 current req.seat=${req.seat}`);
      const eligible: string[] = [];
      if (hand.some(c => c.kind === 'deathEye')) eligible.push('deathEye');
      if (!reflected && req.seat !== killInitiator && hand.some(c => c.kind === 'lastStand')) eligible.push('lastStand');
      if (reflected && state.persons[req.person].coins > 0) eligible.push('mercy');
      sameOptions(req.options.map(o => o.key), eligible, 'R-02/R-17/R-18 save');
    } else if (req.type === 'confirm') {
      check(!state.rules.firstRoundProtection || turns > config.players, 'R-03 premature activation prompt');
      check(activePlay?.card.color === null && req.digit === activePlay.carry?.value, 'R-21 carried digit');
    } else if (req.type === 'selectCards' && req.reason === '背水一战') {
      check(req.min === 0 && req.max === Math.min(config.rules.lastStandCap, Math.floor(hand.length / 2)), 'R-07/R-14 discard limit');
      sameOptions(req.candidates.map(c => String(c.id)), hand.map(c => String(c.id)), 'R-07/R-14 eligible cards');
    }
  }

  const agents: Agent[] = state.persons.map((_, person) => {
    const bot = createRandomAgent((seed ^ 0xa5a5a5a5) + person * 0x9e3779b9);
    const coins = createRng((seed ^ 0x165667b1) + person);
    return { async decide(req, view) {
      decision(req);
      if (req.coinActions.length && nextRandom(coins) < 0.08) {
        return { coin: req.coinActions[Math.floor(nextRandom(coins) * req.coinActions.length)] };
      }
      const answer = await bot.decide(req, view);
      if (req.type === 'orderCards' && 'cardIds' in answer) topFirst = answer.cardIds;
      if (req.type === 'selectCards' && req.reason === '背水一战' && 'cardIds' in answer) selectedBottom = answer.cardIds;
      if (req.type === 'duelPick' && 'cardIds' in answer) duelPicks.set(req.seat, answer.cardIds[0]);
      return answer;
    } };
  });

  function observe(event: GameEvent, snap: GameSnapshot) {
    checkpoint = 'turn ' + turns + ' ' + event.type;
    stats.events++;
    conservation(snap, seen);
    if (expectedKill) {
      check(event.type === 'killMoment' && event.seat === expectedKill.seat && event.count === expectedKill.count, 'R-01/R-17 missing kill moment');
      expectedKill = null;
    }
    if (event.type === 'coinMoved' && event.reason === 'reward') {
      check(rewardDue !== null, 'R-26 unexpected last-adder reward');
      check(!rewardDue.dead, 'R-26 dead last-adder reward');
      check(event.from === 'public' && event.to === rewardDue.seat && event.amount === 1,
        'R-26 reward recipient');
      check(state.seats[rewardDue.seat].alive, 'R-26 reward recipient must be alive');
      stats.r26LivingRewardSamples++;
      rewardDue = null;
    } else if (rewardDue && event.type !== 'killLineChanged') {
      check(rewardDue.dead, 'R-26 missing living last-adder reward');
      stats.r26DeadRewardSamples++;
      rewardDue = null;
    }
    if (event.type !== 'eliminated') check(snap.killLine === Math.max(5, 20 - 5 * snap.eliminationOrder.length), '§6 kill line after settlement');
    switch (event.type) {
      case 'gameStarted':
        check(event.firstSeat === config.firstSeat && snap.direction === 1 && snap.killLine === 20 &&
          snap.discardPile.length === 1 && snap.discardPile[0].kind === 'num' &&
          snap.seats.every(s => s.hand.length === 10) && snap.persons.every(p => p.coins === 1), '§2/3 opening');
        break;
      case 'turnStarted':
        check(event.seat === (turns ? nextSeat(snap, taker ?? normalSeat) : config.firstSeat), 'R-10 next turn');
        check(event.normalTurns === ++turns && turns <= 120, 'R-08/R-28 turn counter');
        stats.turns++;
        normalSeat = event.seat;
        taker = null;
        break;
      case 'cardPlayed':
        if (snap.chain) replyFace = event.carry ?? event.card;
        else { activePlay = event; actorPerson = snap.seats[event.seat].person; dueled = false; }
        lastStandCount = 0;
        break;
      case 'colorChosen': declaredColor = event.color; break;
      case 'deathEyeUsed':
        check(topFirst.length === event.count && topFirst.every((id, i) =>
          snap.drawPile.at(-1 - i)?.id === id), 'R-20 top-first exchange');
        break;
      case 'lastStandDiscarded': {
        lastStandCount = event.count;
        const bottom = new Set(snap.drawPile.slice(0, event.count).map(c => c.id));
        check(selectedBottom.length === event.count && selectedBottom.every(id => bottom.has(id)), 'R-07/R-14 face-down packet');
        break;
      }
      case 'drew':
        if (duelLoser !== -1) {
          check(event.seat === duelLoser && event.count === duelAmount, 'R-22/R-27 actual duel packet');
          if (event.count >= snap.killLine) expectedKill = { seat: duelLoser, count: event.count };
          duelLoser = -1;
        }
        if (!mercyDrawing && !snap.coinEvent && event.count === 1) afterDrawId = event.privateTo?.cards[0].id;
        break;
      case 'betAttached': attached++; break;
      case 'betPlaced':
        stats.bets++;
        check(event.eventId === snap.eventCounter + 1, 'R-26 future stake');
        break;
      case 'coinMoved':
        if (event.reason === 'mercy') mercyDrawing = true;
        break;
      case 'mercyUsed': stats.mercy++; mercyDrawing = false; break;
      case 'numberActivated':
        stats.activations++;
        check(!config.rules.firstRoundProtection || turns > config.players, 'R-03 first round');
        check(event.digit === activePlay?.carry?.value && activePlay?.card.color === null, 'R-21 digit source');
        if (event.digit === 0) dueled = true;
        break;
      case 'duelStarted': duelPicks.clear(); break;
      case 'duelPicked':
        if (!duelPicks.has(event.seat)) {
          check(!snap.seats[event.seat].hand.some(c => c.kind === 'num'), 'R-22 skipped mandatory digit');
          duelPicks.set(event.seat, null);
        }
        break;
      case 'duelRevealed':
        check(duelPicks.get(event.seat) === (event.actorCard?.id ?? null) &&
          duelPicks.get(event.target) === (event.targetCard?.id ?? null), 'R-22 reveal committed cards');
        break;
      case 'duelResult':
        check(activePlay && event.penalty === Math.floor(snap.killLine / 2) + printed(activePlay.card) +
          (config.rules.betPlus3 ? 3 * attached : 0), 'R-21/R-22/R-26 duel amount');
        duelAmount = Math.min(event.penalty, snap.drawPile.length + snap.discardPile.length - 1);
        duelLoser = duelAmount ? event.loser : -1;
        attached = 0;
        break;
      case 'duelCancelled': attached = 0; break;
      case 'swapDone': stats.swaps++; break;
      case 'shuffleDone': stats.shuffles++; break;
      case 'chainStarted': {
        check(activePlay, '§5 missing active play');
        const start = activePlay;
        check(snap.seats[event.chain.initiator].person === actorPerson, 'R-23 chain initiator after swap');
        const face = start.carry ?? start.card;
        const initialTotal = (dueled ? 0 : printed(start.card) + printed(start.carry)) + lastStandCount;
        total = initialTotal + (config.rules.betPlus3 ? 3 * attached : 0);
        lastAdder = initialTotal > 0 ? event.chain.initiator : null;
        chainReceiver = null;
        attached = 0;
        locked = face.kind === 'ban' || start.card.kind === 'verdict';
        deliverer = event.chain.initiator;
        target = nextSeat(snap, deliverer);
        verdict = start.card.kind === 'verdict' ? start.carry?.color ?? declaredColor : null;
        flipped = 0;
        matched = false;
        protectedSeats.clear();
        check(event.chain.target === target && event.chain.total === total && event.chain.locked === locked, 'R-06/R-07/R-26 chain opening');
        break;
      }
      case 'chainBounced':
      case 'chainPassed': {
        check(replyFace && event.from === target, '§5 responder');
        const kind = replyFace.kind;
        const bounce = ['counter', 'parry4', 'parry8', 'lastStand'].includes(kind);
        check((event.type === 'chainBounced') === bounce, 'R-12/R-13 movement');
        if (bounce) stats.bounces++;
        const to = bounce ? returnSeat(snap, deliverer, target, protectedSeats) : nextSeat(snap, target);
        check(to !== null && event.to === to, 'R-12/R-13 return target');
        if (kind === 'dodge') protectedSeats.add(target);
        if (!bounce) protectedSeats.delete(to);
        if (kind === 'ban' || kind === 'verdict') locked = true;
        if (kind === 'verdict') verdict = declaredColor;
        const added = kind === 'lastStand' ? lastStandCount : printed(replyFace);
        if (added > 0) lastAdder = target;
        total += added;
        check(total === event.total, '§5/R-14 response amount');
        deliverer = target;
        target = to;
        replyFace = undefined;
        break;
      }
      case 'flipped':
        check(verdict && !matched && event.seat === target && snap.pendingCards.at(-1)?.id === event.card.id, 'R-16 flip order');
        flipped++;
        matched = event.card.color === verdict;
        break;
      case 'took':
        chainReceiver = event.seat;
        stats.takes++;
        check(event.seat === target && event.total === event.drawn + event.flipped &&
          event.drawn === Math.min(total, event.drawn + snap.drawPile.length + snap.discardPile.length - 1) &&
          snap.pendingCards.length === event.total, 'R-01/R-16/R-17 actual receipt');
        check(event.flipped === flipped && (!verdict || matched ||
          (event.drawn === 0 && snap.drawPile.length === 0 && snap.discardPile.length === 1)), 'R-16 first match or exhausted');
        if (event.total >= snap.killLine) expectedKill = { seat: event.seat, count: event.total };
        break;
      case 'backlash':
        reflected = true;
        if (snap.chain) chainReceiver = event.to;
        expectedKill = { seat: event.to, count: event.count };
        break;
      case 'killMoment':
        stats.kills++;
        check(event.count >= snap.killLine && event.count <= snap.pendingCards.length, 'R-17 lethal threshold');

        killInitiator = event.initiator;
        break;
      case 'eliminated':
        stats.eliminations++;
        if (event.lastAdder !== null && snap.publicPool > 0) {
          rewardDue = { seat: event.lastAdder, dead: event.seat === event.lastAdder };
        }
        check(!snap.seats[event.seat].alive && snap.eliminationOrder.at(-1) === snap.seats[event.seat].person &&
          snap.eliminationOrder.length === snap.seats.filter(s => !s.alive).length, '§6 elimination order');
        break;
      case 'killLineChanged':
        check(event.current === Math.max(5, 20 - 5 * snap.eliminationOrder.length), '§6 kill line');
        break;
      case 'chainEnded':
        check(event.taker === chainReceiver, 'R-10/R-18 final recipient');
        if (event.taker !== null) taker = event.taker;
        break;
      case 'gameOver': {
        ended = true;
        const alive = snap.seats.filter(s => s.alive);
        const min = Math.min(...alive.map(s => s.hand.length));
        const reason = event.result.reason;
        check(reason === 'emptyHand' ? min === 0 : reason === 'lastAlive' ? alive.length === 1 : turns === 120 && min > 0, '§9 ending condition');
        const winners = alive.filter(s => s.hand.length === min).map(s => String(s.person));
        sameOptions(event.result.winners.map(String), winners, 'R-19/R-28 winners');
        stats.endings[reason]++;
        break;
      }
    }
    if (!snap.coinSaveWindow) reflected = false;
  }

  try {
    const result = await runGame(state, { agents, onEvent(event, snapshot) {
      observe(event, snapshot);
      inspect?.(seed, event, snapshot);
    } });
    check(ended && !expectedKill && duelLoser === -1 && result.normalTurns === turns, '§9 missing gameOver');
  } catch (error) {
    throw new Error('seed=' + seed + ' ' + checkpoint + ': ' + String(error), { cause: error });
  }
  stats.cells[seed % 32]++;
  stats.games++;
}

export async function runAudit(games: number, startSeed = 0, inspect?: AuditObserver) {
  if (!Number.isSafeInteger(startSeed) || startSeed < 0 || !Number.isSafeInteger(games) || games < 1 ||
      startSeed + games > 2 ** 32) throw new RangeError('种子与局数须落在 32 位无符号种子范围内');
  const stats = auditStats();
  for (let index = 0; index < games; index++) await playSeed(startSeed + index, stats, inspect);
  return stats;
}
