import { describe, expect, it } from 'vitest';
import { partition, tournamentSummary, tallyDeal, emptyTally } from '../../scripts/ai-evaluation';

describe('G-08 paired tournament evidence', () => {
  it('assigns each deal exactly once across uneven worker partitions', () => {
    expect(partition(5, 3)).toEqual([{start: 0, count: 2}, {start: 2, count: 2}, {start: 4, count: 1}]);
    expect(partition(2, 9)).toHaveLength(2);
  });
  it('keeps mixed-side draws separate from the binomial Wilson interval', () => {
    const tally = emptyTally();
    tallyDeal(tally, [1, 0.5]);
    tallyDeal(tally, [0, 1]);
    const result = tournamentSummary(tally);
    expect(result).toMatchObject({games: 4, deals: 2, draws: 1, leftWins: 2, rightWins: 1, leftPoints: 2.5});
    expect(result.leftRate).toBeCloseTo(2 / 3);
    expect(result.leftWilson95![0]).toBeCloseTo(0.20766, 4);
    expect(result.rightWilson95![1]).toBeCloseTo(1 - result.leftWilson95![0]);
    expect(tournamentSummary(emptyTally()).rightWilson95).toBeNull();
  });
});
