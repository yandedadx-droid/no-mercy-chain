import { afterEach, expect, it, vi } from 'vitest';
import {
  backgroundForSkin,
  backgroundOptions,
  backgroundUrl,
  defaults,
  readPreferences,
  savePreferences,
} from '../../src/app/settings';

afterEach(() => vi.unstubAllGlobals());

it('G-12 offers four generated backgrounds per skin plus a solid fallback', () => {
  expect(backgroundOptions.comic).toHaveLength(4);
  expect(backgroundOptions.vintage).toHaveLength(4);
  expect(backgroundOptions.comic.every(option => option.url.endsWith('.webp'))).toBe(true);
  expect(backgroundOptions.vintage.every(option => option.url.endsWith('.webp'))).toBe(true);
  expect(backgroundUrl('solid')).toBeNull();
});

it('G-12 persists the last background independently for each skin', () => {
  let value: string | null = null;
  vi.stubGlobal('localStorage', {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  });
  const custom = {
    ...defaults,
    backgrounds: {comic:'comic-aurora' as const, vintage:'vintage-neon-night' as const},
    backgroundDim: 61,
  };
  savePreferences(custom);
  expect(readPreferences()).toEqual(custom);
});

it('G-12 clamps damaged background controls and rejects a skin-mismatched choice', () => {
  const value = JSON.stringify({
    skin: 'vintage',
    backgrounds: {comic:'vintage-neon-night', vintage:'unknown'},
    backgroundDim: 140,
  });
  vi.stubGlobal('localStorage', {getItem: () => value, setItem: () => undefined});
  const preferences = readPreferences();
  expect(preferences.backgrounds).toEqual({comic:'comic-cosmos', vintage:'vintage-bund-paper'});
  expect(preferences.backgroundDim).toBe(100);
  expect(backgroundForSkin('comic-aurora', 'vintage')).toBe('vintage-bund-paper');
});
