import { buildDeck } from '../engine/cards';
import { createRng, nextRandom, shuffle } from '../engine/rng';
import { createGame } from '../engine/state';
import type { Card, CardKind, GameState, RngState, Seat } from '../engine/types';
import type { PlayerView } from '../engine/view';
import type { PublicCards } from './publicCards';

export interface OpponentSample {
  readonly seat: Seat;
  readonly handCount: number;
  readonly cards: readonly Card[];
}

export interface InformationSetSample {
  readonly opponents: readonly OpponentSample[];
  readonly unknownDiscardCount: number;

  readonly remainingCards?: readonly Card[];
  readonly discardCards?: readonly Card[];
  readonly drawCards?: readonly Card[];
  readonly pendingCards?: readonly Card[];
}

export interface SamplingOptions {
  readonly seed: number;
  readonly samples?: number;
  readonly publicCards?: PublicCards;
}

export interface SampledWorld {
  readonly state: GameState;
  readonly sample: InformationSetSample;
}

const SAMPLE_STRIDE = 0x9e37_79b9;
const DECK = buildDeck('simple');
const DECK_BY_ID = new Map(DECK.map(card => [card.id, card]));

function validCard(card: Card | undefined): card is Card {
  return card !== undefined && DECK_BY_ID.has(card.id);
}

function canonical(card: Card): Card {
  return DECK_BY_ID.get(card.id) ?? card;
}

function uniqueCards(cards: Iterable<Card>): Card[] {
  const result: Card[] = [];
  const ids = new Set<number>();
  for (const candidate of cards) {
    if (!validCard(candidate) || ids.has(candidate.id)) continue;
    ids.add(candidate.id);
    result.push(canonical(candidate));
  }
  return result;
}

function chainCards(view: PlayerView): Card[] {
  return uniqueCards((view.chain?.steps ?? []).flatMap(step =>
    [step.card, step.carry].filter((card): card is Card => card !== null)));
}

function publicDiscardCards(view: PlayerView, publicCards?: PublicCards): Card[] {

  const historyIds = publicCards ? new Set(publicCards.discard.map(card => card.id)) : null;
  const currentChain = chainCards(view).filter(card => historyIds === null || historyIds.has(card.id));
  return uniqueCards([
    ...(publicCards?.discard ?? []),
    ...currentChain,
    view.topCard,
  ]);
}

function publicKnownCards(view: PlayerView, publicCards?: PublicCards,
  knownHands?: ReadonlyMap<Seat, readonly Card[]>): Card[] {

  const revealed = knownHands
    ? [...knownHands.values()].flatMap(cards => cards)
    : [...(publicCards?.hands.values() ?? [])].flatMap(cards => cards);
  return uniqueCards([...view.hand, ...revealed, ...publicDiscardCards(view, publicCards)]);
}

function revealedHands(view: PlayerView, publicCards?: PublicCards): Map<Seat, Card[]> {
  const result = new Map<Seat, Card[]>();
  const used = new Set(view.hand.filter(validCard).map(card => card.id));
  for (let seat = 0; seat < view.seats.length; seat += 1) {
    if (seat === view.seat) continue;
    const limit = view.seats[seat].handCount;
    const cards = uniqueCards(publicCards?.hands.get(seat) ?? [])
      .filter(card => !used.has(card.id)).slice(0, limit);
    result.set(seat, cards);
    for (const card of cards) used.add(card.id);
  }
  return result;
}

function takeRandom(distribution: Card[], randomIds: Set<number>, count: number): Card[] {
  const result: Card[] = [];
  for (let index = 0; index < distribution.length && result.length < count;) {
    const card = distribution[index];
    if (!randomIds.has(card.id)) {
      index += 1;
      continue;
    }
    result.push(card);
    randomIds.delete(card.id);
    distribution.splice(index, 1);
  }
  return result;
}

function fixedDiscard(view: PlayerView, publicCards: PublicCards | undefined, handIds: Set<number>): Card[] {
  const target = Math.max(1, view.discardCount);
  const top = validCard(view.topCard) ? canonical(view.topCard) : undefined;
  const candidates = publicDiscardCards(view, publicCards)
    .filter(card => !handIds.has(card.id) && card.id !== top?.id);
  const selected: Card[] = [];
  const selectedIds = new Set<number>();

  for (let index = candidates.length - 1; index >= 0 && selected.length < target - 1; index -= 1) {
    const card = candidates[index];
    if (selectedIds.has(card.id)) continue;
    selectedIds.add(card.id);
    selected.push(card);
  }
  if (top && !handIds.has(top.id)) selected.push(top);
  return selected.slice(-target);
}

interface Placement {
  readonly opponents: OpponentSample[];
  readonly discardCards: Card[];
  readonly drawCards: Card[];
  readonly pendingCards: Card[];
  readonly remainingCards: Card[];
  readonly unknownDiscardCount: number;
}

function allocate(view: PlayerView, seed: number, publicCards?: PublicCards,
  suppliedOpponents?: readonly OpponentSample[]): Placement {
  const hands = revealedHands(view, publicCards);
  for (const opponent of suppliedOpponents ?? []) {
    hands.set(opponent.seat, uniqueCards(opponent.cards).slice(0, view.seats[opponent.seat].handCount));
  }

  const handIds = new Set<number>(view.hand.filter(validCard).map(card => card.id));
  for (const cards of hands.values()) for (const card of cards) handIds.add(card.id);
  const known = publicKnownCards(view, publicCards, hands);
  const knownIds = new Set(known.map(card => card.id));
  for (const cards of hands.values()) for (const card of cards) knownIds.add(card.id);
  const discard = fixedDiscard(view, publicCards, handIds);
  const discardIds = new Set(discard.map(card => card.id));
  const reserved = known.filter(card => !handIds.has(card.id) && !discardIds.has(card.id));
  const randomPool = DECK.filter(card => !knownIds.has(card.id));
  const distribution = shuffle([...randomPool, ...reserved], createRng(seed));
  const remainingCards = [...distribution];
  const randomIds = new Set(randomPool.map(card => card.id));

  const unknownDiscardCount = Math.max(0, view.discardCount - discard.length);
  const unknown = takeRandom(distribution, randomIds, unknownDiscardCount);
  const opponents: OpponentSample[] = [];
  for (let seat = 0; seat < view.seats.length; seat += 1) {
    const player = view.seats[seat];
    if (seat === view.seat || !player.alive || player.handCount <= 0) continue;
    const revealed = hands.get(seat) ?? [];
    const hidden = takeRandom(distribution, randomIds, Math.max(0, player.handCount - revealed.length));
    opponents.push({seat, handCount: player.handCount, cards: [...revealed, ...hidden]});
  }

  const drawCards = distribution.splice(0, Math.min(view.drawCount, distribution.length));

  const pendingCards = distribution.splice(0);
  const discardCards = [...unknown, ...discard];
  const topIndex = discardCards.findIndex(card => card.id === view.topCard.id);
  if (topIndex >= 0) {
    const [top] = discardCards.splice(topIndex, 1);
    discardCards.push(top);
  }
  return {opponents, discardCards, drawCards, pendingCards, remainingCards, unknownDiscardCount};
}

export function sampleInformationSet(view: PlayerView, seed: number, publicCards?: PublicCards): InformationSetSample {
  return allocate(view, seed, publicCards);
}

function materialize(view: PlayerView, sample: InformationSetSample, seed: number,
  publicCards?: PublicCards): Placement {
  if (sample.discardCards && sample.drawCards && sample.pendingCards) {
    return {
      opponents: sample.opponents.map(opponent => ({...opponent, cards: [...opponent.cards]})),
      discardCards: [...sample.discardCards], drawCards: [...sample.drawCards],
      pendingCards: [...sample.pendingCards], remainingCards: [...(sample.remainingCards ?? [])],
      unknownDiscardCount: sample.unknownDiscardCount,
    };
  }
  return allocate(view, seed, publicCards, sample.opponents);
}

export function buildSampleWorld(view: PlayerView, sample: InformationSetSample, seed: number,
  publicCards?: PublicCards): GameState {
  const placement = materialize(view, sample, seed, publicCards);
  const state = createGame({seed, players: view.seats.length, humanSeat: null, firstSeat: view.current});
  state.deckSize = DECK.length;
  state.drawPile = [...placement.drawCards];
  state.discardPile = [...placement.discardCards];
  state.pendingCards = [...placement.pendingCards];
  const bySeat = new Map(placement.opponents.map(opponent => [opponent.seat, opponent.cards]));
  for (let seat = 0; seat < view.seats.length; seat += 1) {
    state.seats[seat] = {
      person: view.seats[seat].person,
      alive: view.seats[seat].alive,
      hand: seat === view.seat ? [...view.hand] : [...(bySeat.get(seat) ?? [])],
    };
  }
  state.persons = Array.from({length: view.seats.length}, (_, person) => {
    const player = view.seats.find(item => item.person === person) ?? view.seats[person];
    return {name: player.name, isHuman: player.isHuman, coins: player.coins, bet: player.bet};
  });
  state.current = view.current;
  state.direction = view.direction;
  state.rules.turnCap = view.turnCap;
  state.currentColor = view.currentColor;
  state.currentSymbol = view.currentSymbol;
  state.killLine = view.killLine;
  state.publicPool = view.publicPool;
  state.evilPot = view.evilPot;
  state.normalTurns = view.normalTurns;
  state.eventCounter = view.eventCounter;
  state.eliminationOrder = [...view.eliminationOrder];
  state.chain = view.chain ? {
    total: view.chain.total, target: view.chain.target, deliverer: view.chain.deliverer,
    initiator: view.chain.initiator, lastAdder: view.chain.lastAdder, locked: view.chain.locked,
    verdictColor: view.chain.verdictColor, protected: [...view.chain.protected],
    steps: view.chain.steps.map(step => ({...step})),
  } : null;
  state.result = view.result ? {
    reason: view.result.reason, winners: [...view.result.winners], normalTurns: view.result.normalTurns,
  } : null;
  state.betOrder = state.persons.map((person, index) => person.bet === null ? undefined : {person: index, bet: person.bet})
    .filter((entry): entry is {person: number; bet: number} => entry !== undefined)
    .sort((left, right) => left.bet - right.bet).map(entry => entry.person);
  state.coinSaveWindow = Boolean(view.seat !== null && view.seats[view.seat].alive && !view.result &&
    view.seats[view.seat].coins > 0 && !view.coinActions.includes('mercy'));
  if (state.chain && !state.result) state.coinEvent = {kind: 'chain', eliminationStart: state.eliminationOrder.length};
  else delete state.coinEvent;
  return state;
}

export function kindFraction(cards: readonly Card[], kind: CardKind): number {
  if (!cards.length) return 0;
  return cards.filter(card => card.kind === kind).length / cards.length;
}

export function handProfile(cards: readonly Card[]) {
  let attack = 0;
  let defense = 0;
  let flexible = 0;
  for (const card of cards) {
    if (['plus2', 'plus4', 'wild6', 'wild10', 'ban', 'verdict', 'lastStand'].includes(card.kind)) attack += 1;
    if (['counter', 'dodge', 'parry4', 'parry8', 'deathEye', 'lastStand'].includes(card.kind)) defense += 1;
    if (card.color === null) flexible += 1;
  }
  return {attack, defense, flexible};
}

export function sampleInformationSets(view: PlayerView, options: SamplingOptions): InformationSetSample[] {
  const count = Math.max(1, Math.min(256, Math.floor(options.samples ?? 16)));
  const samples: InformationSetSample[] = [];
  for (let index = 0; index < count; index += 1) {
    samples.push(sampleInformationSet(view,
      (options.seed + Math.imul(index, SAMPLE_STRIDE)) >>> 0, options.publicCards));
  }
  return samples;
}

export function randomIndex(rng: RngState, length: number): number {
  return length <= 1 ? 0 : Math.floor(nextRandom(rng) * length);
}
