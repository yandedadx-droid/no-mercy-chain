import { expect, it } from 'vitest';
import { adaptIntensity, loadSettings, nativeIntensity } from '../../src/app/audioSettings';
import { rateForIntensity } from '../../src/ui/audio/radio';

it('T-040 the adaptive setting scales the music swing around the native tempo', () => {
  expect(rateForIntensity(nativeIntensity)).toBeCloseTo(1, 5);
  expect(adaptIntensity(.9, 'full')).toBe(.9);
  expect(adaptIntensity(.9, 'subtle')).toBeCloseTo(nativeIntensity + (.9 - nativeIntensity) / 2, 5);
  expect(adaptIntensity(.9, 'off')).toBe(nativeIntensity);
  expect(adaptIntensity(.05, 'off')).toBe(nativeIntensity);
});

it('T-040 musicAdaptive defaults to full and rejects unknown values', () => {
  const store = (value: unknown) => ({getItem: (k: string) => k === 'nomercy.audio.settings' ? JSON.stringify(value) : null, setItem: () => {}});
  expect(loadSettings(store({})).musicAdaptive).toBe('full');
  expect(loadSettings(store({musicAdaptive: 'subtle'})).musicAdaptive).toBe('subtle');
  expect(loadSettings(store({musicAdaptive: 'loud'})).musicAdaptive).toBe('full');
});
