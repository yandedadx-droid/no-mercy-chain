import { COLORS, DEFAULT_RULES, DRAW_VALUES } from '../engine/config';
import type { DecisionOption, DecisionRequest } from '../engine/decisions';
import type { Card, CardKind, Color } from '../engine/types';
import type { PlayerView } from '../engine/view';

const lockDefenses = new Set<CardKind>(['dodge', 'counter', 'parry4', 'parry8', 'lastStand']);
const isDefense = (card: Card) => Number(lockDefenses.has(card.kind));
function summarize(view: PlayerView) {
  const byId = new Map<number, Card>();
  const colors: Record<Color, number> = {R: 0, Y: 0, G: 0, B: 0};
  let defenses = 0, wilds = 0;
  for (const card of view.hand) {
    byId.set(card.id, card);
    if (card.color) colors[card.color]++;
    else wilds++;
    defenses += isDefense(card);
  }
  return {byId, colors, defenses, wilds, largestColor: Math.max(...COLORS.map(c => colors[c]))};
}
const hands = new WeakMap<PlayerView, ReturnType<typeof summarize>>();

export function moveFeatures(request: DecisionRequest, option: DecisionOption, view: PlayerView): number[] {
  let hand = hands.get(view);
  if (!hand) { hand = summarize(view); hands.set(view, hand); }
  if (!('cardId' in option) || typeof option.cardId !== 'number') return Array<number>(9).fill(0);
  const card = hand.byId.get(option.cardId);
  if (!card) return Array<number>(9).fill(0);
  const carry = 'carryId' in option && typeof option.carryId === 'number' ? hand.byId.get(option.carryId) : undefined;
  const face = carry ?? card, placed = 1 + Number(!!carry);
  const afterPlacement = view.hand.length - placed;
  const sameColor = face.color ? Math.max(0, hand.colors[face.color] - 1) : hand.largestColor;
  let shed = placed;
  if (card.kind === 'wildDiscard' || card.kind === 'discardAll') shed += sameColor;
  const darkDiscards = card.kind === 'lastStand' ? Math.min(DEFAULT_RULES.lastStandCap, Math.floor(afterPlacement / 2)) : 0;
  shed += darkDiscards;
  const remaining = Math.max(0, view.hand.length - shed);
  const attack = (DRAW_VALUES[card.kind] ?? 0) + (carry ? DRAW_VALUES[carry.kind] ?? 0 : 0) + darkDiscards;
  return [
    Number(afterPlacement === 0), Number(remaining === 0), Math.min(1, shed / 10), 1 / (1 + remaining),
    Math.min(1, (hand.defenses - isDefense(card) - (carry ? isDefense(carry) : 0)) / 3),
    Math.min(1, (hand.wilds - Number(!card.color)) / 3), Math.min(1, sameColor / 6),
    Math.min(1, (attack + (request.type === 'respond' ? request.chain.total : 0)) / view.killLine),
    Number(face.kind === 'dodge' && (sameColor > 0 || hand.wilds > Number(!card.color))),
  ];
}
