import { COLORS, DEFAULT_RULES } from '../engine/config';
import type { Card } from '../engine/types';

export function estimatedTurns(hand: readonly Card[]): number {
  if (hand.length <= 1) return hand.length;
  const counts = {R: 0, Y: 0, G: 0, B: 0};
  const discard = {R: false, Y: false, G: false, B: false};
  let blacks = 0, wildDiscards = 0, lastStands = 0, dodges = 0;
  for (const card of hand) {
    if (card.color) {
      counts[card.color]++;
      if (card.kind === 'discardAll') discard[card.color] = true;
    } else blacks++;
    wildDiscards += Number(card.kind === 'wildDiscard');
    lastStands += Number(card.kind === 'lastStand');
    dodges += Number(card.kind === 'dodge');
  }
  let colored = hand.length - blacks;
  const groups: number[] = [];
  for (const color of COLORS) {
    if (discard[color]) colored -= (counts[color] - 1) * 0.74;
    else groups.push(counts[color]);
  }
  groups.sort((a, b) => b - a);
  for (let i = 0; i < Math.min(groups.length, wildDiscards); i++) {
    colored -= Math.max(0, groups[i] - 1) * 0.9;
  }

  let turns = Math.max(colored, blacks) + Math.min(colored, blacks) * 0.12;
  for (let i = 0; i < lastStands; i++) {
    turns -= Math.min(DEFAULT_RULES.lastStandCap, Math.max(0, (turns - 1) / 2)) * 0.78;
  }
  return Math.max(1, turns - dodges * 0.56);
}
