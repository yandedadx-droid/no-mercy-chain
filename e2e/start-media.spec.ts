import { expect, openDetails, test, type Locator, type Page } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type: 'json'};

type Skin = 'comic' | 'vintage';

interface LoadingClock {
  mounted?: number;
  intro?: number;
  ready?: number;
  mediaPlays: string[];
}
declare global {
  interface Window { t020aClock: LoadingClock }
}

function installClock(page: Page) {
  return page.addInitScript(() => {
    const clock: LoadingClock = {mediaPlays: []};
    window.t020aClock = clock;
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      clock.mediaPlays.push(this.currentSrc || this.src);
      return originalPlay.call(this);
    };
    new MutationObserver(() => {
      const loading = document.querySelector('.loading-screen');
      if (!loading) return;
      clock.mounted ??= performance.now();
      const phase = loading.getAttribute('data-phase');
      if (phase === 'intro') clock.intro ??= performance.now();
      if (phase === 'ready') clock.ready ??= performance.now();
    }).observe(document, {subtree:true, childList:true, attributes:true});
  });
}

async function prepare(page: Page, skin: Skin = 'comic', query = '?seed=110&speed=instant') {
  await page.addInitScript((nextSkin: Skin) => {
    if (sessionStorage.getItem('t020a-media-seeded') !== 'yes') {
      localStorage.clear();
      localStorage.setItem('nomercy.locale', 'en');
      localStorage.setItem('nomercy.preferences', JSON.stringify({skin: nextSkin}));
      sessionStorage.setItem('t020a-media-seeded', 'yes');
    }
  }, skin);
  await installClock(page);
  await page.goto('/' + query);
  await expect(page.locator('.loading-screen')).toBeVisible({timeout: 5_000});
}

async function enterStart(page: Page) {
  await expect(page.locator('.loading-screen')).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
  await expect(page.getByTestId('loading-continue')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
}

async function openMenuSettings(page: Page) {
  await page.getByRole('button', {name: 'Settings', exact: true}).click();
  const panel = page.locator('.audio-panel[aria-label="Settings"]');
  await expect(panel).toBeVisible();
  return panel;
}

async function openDisplay(panel: Locator) { await openDetails(panel, 'Display'); }
async function openSound(panel: Locator) { await openDetails(panel, 'Sound and radio'); }

async function menuBackground(panel: Locator, mode: string, imageIndex = 1) {
  await openDisplay(panel);
  const modeSelect = panel.getByRole('combobox', {name: 'Menu Background', exact: true});
  await modeSelect.selectOption(mode);
  if (mode === 'fixed') {
    const image = panel.getByRole('combobox', {name: 'Menu Image', exact: true});
    await expect.poll(() => image.locator('option').count()).toBeGreaterThan(1);
    await image.selectOption({index: imageIndex});
    return image.inputValue();
  }
  return '';
}

test.describe('T-020a loading media and background persistence', () => {
  for (const skin of ['comic', 'vintage'] as const) {
    test(`loading ${skin} keeps the unskippable progress phase and plays the manifest cue after the gesture`, async ({page}) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width: 1280, height: 720});
      await prepare(page, skin);
      await expect(page.locator('.loading-screen')).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
      const clock = await page.evaluate(() => window.t020aClock);
      if (clock.mounted === undefined || clock.intro === undefined || clock.ready === undefined) throw Error('Missing loading timestamp');
      const introElapsed = clock.intro - clock.mounted;
      const readyElapsed = clock.ready - clock.mounted;
      console.log(`T-033 ${skin} intro=${introElapsed.toFixed(1)}ms ready=${readyElapsed.toFixed(1)}ms`);
      expect(introElapsed, 'progress phase').toBeGreaterThanOrEqual(2_400);
      expect(introElapsed, 'progress phase').toBeLessThanOrEqual(8_500);
      expect(readyElapsed).toBeGreaterThanOrEqual(introElapsed);
      const cue = manifest.loading[skin].file;
      expect(clock.mediaPlays.some(src => src.includes(cue)), 'no jingle before the gesture').toBe(false);
      await expect(page.getByTestId('loading-continue')).toHaveText(/Press Any Key/);
      await page.getByTestId('loading-continue').press('Enter');
      await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
      await expect.poll(() => page.evaluate(() => window.t020aClock.mediaPlays))
        .toContainEqual(expect.stringContaining(cue));
    });
  }

  test('loading media stays silent before the gesture and radio begins after it', async ({page}) => {
    test.setTimeout(35_000);
    await page.setViewportSize({width: 1280, height: 720});
    await prepare(page);
    await expect(page.locator('.loading-screen')).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
    const before = await page.evaluate(() => window.t020aClock.mediaPlays.filter(src => src.includes('/audio/music/')));
    expect(before).toEqual([]);
    const radioRequest = page.waitForRequest(request => request.url().includes('/audio/music/') && !request.url().includes('/_loading/'), {timeout: 20_000});
    await page.getByTestId('loading-continue').press('Enter');
    await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
    await radioRequest;

    await expect.poll(() => page.evaluate(() => window.t020aClock.mediaPlays.some(src =>
      src.includes('/audio/music/') && !src.includes('/audio/music/_loading/')))).toBe(true);

    await expect.poll(() => page.evaluate(() => window.t020aClock.mediaPlays))
      .toContainEqual(expect.stringContaining('/audio/music/_loading/'));
  });

  test('start-screen animation stays within the 60 Hz frame budget for ten seconds', async ({page}) => {
    test.setTimeout(25_000);
    await page.setViewportSize({width: 1280, height: 800});
    await prepare(page);
    await enterStart(page);

    await page.waitForTimeout(3_500);
    const frames = await page.evaluate(() => new Promise<number[]>(resolve => {
      const samples: number[] = [];
      let started = 0;
      let previous = 0;
      const tick = (now: number) => {
        if (!started) started = now;
        if (previous) samples.push(now - previous);
        previous = now;
        if (now - started >= 10_000) resolve(samples.sort((a, b) => a - b));
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    expect(frames.length).toBeGreaterThan(300);
    const median = frames[Math.floor(frames.length * .5)];
    const p95 = frames[Math.ceil(frames.length * .95) - 1];
    const meanFps = 1000 * frames.length / frames.reduce((sum, interval) => sum + interval, 0);
    console.log(`T-020a FPS mean=${meanFps.toFixed(2)} samples=${frames.length} median=${median.toFixed(2)}ms p95=${p95.toFixed(2)}ms`);
    expect(median).toBeLessThanOrEqual(17);
    expect(p95).toBeLessThanOrEqual(20);
  });

  test('menu and table background choices persist while radio randomization avoids an immediate repeat', async ({page}) => {
    test.setTimeout(45_000);
    await page.setViewportSize({width: 1280, height: 800});
    await prepare(page);
    await enterStart(page);
    const panel = await openMenuSettings(page);
    const menuId = await menuBackground(panel, 'fixed', 1);
    const tableMode = panel.getByRole('combobox', {name: 'Table Background', exact: true});
    await tableMode.selectOption('fixed');
    const tableImage = panel.getByRole('combobox', {name: 'Table Image', exact: true});
    await expect.poll(() => tableImage.locator('option').count()).toBeGreaterThan(1);
    await tableImage.selectOption({index: 1});
    const tableId = await tableImage.inputValue();
    await openSound(panel);
    const radioMode = panel.getByRole('combobox', {name: 'Radio Selection', exact: true});
    await expect(radioMode).toHaveValue('random');
    await page.getByRole('button', {name: 'Settings', exact: true}).click();
    await page.reload();
    await enterStart(page);
    const reloaded = await openMenuSettings(page);
    await openDisplay(reloaded);
    await expect(reloaded.getByRole('combobox', {name: 'Menu Background', exact: true})).toHaveValue('fixed');
    await expect(reloaded.getByRole('combobox', {name: 'Menu Image', exact: true})).toHaveValue(menuId);
    await expect(reloaded.getByRole('combobox', {name: 'Table Background', exact: true})).toHaveValue('fixed');
    await expect(reloaded.getByRole('combobox', {name: 'Table Image', exact: true})).toHaveValue(tableId);
    await openSound(reloaded);
    await expect(reloaded.getByRole('combobox', {name: 'Radio Selection', exact: true})).toHaveValue('random');
    await page.getByRole('button', {name: 'Settings', exact: true}).click();

    await page.getByRole('button', {name: 'Start Game', exact: false}).click();
    await expect(page.locator('.table-page')).toBeVisible({timeout: 10_000});
    await expect(page.locator('[data-background]').first()).toHaveAttribute('data-background', tableId);
    const tableSettings = page.getByRole('button', {name: 'Settings', exact: true});
    await tableSettings.click();
    const tablePanel = page.locator('.audio-panel[aria-label="Settings"]');
    await openSound(tablePanel);
    const firstStation = await tablePanel.getByRole('combobox', {name: 'Station', exact: true}).inputValue();
    await tableSettings.click();
    await page.getByRole('button', {name: 'Pause', exact: true}).click();
    await page.getByRole('dialog', {name: /Pause Menu|暂停菜单/}).getByRole('button', {name: /Main Menu|返回菜单/}).click();
    await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
    await page.getByRole('button', {name: 'Start Game', exact: false}).click();
    await expect(page.locator('.table-page')).toBeVisible({timeout: 10_000});
    await tableSettings.click();
    const secondPanel = page.locator('.audio-panel[aria-label="Settings"]');
    await openSound(secondPanel);
    const secondStation = await secondPanel.getByRole('combobox', {name: 'Station', exact: true}).inputValue();
    expect(secondStation).not.toBe(firstStation);
  });

  test('changing language and table settings keeps the current game background', async ({page}) => {
    test.setTimeout(25_000);
    await page.setViewportSize({width: 1280, height: 800});
    await prepare(page);
    await enterStart(page);
    await page.getByRole('button', {name: 'Start Game', exact: false}).click();
    await expect(page.locator('.table-page')).toBeVisible({timeout: 10_000});
    const root = page.locator('[data-background]').first();
    const initial = await root.getAttribute('data-background');
    await page.getByRole('button', {name: 'Settings', exact: true}).click();
    const panel = page.locator('.audio-panel[aria-label="Settings"]');
    await openDisplay(panel);
    await panel.getByLabel('Language').selectOption('zh');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(root).toHaveAttribute('data-background', initial ?? '');
    const zhPanel = page.locator('.audio-panel');
    await openDetails(zhPanel, /Display|画面/);
    await zhPanel.getByRole('combobox', {name: /Language|语言/}).selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(root).toHaveAttribute('data-background', initial ?? '');
  });
});

test('a quick start while the radio catalog loads still honors the previous game station', async ({page}) => {
  const previous = manifest.stations[0].id;
  await page.addInitScript(id => {
    sessionStorage.setItem('nomercy.lastGameStation', id);

    const nativeRandom = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      const result = nativeRandom(array);
      if (array instanceof Uint32Array && array.length === 1) array[0] = 0;
      return result;
    };
  }, previous);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/audio/manifest.json', async route => { await gate; await route.continue(); });
  try {
    await prepare(page);
    await enterStart(page);
    await page.getByRole('button', {name: 'Start Game'}).click();
    await expect(page.locator('.table-page')).toBeVisible();
    release();
    const panel = await openMenuSettings(page);
    await openSound(panel);
    const station = page.getByRole('combobox', {name:'Station', exact:true});
    await expect.poll(() => station.locator('option').count()).toBeGreaterThan(1);
    await expect(station).not.toHaveValue(previous);
    const selected = await station.inputValue();
    expect(await page.evaluate(() => sessionStorage.getItem('nomercy.lastGameStation'))).toBe(selected);
  } finally { release(); }
});

test('switching skins clears incompatible fixed backgrounds in the menu and at the table', async ({page}) => {
  await prepare(page);
  await enterStart(page);
  const settings = page.getByRole('button', {name:'Settings', exact:true});
  const panel = await openMenuSettings(page);
  await openDisplay(panel);
  const select = (name: string) => panel.getByRole('combobox', {name, exact:true});
  const background = page.locator('[data-background]').first();

  await select('Menu Background').selectOption('style-random');
  await select('Menu Background Style').selectOption('comic');
  await select('Table Background').selectOption('fixed');
  await select('Table Image').selectOption('comic-aurora');
  await panel.getByRole('button', {name:'Shanghai Vintage'}).click();
  await expect(select('Menu Background')).toHaveValue('random');
  await expect(select('Table Background')).toHaveValue('random');
  await expect(background).toHaveAttribute('data-background', /^key-vintage-[1345]$/);

  await select('Menu Background').selectOption('fixed');
  const menuIds = await select('Menu Image').locator('option').evaluateAll(options =>
    options.map(option => (option as HTMLOptionElement).value));
  expect(menuIds).toContain('vintage-bund-paper');
  const art = menuIds.filter(id => id.startsWith('key-'));
  expect(art.sort()).toEqual(['key-vintage', ...[1,3,4,5].map(n => 'key-vintage-' + n)]);
  expect(menuIds.filter(id => !art.includes(id)).every(id => /^(vintage-|oil-|handdrawn-)/.test(id))).toBe(true);
  await select('Table Background').selectOption('style-random');
  await select('Table Background Style').selectOption('vintage');
  await settings.click();
  await page.getByRole('button', {name:'Start Game'}).click();
  await expect(background).toHaveAttribute('data-background', /^vintage-/);
  await settings.click();
  await openDisplay(panel);
  await panel.getByRole('button', {name:'Comic Verse'}).click();
  await expect(select('Menu Background')).toHaveValue('random');
  await expect(select('Table Background')).toHaveValue('random');
  await expect(background).toHaveAttribute('data-background', /^(comic-|pixel-)/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nomercy.preferences') ?? '{}'));
  expect(saved).toMatchObject({skin:'comic', menuBackground:{mode:'random'}, tableBackground:{mode:'random'}});
});

for (const skin of ['comic', 'vintage'] as const) {
  for (const [outcome, seed] of [['victory', 1], ['defeat', 110]] as const) {
    test(`G-12 ${skin} reserves the festive result art for victory (${outcome})`, async ({page}) => {
      const festive = /\/backgrounds\/key\/(comic|vintage)-6\.webp$/;
      const requests: string[] = [];
      page.on('request', request => {
        if (festive.test(request.url())) requests.push(request.url());
      });
      await page.setViewportSize({width:1280, height:800});
      await prepare(page, skin, `?debug=1&autoplay=1&bots=legacy&speed=instant&seed=${seed}`);
      await enterStart(page);
      expect(requests).toEqual([]);
      await page.getByRole('button', {name:'Start Game'}).click();
      const result = page.locator('.end-sheet');
      await expect(result.locator('.rim')).toHaveAttribute('data-light', outcome);
      const winners = await page.evaluate(() => window.readTableForTest?.()?.view?.result?.winners);
      expect(winners?.includes(0)).toBe(outcome === 'victory');
      if (outcome === 'victory') {
        const expected = new URL(`backgrounds/key/${skin}-6.webp`, page.url()).href;
        await expect.poll(() => requests).toContain(expected);
        await expect(result).toHaveCSS('background-image', new RegExp(`${skin}-6\\.webp`));
        const size = await page.evaluate(async url => {
          const image = new Image();
          image.src = url;
          await image.decode();
          return [image.naturalWidth, image.naturalHeight];
        }, expected);
        expect(size).toEqual([1920, 1080]);
        await page.screenshot({path:`evidence/screens/T-020a/victory-${skin}.png`});
      } else {
        await expect(result).not.toHaveCSS('background-image', /-6\.webp/);
        expect(requests).toEqual([]);
      }
    });
  }
}
