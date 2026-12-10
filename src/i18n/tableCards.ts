import { buildDeck, cardImageKey, type Card, type Color } from '../engine';
import { translate, type Locale } from './index';

const faces = new Map(buildDeck().map(card => [cardImageKey(card), card]));

export function colorName(locale: Locale, color: Color) {
  return translate(locale, `color.${color}`);
}

export function localizedCardName(locale: Locale, card: Card) {
  const face = card.kind === 'num' ? String(card.value) : translate(locale, `card.${card.kind}`);
  return card.color ? translate(locale, `card.${card.color}`) + ' ' + face : face;
}

export function cardKeyName(locale: Locale, imageKey: string) {
  const face = faces.get(imageKey);
  return face ? localizedCardName(locale, face) : imageKey;
}

export function playerName(locale: Locale, name: string) {
  if (name === '你') return translate(locale, 'shell.you');
  const cpu = /^电脑\s*(\d+)$/.exec(name);
  return cpu ? translate(locale, 'shell.cpu', {number:cpu[1]}) : name;
}
