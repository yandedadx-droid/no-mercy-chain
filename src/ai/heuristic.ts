import { COLORS, DEFAULT_RULES, DRAW_VALUES } from '../engine/config';
import type { Agent, DecisionRequest, RespondOption } from '../engine/decisions';
import { createRng, nextRandom, shuffle } from '../engine/rng';
import { checkSignal } from '../engine/runtime';
import type { Card, CardKind, Color, RngState } from '../engine/types';
import type { PlayerView } from '../engine/view';
import { lastLegendTakeWins } from './killReveal';
import { chooseTactic } from './tactics';

const KEEP: Record<CardKind, number> = {
  num: 0, ban: 3, plus2: 2, plus4: 3, discardAll: 5, counter: 9, dodge: 11,
  wild6: 5, wild10: 6, verdict: 7, wildDiscard: 12, parry4: 14, parry8: 15,
  lastStand: 23, deathEye: 21,
};
export const DEFAULT_HEURISTIC_PARAMS = {
  shedWeight: 12, threatBonus: 80, mercyHandSize: 16,
  betPressure: 0.5, betKillLine: 10, betPotSize: 2,
  attackWeight: 0, defenseWeight: 0,
};
const DEFENSE: readonly CardKind[] = ['counter', 'parry4', 'parry8', 'dodge', 'deathEye', 'lastStand'];
export type HeuristicParams = typeof DEFAULT_HEURISTIC_PARAMS;
type Params = HeuristicParams;

export type Personality = 'aggressor' | 'guardian' | 'gambler' | 'avenger' | 'sprinter';

function personalityParams(personality: Personality | undefined): Partial<Params> {
  switch (personality) {
    case 'aggressor':
      return { attackWeight: 2, threatBonus: 110, betPressure: 0.3, betKillLine: 14 };
    case 'guardian':
      return { shedWeight: 10, threatBonus: 55, mercyHandSize: 11, betPressure: 0.95, defenseWeight: -8 };
    case 'gambler':
      return { attackWeight: 2.8, threatBonus: 85, betPressure: 0.15, betKillLine: 20, betPotSize: 1 };
    case 'avenger':
      return { attackWeight: 1.3, threatBonus: 145, betPressure: 0.4, betKillLine: 12 };
    case 'sprinter':
      return { shedWeight: 18, threatBonus: 50, betPressure: 0.7, betKillLine: 8 };
    default:
      return {};
  }
}

function best<T>(options: readonly T[], score: (option: T) => number, rng: RngState): T {
  let winner = options[0], high = -Infinity, ties = 0;
  for (const option of options) {
    const value = score(option);
    if (value > high) {
      winner = option;
      high = value;
      ties = 1;
    } else if (value === high && nextRandom(rng) < 1 / ++ties) {
      winner = option;
    }
  }
  if (!options.length) throw new Error('标准电脑没有可选项');
  return winner;
}

function colorCounts(hand: readonly Card[]) {
  const counts = { R: 0, Y: 0, G: 0, B: 0 };
  for (const card of hand) if (card.color) counts[card.color]++;
  return counts;
}

function poorHand(view: PlayerView) {
  return view.hand.length > 0 && view.hand.filter(c => c.kind === 'num').length >= view.hand.length * 0.6;
}

function nextOpponent(view: PlayerView, seat: number) {
  const count = view.seats.length;
  for (let step = 1; step < count; step++) {
    const player = view.seats[(seat + step * view.direction + count) % count];
    if (player.alive) return player;
  }
}

function responseRank(kind: CardKind) {
  if (['counter', 'parry4', 'parry8', 'lastStand'].includes(kind)) return 4;
  if (kind === 'dodge') return 3;
  if (DRAW_VALUES[kind]) return 2;
  return 1;
}

function chooseMove(req: Extract<DecisionRequest, { type: 'play' | 'respond' }>,
  view: PlayerView, params: Params, rng: RngState) {
  const hand = new Map(view.hand.map(c => [c.id, c]));
  const counts = colorCounts(view.hand);
  const maxColor = Math.max(...COLORS.map(c => counts[c]));
  const threat = nextOpponent(view, req.seat)?.handCount === 1;

  const available = view.drawCount + Math.max(0, view.discardCount - 1);
  const incoming = req.type === 'respond'
    ? Math.min(available, req.chain.total + Number(req.chain.verdictColor !== null)) : 0;
  const lethal = req.type === 'respond' && incoming >= view.killLine;
  function score(option: Readonly<RespondOption>) {
    if (option.cardId === null) return lethal ? -Infinity : 8 - incoming * 5;
    const card = hand.get(option.cardId)!;
    const carry = option.carryId === null ? undefined : hand.get(option.carryId)!;
    const face = carry ?? card;
    const placed = carry ? 2 : 1;
    let shed = placed;

    if (card.kind === 'wildDiscard' || card.kind === 'discardAll') {
      shed += face.color ? counts[face.color] - 1 : maxColor;
    }
    if (shed === hand.size) return Infinity;
    if (card.kind === 'lastStand') {
      shed += Math.min(DEFAULT_RULES.lastStandCap, Math.floor((hand.size - placed) / 2));
    }
    const rank = responseRank(face.kind);
    let value = shed * params.shedWeight - KEEP[card.kind] - (carry ? KEEP[carry.kind] : 0);
    if (req.type === 'respond') {
      if (lethal) return rank * 1000 + Math.tanh(value / 100);
      return value + (DRAW_VALUES[face.kind] ?? 0);
    }
    const attack = (DRAW_VALUES[card.kind] ?? 0) + (carry ? DRAW_VALUES[carry.kind] ?? 0 : 0)
      + (card.kind === 'lastStand' ? shed - placed : 0);
    const targetsNext = face.kind !== 'counter' || view.seats.filter(s => s.alive).length === 2;
    if (threat && targetsNext && (attack || card.kind === 'verdict' || face.kind === 'ban')) {
      value += params.threatBonus;
    }
    if (face.kind === 'dodge') value += 8;
    return value + attack / 2 + attack * params.attackWeight
      + (face.kind === 'counter' || face.kind === 'dodge' ? params.defenseWeight : 0)
      + (face.color ? Math.min(counts[face.color] - 1, 5) : 0);
  }
  return best<Readonly<RespondOption>>(req.options, score, rng).key;
}

export function createHeuristicAgent({ seed, params, personality }: {
  seed: number;
  params?: Partial<Params>;
  personality?: Personality;
}): Agent {
  const rng = createRng(seed);
  const weights = { ...DEFAULT_HEURISTIC_PARAMS, ...personalityParams(personality), ...params };
  return {
    pollCoin(view) {
      if (view.coinActions.includes('mercy') && view.hand.length >= weights.mercyHandSize &&
          !view.hand.some(card => DEFENSE.includes(card.kind))) return 'mercy';
      return null;
    },
    async decide(req, view, signal) {
      checkSignal(signal);

      if (personality) {
        const tactic = chooseTactic(req, view);
        if (tactic?.coin && req.coinActions.includes(tactic.coin)) return { coin: tactic.coin };
        if (tactic?.optionKey && 'options' in req && req.options.some(option => option.key === tactic.optionKey)) {
          return { optionKey: tactic.optionKey };
        }
        if (tactic?.cardIds && (req.type === 'selectCards' || req.type === 'orderCards' || req.type === 'duelPick')) {
          return { cardIds: [...tactic.cardIds] };
        }
      }
      switch (req.type) {
        case 'play': {
          const optionKey = chooseMove(req, view, weights, rng);
          if (req.coinActions.includes('malice')) {
            const option = req.options.find(o => o.key === optionKey)!;
            const played = view.hand.filter(c => c.id === option.cardId || c.id === option.carryId);
            const amount = played.reduce((total, c) => total + (DRAW_VALUES[c.kind] ?? 0), 0);
            const attacks = amount > 0 || played.some(c => c.kind === 'ban' || c.kind === 'verdict');
            if (attacks && played.length < view.hand.length && (amount >= weights.betPressure * view.killLine ||
                view.killLine <= weights.betKillLine || view.evilPot >= weights.betPotSize)) return { coin: 'malice' };
          }
          return { optionKey };
        }
        case 'respond': {
          const available = view.drawCount + Math.max(0, view.discardCount - 1);
          const minimum = Math.min(available, req.chain.total + Number(req.chain.verdictColor !== null));
          const onlyTake = req.options.every(o => o.key === 'take');

          if (onlyTake && lastLegendTakeWins(req, view)) return { optionKey: 'take' };
          if (req.coinActions.includes('mercy') && minimum >= view.killLine && onlyTake) return { coin: 'mercy' };
          return { optionKey: chooseMove(req, view, weights, rng) };
        }
        case 'color': {
          const counts = colorCounts(view.hand);
          return { optionKey: best(req.options, o => counts[o.key as Color], rng).key };
        }
        case 'orderCards':
        case 'selectCards': {
          const ordering = req.type === 'orderCards';
          const cards = [...(ordering ? req.cards : req.candidates)];

          shuffle(cards, rng);
          cards.sort((a, b) => ordering ? KEEP[b.kind] - KEEP[a.kind] : KEEP[a.kind] - KEEP[b.kind]);
          return { cardIds: cards.slice(0, ordering ? cards.length : req.max).map(c => c.id) };
        }
        case 'save':
          return { optionKey: best(req.options, o => ['mercy', 'deathEye', 'lastStand'].indexOf(o.key), rng).key };
        case 'target': {
          const sign = req.digit === 0 ? 1 : -1;
          return { optionKey: best(req.options, o => sign * view.seats[o.seat].handCount, rng).key };
        }
        case 'duelPick':
          return { cardIds: req.candidates.length ? [best(req.candidates, c => c.value ?? 0, rng).id] : [] };
        case 'confirm': {
          const opponents = view.seats.filter((s,i) => i !== req.seat && s.alive);
          const strong = view.hand.some(c => (c.value ?? 0) >= 7 || c.kind === 'counter');
          const swap = opponents.some(s => s.handCount === 1 || (view.hand.length >= 8 && s.handCount < view.hand.length));
          const duel = strong || opponents.some(s => s.handCount >= 10);
          const activate = req.digit === 0 ? duel : req.digit === 7 ? swap : poorHand(view);
          return { optionKey: activate ? 'yes' : 'no' };
        }
        case 'react': {
          const cards = req.options.flatMap(o => {
            const card = view.hand.find(c => 'card:' + c.id === o.key);
            return card ? [{key: o.key, card}] : [];
          });
          let use = false;
          if (req.context === 'duelMode') use = ((req.ownValue ?? 0) >= 6) !== req.high;
          if (req.context === 'duelChallenge') use = !view.hand.some(c => (c.value ?? 0) >= 7 || c.kind === 'counter');
          if (req.context === 'swap' && req.opponent !== undefined) {
            use = req.seat === view.current || view.hand.length <= view.seats[req.opponent].handCount;
          }
          if (req.context === 'shuffle') use = poorHand(view) === req.veto;
          const eligible = cards.filter(o => !req.veto || o.card.kind !== 'dodge');
          return {optionKey: use && eligible.length ? best(eligible, o => -KEEP[o.card.kind], rng).key : 'pass'};
        }
      }
    },
  };
}
