import type { CardKind, Color, RulesConfig } from './types';

export const COLORS: readonly Color[] = Object.freeze(['R', 'Y', 'G', 'B']);
export const COLOR_NAMES: Readonly<Record<Color, string>> = Object.freeze({
  R: '红色', Y: '黄色', G: '绿色', B: '蓝色',
});

export const DRAW_VALUES: Readonly<Partial<Record<CardKind, number>>> = Object.freeze({
  plus2: 2, plus4: 4, wild6: 6, wild10: 10, parry4: 4, parry8: 8,
});

export const DEFAULT_RULES: Readonly<RulesConfig> = Object.freeze({
  handSize: 10,
  killLineStart: 20,
  killLineStep: 5,
  killLineMin: 5,
  lastStandCap: 10,
  deathEyeCount: 5,
  mercyRedraw: 10,
  turnCap: 120,
  firstRoundProtection: true,
  betPlus3: false,
});

export const SIMPLE_CARD_COUNTS: Readonly<Record<CardKind, number>> =
  Object.freeze({
    num: 1,
    counter: 2,
    ban: 2,
    dodge: 2,
    plus2: 1,
    plus4: 1,
    discardAll: 2,
    wild6: 2,
    wild10: 2,
    parry4: 4,
    parry8: 2,
    verdict: 4,
    wildDiscard: 4,
    lastStand: 2,
    deathEye: 2,
  });

export const COMPLEX_CARD_COUNTS: Readonly<Record<CardKind, number>> =
  Object.freeze({
    num: 2,
    counter: 3,
    ban: 3,
    dodge: 2,
    plus2: 3,
    plus4: 2,
    discardAll: 3,
    wild6: 4,
    wild10: 4,
    parry4: 8,
    parry8: 4,
    verdict: 8,
    wildDiscard: 8,
    lastStand: 2,
    deathEye: 2,
  });

export type DeckVersion = 'simple' | 'complex';
