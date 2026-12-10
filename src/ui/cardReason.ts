import { translate, type Locale } from '../i18n';
import { colorName } from '../i18n/tableCards';
import { decisionMessage } from '../i18n/decisionMessage';
import { type Card, type DecisionRequest, type PlayerView } from '../app';

export function cardReason(card: Card, legal: boolean, view: PlayerView, request: DecisionRequest | null, selected: number | null, locale: Locale = 'zh') {
  const prompt = decisionMessage(locale,request?.promptMessage,view,request?.prompt);
  if (!request) return translate(locale, 'reason.wait');
  if (request.type === 'play' || request.type === 'respond') {
    const moves = legal ? request.options.filter(o => selected === null ? o.cardId === card.id :
      o.cardId === selected && (card.id === selected ? o.carryId === null : o.carryId === card.id)) : [];
    if (selected !== null) {
      if (card.id === selected) {
        return moves.some(o => o.carryId === null) ? translate(locale, 'reason.soloOrCarry')
          : translate(locale, 'reason.needsCarry');
      }
      if (moves.length) {
        return moves[0].outcome?.immediateWin ? translate(locale, 'match.immediateWin')
          : translate(locale,'reason.carry',{preview:decisionMessage(locale,moves[0].previewMessage,view,moves[0].preview)});
      }
      return translate(locale, 'reason.invalidCarry');
    }
    if (moves.length) {
      const win = translate(locale, 'match.immediateWin');
      const solo = moves.find(o => o.carryId === null);
      const chosen = solo ?? moves[0];
      if (chosen.outcome?.immediateWin) return win;
      return decisionMessage(locale,chosen.previewMessage,view,chosen.preview) || translate(locale, 'reason.legal');
    }
    if (request.type === 'play') return request.afterDraw ? translate(locale, 'reason.afterDraw')
      : translate(locale,'reason.mismatch',{color:colorName(locale,view.currentColor)});
    if (['counter','parry4','parry8','lastStand'].includes(card.kind)) return translate(locale, 'reason.noTarget');
    if (card.kind === 'wildDiscard') return request.chain.locked ? translate(locale, 'reason.lockCarry')
      : translate(locale, 'reason.noAction');
    if (request.chain.locked) return translate(locale, 'reason.locked');
    return translate(locale, 'reason.noResponse');
  }
  if (request.type === 'react') {
    const option = request.options.find(o => o.key === 'card:' + card.id);
    return option ? translate(locale,'reason.canReact',{label:decisionMessage(locale,option.labelMessage,view,option.label)}) : translate(locale, 'reason.cantReact');
  }
  if (request.type === 'save') {
    if (legal) return translate(locale, 'reason.canSave');
    return request.options.some(o => o.key === card.kind) ? translate(locale, 'reason.firstCopy')
      : translate(locale, 'reason.cantSave');
  }
  if (request.type === 'selectCards' || request.type === 'orderCards' || request.type === 'duelPick') {
    const candidates = request.type === 'orderCards' ? request.cards : request.candidates;
    if (!legal && candidates.some(c => c.id === card.id)) return translate(locale, 'reason.full');
    if (!legal) return translate(locale,'reason.ineligible',{prompt});
    return request.type === 'orderCards' ? translate(locale, 'reason.order')
      : request.type === 'duelPick' ? translate(locale, 'reason.commit') : prompt;
  }
  return prompt;
}
