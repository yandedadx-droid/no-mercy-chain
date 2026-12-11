import { expect, openMenu, reloadMenu, test, type Page } from './fixtures';

async function freezeClock(page: Page) {

  await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
}

async function start(page: Page, seed: number) {
  await openMenu(page, '/?autoplay=1&speed=medium&seed=' + seed);
  await freezeClock(page);
  await page.getByRole('button', {name:'开始对局'}).click();
}

async function reach(page: Page, type: string) {
  const layer = page.locator('[data-effect="' + type + '"]');

  for (let i = 0; i < 600 && !await layer.count(); i++) await page.clock.runFor(150);
  await expect(layer).toHaveCount(1);
  return layer;
}

test('G-11 连锁传递与总数同时可见，手牌和决策保留', async ({page}) => {
  await start(page, 3);
  const effect = await reach(page, 'chainPassed');
  await expect(effect.locator('.fx-beam')).toBeVisible();
  await expect(page.locator('.chain-count strong')).toHaveText('+6');
  await expect(page.locator('.controls .decision')).toBeInViewport();
  await expect(page.getByTestId('hand')).toBeInViewport();
  await expect(effect).toHaveCSS('pointer-events','none');
});

test('G-11 / RV-007 跳过斩杀演出，出局后清除连锁角标', async ({page}) => {
  await start(page, 110);
  const kill = await reach(page, 'killMoment');
  await kill.getByRole('button', {name:'跳过演出'}).click();

  await expect(kill).toHaveCount(0);
  const dead = page.locator('.opponent[data-out="true"], .hand-title[data-out="true"]');
  await expect(dead).toHaveCount(1);
  await expect(dead.locator('.hit-badge')).toHaveCount(0);
  await reach(page, 'chainEnded');
  await expect(page.locator('.hit-badge, .source-badge')).toHaveCount(0);
});

test('G-11 静音状态刷新保持', async ({page}) => {
  await start(page, 7);
  const settings = page.getByRole('button',{name:'设置'});
  await settings.click();
  const mute = page.getByRole('checkbox',{name:'静音'});
  await expect(mute).not.toBeChecked();
  await mute.click();

  await page.clock.resume();
  await reloadMenu(page);
  await page.clock.pauseAt(new Date('2026-01-01T00:02:00Z'));
  await page.getByRole('button', {name:'开始对局'}).click();
  await settings.click();
  await expect(mute).toBeChecked();
});

test('G-14 演出中返回菜单并以同一种子重开，清理旧节点与等待', async ({page}) => {
  await start(page, 3);

  const timers = await page.evaluateHandle(() => {
    const browser: Window = window;
    const pending = new Map<number, number>();
    const schedule = browser.setTimeout.bind(window);
    const cancel = browser.clearTimeout.bind(window);
    browser.setTimeout = (callback, ms = 0, ...args) => {
      if (typeof callback !== 'function') return schedule(callback, ms, ...args);
      const id = schedule(() => {
        pending.delete(id);
        callback(...args);
      }, ms);
      pending.set(id, ms);
      return id;
    };
    browser.clearTimeout = id => {
      if (id !== undefined) pending.delete(id);
      cancel(id);
    };
    return pending;
  });
  const flight = await reach(page, 'cardPlayed');
  const duration = await flight.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--duration')));

  const pendingFlights = () => timers.evaluate((map, ms) =>
    [...map.values()].filter(value => value >= ms && value <= ms + 250).length, duration);
  await expect.poll(pendingFlights).toBe(2);
  await page.getByRole('button', {name:'暂停',exact:true}).click();
  await page.getByRole('button', {name:'返回菜单'}).click();
  await expect(page.locator('.fx-layer')).toHaveCount(0);
  expect(await pendingFlights()).toBe(0);
  await page.getByRole('button', {name:'极速',exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  await page.clock.runFor(2000);
  await expect(page.locator('.fx-layer')).toHaveCount(0);
  await expect(page.getByTestId('result-seed')).toHaveText('3');
});
