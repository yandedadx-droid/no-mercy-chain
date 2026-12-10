import { translate, type Locale } from '../i18n';
import { tableZh } from '../i18n/tableText';
import { localizedCardName } from '../i18n/tableCards';
import { decisionMessage } from '../i18n/decisionMessage';
import { advise, type Advice } from '../app/advice';
import type { DecisionRequest, PlayerView } from '../app';

type RationaleKey = Exclude<Extract<keyof typeof tableZh, `advice.${string}`>, 'advice.withCarry' | 'advice.react'>;
const reasons = new Map<string, RationaleKey>();
for (const key of Object.keys(tableZh) as (keyof typeof tableZh)[]) {
  if (key.startsWith('advice.') && key !== 'advice.withCarry' && key !== 'advice.react' && !tableZh[key].includes('{'))
    reasons.set(tableZh[key], key as RationaleKey);
}

const tactics = ['throatLock','borrowedBlade','midnightDuel','daySwap','betThenKill'] as const;
function tacticName(locale: Locale, zh: string) {
  const id = tactics.find(t => tableZh[`advice.model.tactic.${t}`] === zh);
  return id ? translate(locale, `advice.model.tactic.${id}`) : zh;
}

function localizedReason(locale: Locale, reason: string, request: DecisionRequest, view: PlayerView, optionKey: string) {
  for (const text of [reason, reason.slice(reason.indexOf('，') + 1)]) {
    const key = reasons.get(text);
    if (key) return (translate as (language: Locale, fixed: string) => string)(locale, key);
  }
  let m = /^发起加牌连锁，起始惩罚为 (\d+) 张。$/.exec(reason);
  if (m) return translate(locale, 'advice.model.startChain', {count: Number(m[1])});
  m = /^尝试(.+)。$/.exec(reason);
  if (m) return translate(locale, 'advice.model.tactic', {tactic: tacticName(locale, m[1])});
  m = /^为(.+)优先选这张。$/.exec(reason);
  if (m) return translate(locale, 'advice.model.tacticPick', {tactic: tacticName(locale, m[1])});
  if (request.type === 'respond') {
    const option = request.options.find(o => o.key === optionKey);
    if (option && reason === option.preview + '。') return decisionMessage(locale, option.previewMessage, view, option.preview) + (locale === 'zh' ? '。' : '.');
  }
  return locale === 'zh' ? reason : translate(locale, 'advice.keepOptions');
}

export function handAdvice(view: PlayerView, request: DecisionRequest | null, staged: number | null, locale: Locale = 'zh') {
  const result = new Map<number, Advice & {rank:number}>();
  if (!request) return result;
  const moves = new Map<string, {cardId:number | null; carryId:number | null}>();
  if (request.type === 'play' || request.type === 'respond') {
    for (const option of request.options) moves.set(option.key, option);
  }
  let rank = 0;
  for (const row of advise(view,request)) {
    const move = moves.get(row.optionKey);
    if (staged !== null && move?.cardId !== staged) continue;
    let id = staged === null ? move?.cardId : move?.carryId ?? staged;
    if (row.optionKey.startsWith('card:')) id = Number(row.optionKey.slice(5));
    if (request.type === 'save') id = view.hand.find(card => card.kind === row.optionKey)?.id;

    if (id != null && result.has(id)) continue;
    rank++;
    if (id != null) {
      const carry = view.hand.find(card => card.id === move?.carryId);
      let reason = localizedReason(locale, row.reason, request, view, row.optionKey);
      if (request.type === 'react' && row.optionKey.startsWith('card:')) {
        const option = request.options.find(o => o.key === row.optionKey)!;
        reason = translate(locale,'advice.react',{card:decisionMessage(locale,option.labelMessage,view,option.label)});
      }
      if (carry) reason = translate(locale,'advice.withCarry',{card:localizedCardName(locale,carry),reason});
      result.set(id,{...row,reason,rank});
    }
    if (rank === 2) break;
  }
  return result;
}
