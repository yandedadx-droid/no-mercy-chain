import type { Card, CardKind, Color } from './types';
import {
  COLORS,
  COMPLEX_CARD_COUNTS,
  SIMPLE_CARD_COUNTS,
  type DeckVersion,
} from './config';

const COLOR_NAME: Readonly<Record<Color, string>> = Object.freeze({
  R: '红',
  Y: '黄',
  G: '绿',
  B: '蓝',
});

const CARD_NAMES: Readonly<Record<CardKind, string>> = Object.freeze({
  num: '数字',
  counter: '反',
  ban: '禁',
  dodge: '闪',
  plus2: '+2',
  plus4: '+4',
  discardAll: '彩色弃牌',
  wild6: '黑 +6',
  wild10: '黑 +10',
  parry4: '弹反 +4',
  parry8: '弹反 +8',
  verdict: '猜牌',
  wildDiscard: '黑弃',
  lastStand: '背水一战',
  deathEye: '死亡之眼',
});

const CARD_DESCRIPTIONS: Readonly<Record<CardKind, string>> = Object.freeze({
  num: '按颜色或数字匹配',
  counter: '改变方向',
  ban: '下家失去回合',
  dodge: '结算后再出一张',
  plus2: '下家接下 2 张',
  plus4: '下家接下 4 张',
  discardAll: '主动弃掉手里全部同色牌',
  wild6: '指定颜色，下家接下 6 张',
  wild10: '指定颜色，下家接下 10 张',
  parry4: '主动给下家加 4 张，连锁中加 4 张并退回',
  parry8: '主动给下家加 8 张，连锁中加 8 张并退回',
  verdict: '指定颜色并锁住连锁',
  wildDiscard: '指定颜色并弃掉该色牌',
  lastStand: '选择暗弃最多剩余手牌的一半，给下家等量惩罚',
  deathEye: '查看牌堆顶 5 张，拿入手牌后选 5 张放回',
});

type CardImageSpec =
  | { readonly kind: 'number' }
  | { readonly kind: 'colored'; readonly suffix: string }
  | { readonly kind: 'black'; readonly key: string };

const CARD_IMAGE_SPECS: Readonly<Record<CardKind, CardImageSpec>> = Object.freeze({
  num: { kind: 'number' },
  counter: { kind: 'colored', suffix: 'counter' },
  ban: { kind: 'colored', suffix: 'ban' },
  dodge: { kind: 'colored', suffix: 'dodge' },
  plus2: { kind: 'colored', suffix: 'd2' },
  plus4: { kind: 'colored', suffix: 'd4' },
  discardAll: { kind: 'colored', suffix: 'discard' },
  wild6: { kind: 'black', key: 'w-d6' },
  wild10: { kind: 'black', key: 'w-d10' },
  parry4: { kind: 'black', key: 'w-parry4' },
  parry8: { kind: 'black', key: 'w-parry8' },
  verdict: { kind: 'black', key: 'w-verdict' },
  wildDiscard: { kind: 'black', key: 'w-discard' },
  lastStand: { kind: 'black', key: 'w-laststand' },
  deathEye: { kind: 'black', key: 'w-deatheye' },
});

const BLACK_KINDS: readonly CardKind[] = Object.freeze(
  (Object.keys(CARD_IMAGE_SPECS) as CardKind[]).filter((kind) => CARD_IMAGE_SPECS[kind].kind === 'black'),
);

const COLORED_KINDS: readonly CardKind[] = [
  'counter', 'ban', 'dodge', 'plus2', 'plus4', 'discardAll',
];

function isBlackKind(kind: CardKind): boolean {
  return CARD_IMAGE_SPECS[kind].kind === 'black';
}

function makeCard(id: number, kind: CardKind, color: Color | null, value: number | null): Card {
  return Object.freeze({ id, kind, color, value });
}

export function buildDeck(version: DeckVersion = 'simple'): Card[] {
  const counts = version === 'complex' ? COMPLEX_CARD_COUNTS : SIMPLE_CARD_COUNTS;
  const cards: Card[] = [];

  for (const color of COLORS) {
    const numberCopies = counts.num;
    for (let copy = 0; copy < numberCopies; copy += 1) {
      for (let value = 0; value <= 10; value += 1) {
        cards.push(makeCard(cards.length, 'num', color, value));
      }
    }
    for (const kind of COLORED_KINDS) {
      const copies = counts[kind];
      for (let copy = 0; copy < copies; copy += 1) {
        cards.push(makeCard(cards.length, kind, color, null));
      }
    }
  }

  for (const kind of BLACK_KINDS) {
    const copies = counts[kind];
    for (let copy = 0; copy < copies; copy += 1) {
      cards.push(makeCard(cards.length, kind, null, null));
    }
  }
  return cards;
}

export function matchesCard(card: Card, color: Color, symbol: CardKind | number): boolean {
  if (isBlackKind(card.kind)) {
    return true;
  }
  if (card.color === color) {
    return true;
  }
  if (card.kind === 'num' && typeof symbol === 'number') {
    return card.value === symbol;
  }
  return card.kind !== 'num' && typeof symbol === 'string' && card.kind === symbol;
}

export function cardImageKey(card: Card): string {
  const spec = CARD_IMAGE_SPECS[card.kind];
  if (spec.kind === 'number') {
    if (card.color === null || card.value === null) {
      throw new Error(`数字牌 ${card.id} 缺少颜色或数值`);
    }
    return `${card.color.toLowerCase()}${card.value}`;
  }
  if (spec.kind === 'colored' && card.color !== null) {
    return `${card.color.toLowerCase()}-${spec.suffix}`;
  }
  if (spec.kind === 'black' && card.color === null) return spec.key;
  throw new Error(`牌 ${card.id} 的颜色与类型不匹配`);
}

export function cardName(card: Card): string {
  if (card.kind === 'num' && card.value !== null) {
    return `${card.color === null ? '' : COLOR_NAME[card.color]} ${card.value}`;
  }
  return `${card.color === null ? '' : `${COLOR_NAME[card.color]} `}${CARD_NAMES[card.kind]}`.trim();
}

export function cardDescription(card: Card): string {
  return CARD_DESCRIPTIONS[card.kind];
}

export function isBlackCard(card: Card): boolean {
  return isBlackKind(card.kind);
}
