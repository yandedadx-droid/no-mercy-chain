import type { Color, EngineMessage, PlayerView } from '../engine';
import { translate, type Locale } from './index';
import { cardKeyName, colorName, playerName } from './tableCards';
import { tableZh, tableEn } from './tableText';

type Key = keyof typeof tableZh;
const conditionKeys = {numberDeclined:'preview.numberDeclined', positiveDiscard:'preview.positiveDiscard',
  handNotEmptied:'preview.handNotEmptied'} as const;

function range(min: unknown, max: unknown) {
  return min === max ? String(min) : min + '–' + max;
}

export function decisionMessage(locale: Locale, message?: EngineMessage, view?: PlayerView, fallback = ''): string {
  if (!message || !Object.hasOwn(tableZh, message.key)) return fallback;
  const {key, params:p} = message;
  const template = (locale === 'zh' ? tableZh : tableEn)[key as Key];
  const seat = (index: number) => view?.seats[index] ? playerName(locale, view.seats[index].name)
    : translate(locale, 'table.seat', {number:index + 1});
  function field(name: string): string {
    switch (name) {
      case 'parts': return Array.isArray(p.parts) ? p.parts.map(part =>
        typeof part === 'object' ? decisionMessage(locale, part, view) : String(part)).join(locale === 'zh' ? '，' : '. ') : '';
      case 'color': return colorName(locale, p.color as Color);
      case 'card': case 'carry': return cardKeyName(locale, String(p[name]));
      case 'target': case 'opponent': return seat(Number(p[name]));
      case 'player': return seat(Number(p.seat));
      case 'number': return String(Number(p.seat) + 1);
      case 'range': return range(p.min, p.max);
      case 'discard': return range(p.discardMin, p.discardMax);
      case 'locked': return p.locked ? translate(locale, 'preview.locked') : '';
      case 'extras': return p.discardExtras ? translate(locale, 'preview.extras') : '';
      case 'flip': return p.color ? translate(locale, 'preview.flipUntil', {color:colorName(locale, p.color as Color)}) : '';
      case 'effect': return translate(locale, p.digit === 0 ? 'table.duel' : p.digit === 7 ? 'table.swap' : 'table.shuffle');
      case 'mode': return translate(locale, p.high ? 'table.high' : 'table.low');
      case 'veto': return translate(locale, p.veto ? 'table.veto' : 'table.noVeto');
      case 'verdict': return translate(locale, p.verdict === 'certain' ? 'preview.certain' : p.verdict === 'possible' ? 'preview.possible' : 'preview.safe');
      case 'conditions': {
        if (!Array.isArray(p.conditions) || !p.conditions.length) return '';
        const list = p.conditions.map(c => translate(locale, conditionKeys[c as keyof typeof conditionKeys])).join(locale === 'zh' ? '、' : ', ');
        return translate(locale, 'preview.conditions', {list});
      }
      default: return String(p[name] ?? '');
    }
  }
  return template.replace(/\{(\w+)\}/g, (_, name: string) => field(name));
}
