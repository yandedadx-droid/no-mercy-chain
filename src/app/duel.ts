import { cardName, type GameEvent, type PlayerView } from '../engine';

export interface DuelDisplay {
  players: [number, number];
  faces: [string, string];
  high: boolean;
  result: string | null;
}

export function updateDuel(duel: DuelDisplay | null, event: GameEvent, view: PlayerView): DuelDisplay | null {
  if (event.type === 'duelStarted') return {
    players: [event.seat, event.target], faces: ['待扣牌', '待扣牌'], high: true, result: null,
  };
  if (!duel) return null;
  switch (event.type) {
    case 'duelPicked': {
      const faces: DuelDisplay['faces'] = [...duel.faces];
      faces[duel.players.indexOf(event.seat)] = '已扣牌';
      return {...duel, faces};
    }
    case 'duelModeFlipped': return {...duel, high: event.high};
    case 'duelRevealed': return {...duel, faces: [
      event.actorCard ? cardName(event.actorCard) : '空牌（0）',
      event.targetCard ? cardName(event.targetCard) : '空牌（0）',
    ]};
    case 'duelResult': return {...duel, result: view.seats[event.winner].name + ' 胜，' + view.seats[event.loser].name + ' 罚摸 ' + event.penalty + ' 张'};
    case 'duelCancelled': return {...duel, result: view.seats[event.seat].name + ' 取消决斗'};
    case 'cardPlayed':
    case 'gameOver': return null;
    default: return duel;
  }
}
