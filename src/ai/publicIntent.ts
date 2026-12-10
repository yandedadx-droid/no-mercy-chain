import type { GameEvent } from '../engine/events';

export function publicBotIntent(event: GameEvent): {seat: number; text: string} | undefined {
  switch (event.type) {
    case 'cardPlayed':
      if (event.card.kind === 'wild10' && event.carry?.kind === 'ban') {
        return {seat: event.seat, text: '锁喉，加十并封住普通加牌回应'};
      }
      break;
    case 'duelStarted': return {seat: event.seat, text: '用决斗向指定对手施压'};
    case 'swapRequested': return {seat: event.seat, text: '争取交换座位上的手牌'};
    case 'backlash': return {seat: event.from, text: '借刀杀人，让发起人承受整叠惩罚'};
    case 'betPlaced': return {seat: event.seat, text: '提前押注下一次淘汰机会'};
  }
}
