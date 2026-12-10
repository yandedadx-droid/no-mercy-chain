import type { Speed } from '../../app/settings';

const samples = [
  {decisions:15.21, slow:99.18, medium:53.07, fast:14.15, instant:0},
  {decisions:14.54, slow:120.04, medium:64.14, fast:17.10, instant:0},
  {decisions:10.97, slow:120.38, medium:64.37, fast:17.17, instant:0},
  {decisions:8.88, slow:121.39, medium:64.98, fast:17.33, instant:0},
];
const secondsPerHumanDecision = 5;
const paceKeys = {slow:'menu.paceSlow', medium:'menu.paceMedium', fast:'menu.paceFast', instant:'menu.paceInstant'} as const;
export function paceNameKey(speed: Speed) { return paceKeys[speed]; }

export function estimateMatchMinutes(speed: Speed, players: number) {
  const sample = samples[Math.max(3, Math.min(6, Math.round(players))) - 3];
  return Math.max(1, Math.round((sample[speed] + sample.decisions * secondsPerHumanDecision) / 60));
}
