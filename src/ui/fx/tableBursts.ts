import type { GameEvent, PlayerView } from '../../app';
import { burst, burstAt, DOPAMINE } from './particles';

const ALL = [DOPAMINE.R, DOPAMINE.Y, DOPAMINE.G, DOPAMINE.B];
const tint = (color: string | null | undefined) => color && color in DOPAMINE ? [DOPAMINE[color as keyof typeof DOPAMINE], '#ffffff'] : ALL;

export function tableBurst(e: GameEvent, view: PlayerView) {
  const q = (selector: string) => document.querySelector(selector);
  switch (e.type) {
    case 'cardPlayed': return burstAt(q('.discard-anchor .pile-face'), {colors: tint(e.carry?.color ?? e.card.color), count: e.carry ? 30 : 20, speed: 280});
    case 'chainStarted': case 'chainPassed': case 'chainBounced':
      return burstAt(q('.polygon-table .chain'), {colors: [DOPAMINE.Y, '#ffffff', DOPAMINE.R], shape: 'spark', count: 22, speed: 360, size: 7, life: 520});
    case 'colorChosen': case 'verdictColorSet': {
      const table = q('.polygon-table');
      burstAt(table, {colors: tint(e.color), shape: 'ring', count: 40, speed: 420, size: 5, life: 650});
      return burstAt(table, {colors: tint(e.color), count: 26, speed: 300});
    }
    case 'killMoment': return burstAt(q('.polygon-table'), {colors: [DOPAMINE.R, '#ffffff', '#ff9b3d'], shape: 'spark', count: 70, speed: 520, size: 9, life: 800});
    case 'eliminated': return burstAt(q(`[data-fx-seat="${e.seat}"]`), {colors: ['#9aa0ad', DOPAMINE.R, '#3a3d4a'], count: 34, speed: 240, life: 900});
    case 'gameOver': {
      if (view.seat === null || !e.result.winners.includes(view.seats[view.seat].person)) return;
      for (const [i, x] of [.25, .5, .75].entries()) setTimeout(() => burst({x: innerWidth * x, y: innerHeight * .35, colors: ALL, count: 60, speed: 420, life: 1300}), i * 180);
    }
  }
}
