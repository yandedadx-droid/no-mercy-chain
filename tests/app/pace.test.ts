import { expect, it } from 'vitest';
import { estimateMatchMinutes } from '../../src/ui/start/pace';

it('G-12 estimates four-player pacing from the simulation, including human decisions at Instant pace', () => {
  expect(['slow','medium','fast','instant'].map(speed => estimateMatchMinutes(speed as 'slow' | 'medium' | 'fast' | 'instant', 4))).toEqual([3, 2, 1, 1]);
});

it('G-12 clamps out-of-range player counts to the simulated table sizes', () => {
  expect(estimateMatchMinutes('slow', 2)).toBe(estimateMatchMinutes('slow', 3));
  expect(estimateMatchMinutes('fast', 10)).toBe(estimateMatchMinutes('fast', 6));
});
