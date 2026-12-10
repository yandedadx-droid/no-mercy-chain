import { expect, it } from 'vitest';
import {
  assertInvariants, toPlayerView, type Card, type ChainPublic, type Seat,
} from '../../src/engine';
import { buildSampleWorld, sampleInformationSet } from '../../src/ai/sampling';
import type { PublicCards } from '../../src/ai/publicCards';
import { table } from '../helpers/table';

function ids(cards: readonly Card[]): number[] {
  return cards.map(card => card.id);
}

function chainFor(steps: ChainPublic['steps'], target = 1): ChainPublic {
  return {
    total: 8,
    target,
    deliverer: 0,
    initiator: 0,
    lastAdder: 0,
    locked: false,
    verdictColor: null,
    protected: [],
    steps,
  };
}

function allWorldCards(world: ReturnType<typeof buildSampleWorld>): Card[] {
  return [
    ...world.drawPile,
    ...world.discardPile,
    ...world.pendingCards,
    ...world.seats.flatMap(seat => seat.hand),
  ];
}

it('R-29 正常快照只生成一个无放回世界并保留公开计数', () => {
  const state = table([
    ['w-d6', 'r3', 'g-counter'],
    ['y1', 'b2'],
    ['g5', 'r7'],
    ['b8', 'y9'],
  ], 'b4');
  const view = toPlayerView(state, 0);
  const sample = sampleInformationSet(view, 17);
  const world = buildSampleWorld(view, sample, 17);

  assertInvariants(world);
  expect(world.drawPile).toHaveLength(view.drawCount);
  expect(world.discardPile).toHaveLength(view.discardCount);
  expect(world.pendingCards).toHaveLength(0);
  expect(world.seats.map(seat => seat.hand.length)).toEqual(view.seats.map(seat => seat.handCount));
  expect(new Set(ids(allWorldCards(world))).size).toBe(world.deckSize);
  expect(world.current).toBe(view.current);
  expect(world.direction).toBe(view.direction);
  expect(world.eliminationOrder).toEqual(view.eliminationOrder);
});

it('R-29 途中连锁快照保留翻入对手、弃牌顶和 pendingCards', () => {
  const state = table([
    ['w-verdict', 'r-d4', 'g-counter', 'r1'],
    ['y2', 'b3'],
    ['g4', 'r5'],
  ], 'b6');
  const chainCards = state.seats[0].hand.splice(0, 2);
  state.discardPile.push(...chainCards);
  state.currentColor = 'R';
  state.currentSymbol = 'plus4';
  state.chain = chainFor(chainCards.map(card => ({seat: 0, card, carry: null})));
  state.pendingCards.push(...state.drawPile.splice(0, 2));

  const revealed = state.seats[1].hand[0];
  const publicCards: PublicCards = {
    discard: [...chainCards],
    hands: new Map<Seat, readonly Card[]>([[1, [revealed]]]),
  };
  const view = toPlayerView(state, 0);
  const sample = sampleInformationSet(view, 29, publicCards);
  const world = buildSampleWorld(view, sample, 29, publicCards);

  assertInvariants(world);
  expect(world.drawPile).toHaveLength(view.drawCount);
  expect(world.discardPile).toHaveLength(view.discardCount);
  expect(world.pendingCards).toHaveLength(2);
  expect(ids(world.discardPile)).toEqual(expect.arrayContaining(ids(chainCards)));
  expect(ids(world.seats[1].hand)).toContain(revealed.id);
  expect(world.persons.map(person => person.coins)).toEqual(view.seats.map(seat => seat.coins));
  expect(world.seats.map(seat => seat.alive)).toEqual(view.seats.map(seat => seat.alive));
});

it('R-27 洗牌后的旧 chain.steps 不会重新锁进弃牌堆', () => {
  const state = table([
    ['w-d10', 'r3'],
    ['y1', 'b2'],
    ['g4', 'r5'],
  ], 'b6');
  const stale = state.seats[0].hand.shift();
  if (!stale) throw new Error('fixture missing stale card');
  state.drawPile.push(stale);
  state.chain = chainFor([{seat: 0, card: stale, carry: null}]);
  state.discardPile = [state.discardPile[0]];
  const view = toPlayerView(state, 0);

  const publicCards: PublicCards = {discard: [], hands: new Map()};
  const sample = sampleInformationSet(view, 31, publicCards);
  const world = buildSampleWorld(view, sample, 31, publicCards);

  assertInvariants(world);
  expect(world.discardPile).toHaveLength(view.discardCount);
  expect(ids(sample.discardCards ?? [])).not.toContain(stale.id);
  expect(ids(allWorldCards(world))).toContain(stale.id);
  expect(ids(world.discardPile)).not.toContain(stale.id);

  const hiddenHandSamples = Array.from({length: 64}, (_, seed) =>
    sampleInformationSet(view, seed + 32, publicCards));
  expect(hiddenHandSamples.some(candidate => candidate.opponents.some(opponent =>
    ids(opponent.cards).includes(stale.id)))).toBe(true);
});

it('R-29 隐藏手牌交换定理：相同公开视图得到相同样本和世界', () => {
  const first = table([
    ['r3', 'g-counter', 'w-d6'],
    ['y1', 'b2', 'y4'],
    ['g5', 'r7', 'b8'],
    ['y9', 'g0', 'r10'],
  ], 'b4');
  const second = table([
    ['r3', 'g-counter', 'w-d6'],
    ['y1', 'b2', 'y4'],
    ['g5', 'r7', 'b8'],
    ['y9', 'g0', 'r10'],
  ], 'b4');
  [second.seats[1].hand, second.seats[2].hand] = [second.seats[2].hand, second.seats[1].hand];
  const viewA = toPlayerView(first, 0);
  const viewB = toPlayerView(second, 0);
  expect(viewB).toEqual(viewA);

  const sampleA = sampleInformationSet(viewA, 41);
  const sampleB = sampleInformationSet(viewB, 41);
  expect(sampleB).toEqual(sampleA);
  const worldA = buildSampleWorld(viewA, sampleA, 41);
  const worldB = buildSampleWorld(viewB, sampleB, 41);
  assertInvariants(worldA);
  assertInvariants(worldB);
  expect(worldB.drawPile).toEqual(worldA.drawPile);
  expect(worldB.discardPile).toEqual(worldA.discardPile);
  expect(worldB.pendingCards).toEqual(worldA.pendingCards);
  expect(worldB.seats.map(seat => seat.hand)).toEqual(worldA.seats.map(seat => seat.hand));
});

it('R-29 PublicCards 中的公开弃牌和对手牌不会被当成未知牌重采样', () => {
  const state = table([
    ['r3', 'g-counter'],
    ['y1', 'b2'],
    ['g5', 'r7'],
  ], 'b4');
  const knownDiscard = state.discardPile[0];
  const knownHand = state.seats[1].hand[0];
  const publicCards: PublicCards = {
    discard: [knownDiscard],
    hands: new Map<Seat, readonly Card[]>([[1, [knownHand]]]),
  };
  const view = toPlayerView(state, 0);
  const sample = sampleInformationSet(view, 53, publicCards);

  expect(ids(sample.discardCards ?? [])).toContain(knownDiscard.id);
  expect(ids(sample.opponents.find(opponent => opponent.seat === 1)?.cards ?? [])).toContain(knownHand.id);
  expect(ids(allWorldCards(buildSampleWorld(view, sample, 53, publicCards)))).toHaveLength(106);
});
