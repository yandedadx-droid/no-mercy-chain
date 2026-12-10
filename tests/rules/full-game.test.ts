import { expect, it } from 'vitest';
import { runAudit } from './audit';
import { transitionChecks } from './transitions';

it('§1–9 / 附录 A–D checks event and decision oracles on all 32 simple-mode combinations', async () => {
  const stats = await runAudit(64, 0, transitionChecks());
  expect(stats.cells).toEqual(Array<number>(32).fill(2));
  for (const key of ['lockedResponses', 'afterDraw', 'bounces', 'kills', 'eliminations', 'saves',
    'activations', 'duelPicks', 'bets', 'mercy', 'swaps', 'shuffles',
    'r25SaveActionSamples', 'r26LivingRewardSamples', 'r26DeadRewardSamples'] as const) {
    expect(stats[key], key).toBeGreaterThan(0);
  }
}, 120_000);
