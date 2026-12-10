import { expect, openDetails, test, type Page } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type: 'json'};

interface LoadingClock {
  mounted?: number;
  intro?: number;
  ready?: number;
}

declare global {
  interface Window {
    __sfxFetch: number;
    __music: HTMLMediaElement[];
    __loadingClock: LoadingClock;
  }
}

function installLoadingClock(page: Page) {
  return page.addInitScript(() => {
    const clock: LoadingClock = {};
    window.__loadingClock = clock;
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

const viewports = [
  {width: 1280, height: 800, name: '1280x800'},
  {width: 1920, height: 1080, name: '1920x1080'},
] as const;

async function preparePage(page: Page, locale: 'zh' | 'en', query = '?seed=110&speed=instant', skin: 'comic' | 'vintage' = 'comic') {
  await page.addInitScript(({nextLocale, nextSkin}: {nextLocale: string; nextSkin: 'comic' | 'vintage'}) => {
    if (sessionStorage.getItem('t020a-seeded') === 'yes') return;
    localStorage.clear();
    localStorage.setItem('nomercy.locale', nextLocale);
    localStorage.setItem('nomercy.reduce-motion', 'false');
    localStorage.setItem('nomercy.preferences', JSON.stringify({skin: nextSkin}));
    sessionStorage.setItem('t020a-seeded', 'yes');
  }, {nextLocale: locale, nextSkin: skin});
  await page.goto('/' + query);
}

async function enterStart(page: Page, locale: 'zh' | 'en' = 'zh') {
  const loading = page.locator('.loading-screen');
  await loading.waitFor({state: 'visible'});
  await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
  await expect(page.getByTestId('loading-continue')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
  await expect(page.locator('.start-scene[data-intro="done"]')).toBeVisible({timeout: 10_000});
  await expect(page.locator('html')).toHaveAttribute('lang', locale === 'zh' ? 'zh-CN' : 'en');
}

async function assertViewportFits(page: Page, width: number, height: number) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  }));
  expect(size.width, 'horizontal page overflow').toBeLessThanOrEqual(width);
  expect(size.height, 'vertical page overflow').toBeLessThanOrEqual(height);
}

async function wallpaperState(page: Page) {
  return page.locator('.start-wallpaper').evaluate(element => {
    const main = element.querySelector<HTMLElement>('.start-wallpaper__image');
    const opening = element.querySelector<HTMLElement>('.start-wallpaper__opening');
    return {
      wallpaperCount: document.querySelectorAll('.start-wallpaper').length,
      mainImage: main ? getComputedStyle(main).backgroundImage : 'none',
      openingImage: opening ? getComputedStyle(opening).backgroundImage : 'none',
    };
  });
}

async function assertStartLayout(page: Page, width: number, height: number, skin: 'comic' | 'vintage') {

  await openDetails(page, /高级|Advanced/);
  await assertViewportFits(page, width, height);
  const playerCount = page.getByRole('button', {name: /^(3 players|3 人)$/});
  await expect(playerCount).toHaveCSS('font-family', /^"Smiley Sans"/);
  const hintNumbers = page.getByTestId('pace-estimate').locator('span');
  await expect(hintNumbers).toHaveCount(3);
  await expect(hintNumbers.first()).toHaveCSS('font-family', /^"Smiley Sans"/);
  const boxes = await page.evaluate((expectedSkin: 'comic' | 'vintage') => {
    const box = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      const rect = element?.getBoundingClientRect();
      return rect ? {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height} : null;
    };
    const controls = [...document.querySelectorAll<HTMLElement>('.start-menu__setup button, .start-menu__setup select, .start-menu__setup summary')]
      .filter(element => element.getClientRects().length > 0).map(element => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {left:rect.left, top:rect.top, right:rect.right, bottom:rect.bottom, width:rect.width, height:rect.height,
        enabled: !(element instanceof HTMLButtonElement || element instanceof HTMLSelectElement) || !element.disabled,
        hit: hit === element || element.contains(hit)};
    });
    const title = document.querySelector<HTMLElement>('.start-menu__brand h1 i');
    const rootStyle = getComputedStyle(document.documentElement);
    const resolve = (name: string) => {
      const probe = document.createElement('span');
      probe.style.color = `var(${name})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    return {
      setup: box('.start-menu__setup'), brand: box('.start-menu__brand'), title: box('.start-menu__brand h1'), controls,
      titleColor: title ? getComputedStyle(title).color : 'none',
      titleShadow: title ? getComputedStyle(title).textShadow : 'none',
      menuAccent: rootStyle.getPropertyValue('--menu-ink-accent').trim(),
      expectedAccent: resolve(expectedSkin === 'comic' ? '--pink' : '--ink'),
      expectedSecondary: resolve(expectedSkin === 'comic' ? '--sky' : '--lemon'),
      expectedShadow: resolve(expectedSkin === 'comic' ? '--violet' : '--danger'),
    };
  }, skin);
  expect(boxes.setup, 'start configuration panel exists').not.toBeNull();
  expect(boxes.brand, 'start title block exists').not.toBeNull();
  expect(boxes.title, 'start title exists').not.toBeNull();
  const setup = boxes.setup!;
  const brand = boxes.brand!;
  const title = boxes.title!;

  expect(brand.left, 'title block stays on the left').toBeLessThan(width * .5);
  expect(brand.top, 'title block stays near the top').toBeLessThan(height * .5);
  expect(setup.left, 'configuration panel stays on the right').toBeGreaterThan(width * .5);
  expect(setup.bottom, 'configuration panel stays near the bottom').toBeGreaterThan(height * .65);
  expect(title.top, 'title stays in the upper half').toBeLessThan(height * .6);
  const separated = setup.right <= brand.left || setup.bottom <= brand.top || setup.left >= brand.right || setup.top >= brand.bottom;
  expect(separated, 'configuration panel and title block do not overlap').toBe(true);
  const controls = boxes.controls;
  expect(controls.length, 'start configuration has reachable controls').toBeGreaterThan(6);
  for (const control of controls) {
    expect(control.width, 'configuration control has width').toBeGreaterThan(0);
    expect(control.height, 'configuration control has height').toBeGreaterThan(0);
    expect(control.left, 'configuration control is inside the viewport').toBeGreaterThanOrEqual(0);
    expect(control.top, 'configuration control is inside the viewport').toBeGreaterThanOrEqual(0);
    expect(control.right, 'configuration control is inside the viewport').toBeLessThanOrEqual(width);
    expect(control.bottom, 'configuration control is inside the viewport').toBeLessThanOrEqual(height);
    expect(control.enabled, 'configuration control is enabled').toBe(true);
    expect(control.hit, 'configuration control is not covered').toBe(true);
  }
  expect(boxes.titleColor, 'title uses the skin accent color').toBe(boxes.expectedAccent);
  expect(boxes.menuAccent, 'title accent variable is defined').not.toBe('');
  expect(boxes.titleShadow, 'title has the skin color treatment').not.toBe('none');
  expect(boxes.titleShadow).toContain(boxes.expectedSecondary);
  expect(boxes.titleShadow).toContain(boxes.expectedShadow);
}

test.describe('T-033 loading phases and the start page', () => {
  test('progress phase lasts at least 2.4 s and ignores keys and clicks', async ({page}) => {
    test.setTimeout(35_000);
    await page.setViewportSize({width: 1280, height: 720});
    await installLoadingClock(page);
    await preparePage(page, 'zh');
    const loading = page.locator('.loading-screen');
    await loading.waitFor({state: 'visible'});
    await expect(loading).toHaveAttribute('data-phase', 'loading');
    const progress = page.getByTestId('loading-progress');
    await expect(progress).toBeVisible();
    await expect(progress).toHaveAttribute('aria-valuenow', /\d+/);

    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await page.mouse.click(640, 360);
    await page.mouse.click(100, 100);
    await expect(loading).toHaveAttribute('data-phase', 'loading');

    await page.waitForTimeout(700);
    await page.screenshot({path: 'evidence/screens/T-033/loading-progress.png'});

    await expect(loading).toHaveAttribute('data-phase', 'intro', {timeout: 10_000});
    const clock = await page.evaluate(() => window.__loadingClock);
    if (clock.mounted === undefined || clock.intro === undefined) throw Error('Missing loading timestamp');
    expect(clock.intro - clock.mounted, 'progress phase is never shorter than 2.4 s').toBeGreaterThanOrEqual(2_400);
    expect(clock.intro - clock.mounted, 'progress phase gives up at 8 s').toBeLessThanOrEqual(8_500);
    await page.waitForTimeout(650);
    await page.screenshot({path: 'evidence/screens/T-033/loading-intro.png'});

    await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 5_000});
    const prompt = page.getByTestId('loading-continue');
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('按任意键开始');
    await page.screenshot({path: 'evidence/screens/T-033/loading-press-any-key.png'});

    await page.keyboard.press('KeyA');
    await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
    await expect(page.locator('.start-scene[data-intro="done"]')).toBeVisible({timeout: 5_000});
  });

  for (const viewport of [{width: 1280, height: 720, name: '1280x720'}, {width: 1920, height: 1080, name: '1920x1080'}] as const) {
    test(`logo and card fan are centred and large at ${viewport.name}`, async ({page}) => {
      test.setTimeout(30_000);
      await page.setViewportSize(viewport);
      await preparePage(page, 'zh');
      const loading = page.locator('.loading-screen');
      await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
      const boxes = await page.evaluate(() => {
        const rect = (selector: string) => {
          const element = document.querySelector<HTMLElement>(selector);
          if (!element) return null;
          const box = element.getBoundingClientRect();
          return {left:box.left, top:box.top, right:box.right, bottom:box.bottom, width:box.width, height:box.height};
        };
        const logo = rect('[data-testid="loading-logo"]');
        const fan = rect('.loading-fan');
        if (!logo || !fan) return null;
        const left = Math.min(logo.left, fan.left), right = Math.max(logo.right, fan.right);
        const top = Math.min(logo.top, fan.top), bottom = Math.max(logo.bottom, fan.bottom);
        return {
          viewport:{width:innerWidth, height:innerHeight}, logo, fan,
          union:{left, top, right, bottom, width:right-left, height:bottom-top,
            cx:(left+right)/2, cy:(top+bottom)/2},
        };
      });
      expect(boxes).not.toBeNull();
      const state = boxes!;
      expect(state.logo.width, 'logo width').toBeGreaterThanOrEqual(state.viewport.width * .40);
      expect(state.logo.width, 'logo width').toBeLessThanOrEqual(state.viewport.width * .55);
      expect(state.union.height, 'logo + fan height').toBeGreaterThanOrEqual(state.viewport.height * .55);
      expect(state.union.height, 'logo + fan height').toBeLessThanOrEqual(state.viewport.height * .75);
      expect(Math.abs(state.union.cx - state.viewport.width / 2), 'horizontal centre').toBeLessThan(state.viewport.width * .05);
      expect(Math.abs(state.union.cy - state.viewport.height / 2), 'vertical centre').toBeLessThan(state.viewport.height * .08);
      expect(state.logo.bottom, 'logo sits above the fan').toBeLessThanOrEqual(state.fan.top + 1);
      if (viewport.width === 1280) {

        await page.getByTestId('loading-continue').click();
        await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
      }
    });
  }

  test('reduced motion keeps the unskippable wait but fades the entrance quickly', async ({page}) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width: 1280, height: 720});
    await installLoadingClock(page);
    await page.addInitScript(() => {
      localStorage.clear();
      localStorage.setItem('nomercy.locale', 'zh');
      localStorage.setItem('nomercy.reduce-motion', 'true');
    });
    await page.goto('/?seed=110&speed=instant');
    const loading = page.locator('.loading-screen');
    await loading.waitFor({state: 'visible'});
    await expect(loading).toHaveAttribute('data-reduced', 'true');
    await expect(loading).toHaveAttribute('data-phase', 'intro', {timeout: 10_000});
    const clock = await page.evaluate(() => window.__loadingClock);
    if (clock.mounted === undefined || clock.intro === undefined) throw Error('Missing loading timestamp');
    expect(clock.intro - clock.mounted, 'reduced progress phase is still unskippable').toBeGreaterThanOrEqual(2_400);
    const introAt = Date.now();
    const animations = await page.evaluate(() => ({
      hero: getComputedStyle(document.querySelector('.loading-hero') as Element).animationName,
      card: getComputedStyle(document.querySelector('.loading-card') as Element).animationName,
    }));
    expect(animations.hero).toBe('loading-stage-appear');
    expect(animations.card).toBe('loading-card-fade');
    await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 3_000});
    expect(Date.now() - introAt, 'reduced entrance is short').toBeLessThan(1_200);
  });

  test('any key continues, and the loading jingle plays only after that gesture', async ({page}) => {
    test.setTimeout(35_000);
    await page.setViewportSize({width: 1280, height: 720});
    await page.addInitScript(() => {
      window.__music = [];
      const originalPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function() {
        window.__music.push(this);
        return originalPlay.call(this);
      };
    });
    await preparePage(page, 'zh');
    const loading = page.locator('.loading-screen');
    await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
    expect(await page.evaluate(() => window.__music.some(media => media.src.includes('/audio/music/_loading/'))))
      .toBe(false);
    await page.keyboard.press('KeyZ');
    await expect(page.getByTestId('start-menu')).toBeVisible({timeout: 10_000});
    await expect.poll(() => page.evaluate(() =>
      window.__music.some(media => media.src.includes('/audio/music/_loading/')))).toBe(true);
  });

  for (const skin of ['comic', 'vintage'] as const) {
    test(`cover artwork is mirrored left-right (${skin})`, async ({page}) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width: 1280, height: 720});
      await preparePage(page, 'zh', '?seed=110&speed=instant', skin);
      await enterStart(page, 'zh');
      const state = await page.evaluate(() => {
        const scaleX = (selector: string) => {
          const element = document.querySelector<HTMLElement>(selector);
          if (!element) return null;
          const transform = getComputedStyle(element).transform;
          if (transform === 'none') return 1;
          return new DOMMatrixReadOnly(transform).a;
        };
        return {
          art: scaleX('.start-wallpaper__image'),
          opening: scaleX('.start-wallpaper__opening'),
          menu: scaleX('.start-menu'),
          title: scaleX('.start-menu__brand h1'),
        };
      });
      expect(state.art, 'wallpaper art is mirrored').toBeLessThan(0);
      expect(state.opening, 'cover overlay is mirrored').toBeLessThan(0);
      expect(state.menu, 'menu controls are not mirrored').toBe(1);
      expect(state.title, 'menu text is not mirrored').toBe(1);
      await page.screenshot({path: `evidence/screens/T-033/start-${skin}.png`});
    });
  }

  test('start-page status shows radio mode, station, slow track and the SFX switch', async ({page}) => {
    test.setTimeout(40_000);
    await page.setViewportSize({width: 1280, height: 720});
    await page.addInitScript(() => {
      window.__sfxFetch = 0;
      window.__music = [];
      const originalFetch = window.fetch;
      window.fetch = function(input: RequestInfo | URL, init?: RequestInit) {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('/audio/sfx/')) window.__sfxFetch += 1;
        return originalFetch.call(window, input, init);
      };
      const originalPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function() {
        window.__music.push(this);
        return originalPlay.call(this);
      };
    });
    await preparePage(page, 'zh');
    await enterStart(page, 'zh');

    const status = page.getByTestId('radio-status');
    await expect(status).toBeVisible();
    await expect(page.getByTestId('radio-mode')).toHaveText('电台 · 随机');
    const stationName = (await page.getByTestId('radio-station').innerText()).trim();
    const trackTitle = await page.getByTestId('radio-station').getAttribute('title');
    const station = manifest.stations.find(candidate => candidate.name === stationName);
    expect(station, `station ${stationName}`).toBeTruthy();
    const track = station!.tracks.find(candidate => candidate.title === trackTitle);
    expect(track, `track ${trackTitle}`).toBeTruthy();
    expect(track!.bpm, 'menu random starts on a slow track').toBeLessThanOrEqual(100);

    const sfx = page.getByTestId('sfx-switch');
    await expect(sfx).toHaveAttribute('aria-pressed', 'true');
    await expect(sfx).toContainText('音效 开');
    const musicPlaying = () => page.evaluate(() => window.__music.some(media =>
      media.src.includes('/audio/music/') && !media.src.includes('/audio/music/_loading/') && !media.paused));
    await expect.poll(musicPlaying).toBe(true);

    await sfx.click();
    await expect(sfx).toHaveAttribute('aria-pressed', 'false');
    await expect(sfx).toContainText('音效 关');

    await page.getByRole('button', {name: '设置', exact: true}).click();
    const panel = page.locator('.audio-panel[aria-label="设置"]');
    await openDetails(panel, /声音与电台/);
    await expect(panel.getByRole('checkbox', {name: '音效', exact: true})).not.toBeChecked();
    await page.getByRole('button', {name: '设置', exact: true}).click();

    await page.waitForTimeout(600);
    await page.evaluate(() => { window.__sfxFetch = 0; });
    await page.getByRole('button', {name: /^3 人$/}).hover();
    await page.getByRole('button', {name: /^3 人$/}).click();
    await page.getByRole('button', {name: '慢', exact: true}).click();
    await page.getByRole('button', {name: 'English', exact: true}).hover();
    await page.getByRole('button', {name: 'English', exact: true}).click();
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => window.__sfxFetch), 'SFX clips are not requested while off').toBe(0);
    await expect.poll(musicPlaying, {message: 'music keeps playing with effects off'}).toBe(true);
  });
});

test.describe('T-020a start screen layout', () => {
  for (const viewport of viewports) {
    for (const locale of ['zh', 'en'] as const) {
      for (const skin of ['comic', 'vintage'] as const) {
        test(`G-12/G-13 ${locale} ${skin} ${viewport.name} has no viewport overflow`, async ({page}) => {
          test.setTimeout(35_000);
          await page.setViewportSize(viewport);
          await preparePage(page, locale, '?seed=110&speed=instant', skin);
          await enterStart(page, locale);

          await expect(page.locator('html')).toHaveAttribute('data-skin', skin);
          await expect(page.getByRole('button', {name: locale === 'zh' ? '开始对局' : 'Start Game', exact: false})).toBeInViewport();
          const menuWallpaper = await wallpaperState(page);
          expect(menuWallpaper.mainImage, 'start page uses one of the new random key backgrounds').toMatch(
            new RegExp(`/backgrounds/key/${skin}-[1345]\\.webp`));
          await assertViewportFits(page, viewport.width, viewport.height);
          await assertStartLayout(page, viewport.width, viewport.height, skin);
          await page.screenshot({path: `evidence/screens/T-033/start-layout-${locale}-${skin}-${viewport.name}.png`});

          if (locale === 'en') {
            const visibleCopy = await page.locator('.start-menu').evaluate(node => {
              const copy = node.cloneNode(true) as HTMLElement;
              copy.querySelector('.start-menu__language')?.remove();
              return copy.textContent ?? '';
            });
            expect(visibleCopy).not.toMatch(/[\u3400-\u9fff]/);
          }
        });
      }
    }
  }
});

test('G-13 English result page keeps the result actions and title localized', async ({page}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({width: 1280, height: 800});
  await preparePage(page, 'en', '?seed=110&speed=instant&autoplay=1');
  await enterStart(page, 'en');
  await page.getByRole('button', {name: 'Start Game', exact: false}).click();
  await expect(page.getByTestId('result-seed')).toHaveText('110', {timeout: 90_000});
  await expect(page.getByRole('button', {name: 'Play Again', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Main Menu', exact: true})).toBeVisible();
  await expect(page.locator('.end-sheet')).not.toContainText(/\p{Script=Han}/u);
  await page.screenshot({path: 'evidence/screens/T-033/result-en.png'});
});

test('G-13 language choice, background settings and reduced motion persist after reload', async ({page}) => {
  test.setTimeout(45_000);
  await page.setViewportSize({width: 1280, height: 800});
  await preparePage(page, 'zh');
  await enterStart(page, 'zh');

  await page.getByRole('button', {name: 'English', exact: true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const settingsButton = page.getByRole('button', {name: 'Settings', exact: true});
  await settingsButton.click();
  const panel = page.locator('.audio-panel[aria-label="Settings"]');
  await expect(panel).toBeVisible();
  await openDetails(panel, 'Display');
  await panel.getByRole('button', {name: 'Shanghai Vintage', exact: true}).click();
  const pace = panel.getByRole('combobox', {name: 'Pace', exact: true});
  const menuImage = panel.getByRole('combobox', {name: 'Menu Image', exact: true});
  await pace.selectOption('fast');
  await panel.getByLabel('Reduce motion').check();
  await panel.getByRole('combobox', {name: 'Menu Background', exact: true}).selectOption('fixed');
  await menuImage.first().selectOption({index: 1});
  const settingsText = await panel.evaluate(element => {
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelector('option[lang="zh"]')?.remove();
    return copy.textContent;
  });
  expect(settingsText).not.toMatch(/\p{Script=Han}/u);
  await page.screenshot({path: 'evidence/screens/T-033/settings-en.png'});
  await settingsButton.click();

  await page.reload();
  await enterStart(page, 'en');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'vintage');
  await settingsButton.click();
  const reloadedPanel = page.locator('.audio-panel[aria-label="Settings"]');
  await openDetails(reloadedPanel, 'Display');
  await expect(reloadedPanel.getByRole('combobox', {name: 'Pace', exact: true})).toHaveValue('fast');
  await expect(reloadedPanel.getByLabel('Reduce motion')).toBeChecked();
  await expect(reloadedPanel.getByRole('combobox', {name: 'Menu Background', exact: true})).toHaveValue('fixed');
  await expect(reloadedPanel.getByRole('combobox', {name: 'Menu Image', exact: true})).not.toHaveValue('solid');
});

test('G-15 click-to-start unlocks the radio and the English pause menu is readable', async ({page}) => {
  test.setTimeout(45_000);
  await page.setViewportSize({width: 1280, height: 800});
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('nomercy.locale', 'en');
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      const radio = this.src.includes('/audio/music/') && !this.src.includes('/audio/music/_loading/');
      const result = play.call(this);
      if (radio) void result.then(() => { document.documentElement.dataset.radioStarted = 'yes'; });
      return result;
    };
  });
  await page.goto('/?seed=110&speed=instant');
  const radioRequest = page.waitForRequest(request =>
    request.url().includes('/audio/music/') && !request.url().includes('/audio/music/_loading/'), {timeout: 20_000});
  await enterStart(page, 'en');
  await radioRequest;
  await expect.poll(() => page.locator('html').getAttribute('data-radio-started')).toBe('yes');

  await page.getByRole('button', {name: 'Start Game', exact: false}).click();
  await expect(page.locator('.table-page')).toBeVisible({timeout: 10_000});
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  const pause = page.getByRole('dialog', {name: 'Pause Menu'});
  await expect(pause).toContainText('Game Paused');
  await expect(pause).toContainText('Quick Rules');
  await expect(pause).not.toContainText(/\p{Script=Han}/u);
  await page.screenshot({path: 'evidence/screens/T-033/pause-en.png'});
});
