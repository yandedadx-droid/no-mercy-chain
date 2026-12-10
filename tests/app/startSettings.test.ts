import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TutorialEntry } from '../../src/ui/Menu';
import { discoverBackgrounds } from '../../src/ui/start/preferences';
import { afterEach, expect, it, vi } from 'vitest';
import {
  backgroundOptionsByStyle,
  chooseBackground,
  defaults,
  registerBackgroundOptions,
  availableBackgrounds,
  normalizeBackgroundSetting,
  readPreferences,
  savePreferences,
  type BackgroundId,
} from '../../src/app/settings';

afterEach(() => vi.unstubAllGlobals());

it('G-12 keeps menu and table backgrounds as independent random defaults', () => {
  expect(defaults.menuBackground.mode).toBe('random');
  expect(defaults.tableBackground.mode).toBe('random');
  expect(defaults.menuBackground).not.toBe(defaults.tableBackground);
  expect(chooseBackground({mode:'fixed', style:'comic', id:'comic-cosmos'}, 'table', 'comic')).toBe('comic-cosmos');
});

it('G-12 persists menu/table backgrounds and menu/table radio choices separately', () => {
  let value: string | null = null;
  vi.stubGlobal('localStorage', {getItem: () => value, setItem: (_key: string, next: string) => { value = next; }});
  const custom = {
    ...defaults, aiLevel:'beginner' as const,
    menuBackground:{mode:'fixed' as const, style:'comic' as const, id:'comic-aurora' as const},
    tableBackground:{mode:'style-random' as const, style:'comic' as const, id:'comic-skyline' as const},
    radio:{menu:{mode:'fixed' as const, station:'bund-after-dark'}, table:{mode:'random' as const, station:'neon-multiverse'}},
  };
  savePreferences(custom);
  expect(readPreferences()).toEqual(custom);
});

it('G-12 discovers actual WebP files and limits optional key art to the menu', () => {
  const options = discoverBackgrounds([
    '/public/backgrounds/pixel/test-night.webp',
    '/public/backgrounds/oil/test-sunset.webp',
    '/public/backgrounds/handdrawn/test-lantern.webp',
    '/public/backgrounds/key/comic.webp', '/public/backgrounds/key/comic-1.webp',
    '/public/backgrounds/key/comic-2.webp', '/public/backgrounds/key/comic-3.webp',
    '/public/backgrounds/key/comic-4.webp', '/public/backgrounds/key/comic-5.webp',
    '/public/backgrounds/key/comic-6.webp', '/public/backgrounds/key/vintage.webp',
    '/public/backgrounds/key/vintage-6.webp', '/public/backgrounds/key/unknown.webp',
  ]);
  expect(options.map(option => option.id)).toEqual([
    'pixel-test-night', 'oil-test-sunset', 'handdrawn-test-lantern',
    'key-comic', 'key-comic-1', 'key-comic-3', 'key-comic-4', 'key-comic-5', 'key-comic-6',
    'key-vintage', 'key-vintage-6',
  ]);
  expect(options.find(option => option.id === 'key-comic-6')).toMatchObject({menuOnly:true, keyRole:'victory'});
  expect(options.filter(option => option.keyRole === 'start').map(option => option.id)).toEqual(['key-comic-1', 'key-comic-3', 'key-comic-4', 'key-comic-5']);
  registerBackgroundOptions(options);
  const pixel = backgroundOptionsByStyle.pixel.find(option => option.id === ('pixel-test-night' as BackgroundId));
  expect(pixel?.url).toBe('backgrounds/pixel/test-night.webp');
  const expectedTable = (skin: 'comic' | 'vintage') => {
    const allowed = skin === 'comic' ? ['comic', 'pixel'] : ['vintage', 'oil', 'handdrawn'];
    return allowed.flatMap(style => backgroundOptionsByStyle[style as keyof typeof backgroundOptionsByStyle])
      .filter(option => !option.menuOnly).map(option => option.id).sort();
  };
  expect(availableBackgrounds('table', 'comic').map(option => option.id).sort()).toEqual(expectedTable('comic'));
  expect(availableBackgrounds('table', 'vintage').map(option => option.id).sort()).toEqual(expectedTable('vintage'));
  expect(availableBackgrounds('victory', 'comic').map(option => option.id)).toEqual(['key-comic-6']);
  expect(availableBackgrounds('victory', 'vintage').map(option => option.id)).toEqual(['key-vintage-6']);
  expect(availableBackgrounds('menu', 'comic').map(option => option.id)).not.toContain('key-comic-6');
  expect(availableBackgrounds('table', 'comic').map(option => option.id)).not.toContain('key-comic-6');
  for (const skin of ['comic', 'vintage'] as const) {
    const table = new Set(availableBackgrounds('table', skin).map(option => option.id));
    const menu = availableBackgrounds('menu', skin).map(option => option.id);
    expect(menu.filter(id => !table.has(id))).toEqual(
      backgroundOptionsByStyle[skin].filter(option => option.menuOnly && option.keyRole !== 'victory').map(option => option.id));
  }
  const comicPool = availableBackgrounds('table', 'comic').map(option => option.id);
  const comicSamples = new Set(comicPool.map((_, seed) => chooseBackground(
    {mode:'random', style:'comic', id:'comic-cosmos'}, 'table', 'comic', undefined, seed)));
  expect([...comicSamples].sort()).toEqual([...comicPool].sort());
  const vintagePool = availableBackgrounds('table', 'vintage').map(option => option.id);
  const vintageSamples = new Set(vintagePool.map((_, seed) => chooseBackground(
    {mode:'random', style:'vintage', id:'vintage-bund-paper'}, 'table', 'vintage', undefined, seed)));
  expect([...vintageSamples].sort()).toEqual([...vintagePool].sort());
});

it('G-12 keeps the default start-page random pool to key 1/3/4/5', () => {
  for (const skin of ['comic', 'vintage'] as const) {
    const variants = [1, 3, 4, 5];
    registerBackgroundOptions(discoverBackgrounds(variants.map(n => `/public/backgrounds/key/${skin}-${n}.webp`)));
    const samples = variants.map((_, seed) => chooseBackground(defaults.menuBackground, 'menu', skin, undefined, seed));
    expect([...samples].sort()).toEqual(variants.map(n => `key-${skin}-${n}`));
    for (const [seed, last] of samples.entries()) {
      expect(chooseBackground(defaults.menuBackground, 'menu', skin, last, seed)).not.toBe(last);
    }
  }
  expect(chooseBackground({mode:'fixed', style:'comic', id:'comic-cosmos'}, 'menu', 'comic', undefined, 0)).toBe('comic-cosmos');
  expect(chooseBackground({mode:'solid', style:'comic', id:'solid'}, 'menu', 'comic', undefined, 0)).toBe('solid');
});

it('G-12 starts a fresh or empty installation with shuffle in both scenes', () => {
  vi.stubGlobal('localStorage', {getItem: () => null});
  expect(readPreferences()).toEqual(defaults);
});

it('G-12 migrates raw legacy ids through the current skin pool', () => {
  vi.stubGlobal('localStorage', {getItem: () => JSON.stringify({skin:'vintage', background:'comic-cosmos'})});
  expect(readPreferences().tableBackground).toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
  vi.stubGlobal('localStorage', {getItem: () => JSON.stringify({skin:'vintage', backgrounds:{vintage:'missing-image'}})});
  expect(readPreferences().tableBackground).toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
});

it('G-12 filters by scene and skin, then falls back to that skin random setting', () => {
  registerBackgroundOptions(discoverBackgrounds(['/public/backgrounds/key/comic.webp', '/public/backgrounds/key/vintage.webp']));
  expect(availableBackgrounds('menu', 'comic').some(option => option.id === 'key-comic')).toBe(true);
  expect(availableBackgrounds('table', 'comic').some(option => option.id === 'key-comic')).toBe(false);
  expect(availableBackgrounds('table', 'vintage', 'comic')).toEqual([]);
  expect(normalizeBackgroundSetting({mode:'fixed', style:'pixel', id:'pixel-missing'}, 'table', 'vintage'))
    .toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
  expect(normalizeBackgroundSetting({mode:'fixed', style:'comic', id:'key-comic'}, 'table', 'vintage'))
    .toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
  expect(normalizeBackgroundSetting({mode:'fixed', style:'comic', id:'comic-cosmos'}, 'table', 'vintage'))
    .toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
  expect(normalizeBackgroundSetting({mode:'style-random', style:'comic', id:'comic-cosmos'}, 'table', 'vintage'))
    .toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
  expect(normalizeBackgroundSetting({mode:'random', style:'vintage', id:'solid'}, 'table', 'vintage'))
    .toMatchObject({mode:'random', style:'vintage', id:'vintage-bund-paper'});
  expect(normalizeBackgroundSetting({mode:'solid', style:'vintage', id:'solid'}, 'table', 'vintage'))
    .toMatchObject({mode:'solid', style:'vintage', id:'solid'});
  expect(normalizeBackgroundSetting({mode:'solid', style:'comic', id:'solid'}, 'table', 'vintage'))
    .toMatchObject({mode:'solid', style:'vintage', id:'solid'});
  expect(normalizeBackgroundSetting({mode:'style-random'}, 'table', 'vintage'))
    .toMatchObject({mode:'random', style:'vintage'});
  expect(normalizeBackgroundSetting({mode:'style-random', style:'vintage', id:'solid'}, 'table', 'vintage'))
    .toMatchObject({mode:'style-random', style:'vintage', id:'vintage-bund-paper'});
});

it('G-13 shows the first-visit invitation only while it is pending when a tutorial is connected', () => {
  for (const seen of [null, 'yes']) {
    vi.stubGlobal('localStorage', {getItem: () => seen});
    const html = renderToStaticMarkup(createElement(TutorialEntry, {open:() => {}}));
    expect(html).toContain('新手教学');
    expect(html.includes('开始教学')).toBe(seen === null);
  }
});
