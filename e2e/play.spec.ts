import { logCount, observeLog } from './observed-log';
import { expect, openMenu, test, type Page } from './fixtures';

test.beforeEach(async ({page}) => observeLog(page));

function capture(page: Page, name: string) {
  return page.screenshot({ path: 'evidence/screens/T-006/' + name + '.png', fullPage: true });
}

async function waitForPlay(page: Page) {
  const legal = page.locator('.controls:has(.decision[data-request="play"])').getByTestId('hand').locator('[data-legal="true"]').first();
  const take = page.locator('.decision[data-request="respond"] .responses [data-option-key="take"]').first();

  await expect(legal.or(take).first()).toBeVisible({timeout: 30_000});
  while (!await legal.isVisible()) {
    await take.click();
    await expect(legal.or(take).first()).toBeVisible({timeout: 30_000});
  }
  return legal;
}

for (const viewport of [{width: 1280, height: 800}, {width: 1920, height: 1080}]) {
  test('G-10 鼠标出牌与桌面布局 ' + viewport.width, async ({page}) => {
    await page.setViewportSize(viewport);
    await openMenu(page, '/?seed=7');
    await capture(page, viewport.width + '-01-menu');
    await page.getByRole('button', {name: '开始对局'}).click();
    const hand = page.getByTestId('hand');
    await expect(hand.getByRole('button')).toHaveCount(10);
    await capture(page, viewport.width + '-02-dealt');
    await waitForPlay(page);

    const legal = page.locator('.hand-card[data-legal="true"][aria-label^="红"], .hand-card[data-legal="true"][aria-label^="绿"], .hand-card[data-legal="true"][aria-label^="黄"], .hand-card[data-legal="true"][aria-label^="蓝"]').first();
    await expect(legal).toBeEnabled({timeout: 30_000});
    const name = await legal.getAttribute('aria-label');
    await capture(page, viewport.width + '-03-before-play');
    await legal.click();
    await expect.poll(() => logCount(page,'你 打出 ' + name,false)).toBeGreaterThan(0);
    await capture(page, viewport.width + '-04-played');

    await expect.poll(() => page.evaluate(() => {
      const arena = document.querySelector('.arena')?.getBoundingClientRect();
      const controls = document.querySelector('.controls')?.getBoundingClientRect();
      const hand = document.querySelector('[data-testid="hand"]')?.getBoundingClientRect();
      if (!arena?.height || !controls?.height || !hand?.height) return null;
      return {
        tableAboveControls:arena.bottom < controls.top,
        wholeHandFits:hand.bottom <= innerHeight,
        widthFits:document.documentElement.scrollWidth <= innerWidth,
      };
    })).toEqual({tableAboveControls:true, wholeHandFits:true, widthFits:true});
  });
}

test('G-08 / G-14 自动对局、再来一局和返回菜单', async ({page}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({width: 1280, height: 800});
  await openMenu(page, '/?seed=7&autoplay=1&speed=instant');
  await page.getByRole('button', {name: '开始对局'}).click();
  await expect(page.getByTestId('result-seed')).toHaveText('7', {timeout: 30_000});
  await capture(page, '05-result');

  await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await page.getByRole('button', {name: '再来一局'}).click();
  await expect(page.getByTestId('turn')).toHaveText('回合 1 / 120');
  await expect(page.getByTestId('hand').getByRole('button')).toHaveCount(10);
  await expect(page.getByTestId('events').getByRole('listitem')).toHaveCount(0);
  await capture(page, '06-replay');
  await page.clock.resume();
  const replaySeed = page.getByTestId('result-seed');
  await expect(replaySeed).toBeVisible({timeout: 30_000});
  await expect(replaySeed).not.toHaveText('7');
  await page.getByRole('button', {name: '返回菜单'}).click();
  await expect(page.getByLabel('种子')).not.toHaveValue('7');
  await capture(page, '07-return-menu');
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
  await page.getByRole('button', {name: '开始对局'}).click();
  await expect(page.getByTestId('hand').getByRole('button')).toHaveCount(10);
  await capture(page, '08-new-deal');
  await page.clock.resume();
  await expect(page.getByTestId('result-seed')).toBeVisible({timeout: 30_000});
  await capture(page, '09-new-result');
});

test('G-10 黑牌带牌与单出选色', async ({page}) => {
  for (const carried of [true, false]) {
    await openMenu(page, '/?seed=7&bots=random&speed=instant');
    await page.getByRole('button', {name: '开始对局'}).click();
    const hand = page.getByTestId('hand');
    await waitForPlay(page);
    const black = hand.getByRole('button', {name: '弹反 +8', exact: true});
    await expect(black).toBeEnabled();
    if (carried) {
      await black.click();
      const blackId = await black.getAttribute('data-card-id');
      expect(blackId).toBeTruthy();
      await expect(page.locator('.decision[data-carry-main]')).toHaveAttribute('data-carry-main', blackId!);
      await hand.getByRole('button', {name: '黄 6', exact: true}).click();
    } else {
      await black.click();
      await expect(page.locator('.decision[data-carry-main]')).toBeVisible();
      await black.click();
    }
    if (carried) {
      await expect.poll(() => logCount(page,'你 打出 弹反 +8，带 黄 6',false)).toBeGreaterThan(0);
      await capture(page, '10-black-carry');
    } else {
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('button')).toHaveCount(4);
      await capture(page, '11-color');
      await dialog.getByRole('button', {name: '蓝色'}).click();
      await expect.poll(() => logCount(page,'你 指定蓝色',false)).toBeGreaterThan(0);
      await capture(page, '12-color-chosen');
    }
  }
});

test('G-10 六人桌连锁、斩杀线与手牌同时可见', async ({page}) => {

  test.setTimeout(120_000);
  await page.setViewportSize({width: 1280, height: 800});

  await openMenu(page, '/?seed=183&autoplay=1&bots=random');
  await page.getByRole('button', {name: '6 人'}).click();
  await page.getByRole('button', {name: '慢', exact: true}).click();
  await page.getByRole('button', {name: '开始对局'}).click();
  await expect(page.locator('.opponent')).toHaveCount(5);
  await expect(page.locator('.chain')).toBeVisible({timeout: 90_000});
  await page.getByRole('button', {name: '暂停'}).click();
  const panel = page.locator('.arena [aria-label="当前连锁"]');
  await expect(panel).toBeInViewport();
  await expect(panel.locator('.chain-count strong')).toHaveText('+4');
  expect(await panel.locator('.chain-count strong').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(56);

  const bounds = await panel.boundingBox();
  const polygon = (await page.locator('.polygon-table').boundingBox())!;
  const piles = page.locator('.piles figure');
  const draw = (await piles.first().boundingBox())!;
  const discard = (await piles.last().boundingBox())!;
  expect(draw.x + draw.width).toBeLessThanOrEqual(polygon.x + 1);
  expect(discard.x + discard.width).toBeLessThanOrEqual(polygon.x + 1);
  expect(bounds!.x).toBeGreaterThanOrEqual(polygon.x - 1);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(polygon.x + polygon.width + 1);
  await expect(page.locator('.hand-title[data-target="true"]').getByText('受击', {exact: true})).toBeVisible();
  await expect.poll(() => logCount(page,'Robot 1 发起连锁（+4）')).toBeGreaterThan(0);
  await expect(page.locator('.kill')).toBeInViewport();
  await expect(page.getByTestId('hand')).toBeInViewport();
  await capture(page, '13-six-seats-chain');
});

test('RV-003 / RV-004 连锁传给人类后显示受击、闪保护和具名日志', async ({page}) => {
  await page.clock.install();
  await openMenu(page, '/?seed=927&bots=random');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 200)));
  await page.getByRole('button', {name: '开始对局'}).click();
  const firstTarget = page.locator('.opponent[data-target="true"]').filter({hasText: 'Robot 3'});
  const badge = firstTarget.getByText('受击', {exact:true});
  await expect.poll(async () => {
    await page.clock.runFor(100);
    return badge.isVisible();
  }, {intervals:[0]}).toBe(true);

  await expect(firstTarget).toHaveCSS('box-shadow', /0px 0px 0px 2px/);
  await page.clock.resume();

  await expect(page.locator('.decision').getByRole('button', {name: /^接下/})).toBeVisible({timeout:20_000});
  const panel = page.locator('.arena').getByRole('region', {name: '当前连锁'});
  await expect(panel).toContainText('发起：Robot 2 · 交给：Robot 3 → 受击：你');
  await expect(panel).toContainText('已锁');
  await expect(page.getByRole('heading', {name: '你被连锁打中！'})).toBeVisible();
  await expect(page.locator('.receipt')).toHaveText('接下实收 8，达不到斩杀线 / 斩杀线 20');
  await expect(page.locator('.hand-title .hit-badge')).toBeVisible();
  await expect(page.locator('.opponent').filter({hasText: 'Robot 2'}).getByText('发起', {exact: true})).toBeVisible();
  await expect(page.locator('.opponent').filter({hasText: 'Robot 3'}).locator('.shield-badge')).toBeVisible();
  await expect.poll(() => logCount(page,'Robot 3 把连锁传给你（+8）')).toBeGreaterThan(0);
  await capture(page, '14-chain-response');
  await page.locator('.decision').getByRole('button', {name: /^接下/}).click();
  await expect.poll(() => logCount(page,'你 接下 8 张')).toBeGreaterThan(0);
});

test('G-04 标准 AI 自动局显示出局顺序、具名记录和下降后的斩杀线', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await page.addInitScript(() => localStorage.setItem('nomercy.audio.settings',JSON.stringify({muted:true})));
  await page.clock.install();
  await openMenu(page, '/?seed=3&autoplay=1&speed=fast');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 200)));
  await page.getByRole('button', {name: '开始对局'}).click();
  const line = page.locator('.kill strong');
  await expect(line).toHaveText('20');
  await expect(page.locator('aside .coin-pools')).toContainText('公共区 0 枚');
  await expect(page.locator('aside .coin-pools')).toContainText('邪恶奖池 0 枚');
  const out = page.locator('.opponent[data-out="true"]').filter({hasText: 'Robot 2'});
  await expect.poll(async () => {
    await page.clock.fastForward(250);
    return (await out.getByText('第 1 位出局', {exact:true}).isVisible()) && await line.textContent() === '15';
  },{timeout:20_000,intervals:[0]}).toBe(true);
  await page.getByRole('button', {name: '暂停', exact: true}).click();
  await expect(out).toHaveCSS('filter', 'grayscale(1)');

  await expect.poll(()=>logCount(page,'Robot 2 出局，最后加码者为Robot 3')).toBe(1);
  await expect.poll(()=>logCount(page,'Robot 2 出局后，牌桌斩杀线从 20 降至 15')).toBe(1);
  await capture(page, '15-eliminated');
});

test('RULEBOOK §3 菜单按种子选先手，暂停重开与结果重玩轮换先手', async ({page}) => {
  test.setTimeout(60_000);
  await openMenu(page, '/?seed=7&autoplay=1&speed=instant');

  await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await page.getByRole('button',{name:'3 人', exact:true}).click();
  await page.getByRole('button',{name:'开始对局'}).click();
  const log = page.locator('.board-grid > aside');
  await expect(log.getByText('先手：Robot 1', {exact:true})).toBeVisible();

  await page.getByRole('button',{name:'暂停', exact:true}).click();
  await page.getByRole('button',{name:'重新开始'}).click();
  await expect(log.getByText('先手：Robot 2', {exact:true})).toBeVisible();
  await page.clock.resume();
  await expect(page.locator('.end-sheet').getByText('先手：Robot 2', {exact:true})).toBeVisible({timeout:30_000});

  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
  await page.getByRole('button',{name:'再来一局'}).click();
  await expect(log.getByText('先手：你', {exact:true})).toBeVisible();
  await page.getByRole('button',{name:'暂停', exact:true}).click();
  await page.getByRole('button',{name:'返回菜单'}).click();

  await page.locator('.start-menu__advanced').locator('summary').click();
  await page.getByLabel('种子').fill('2');
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(log.getByText('先手：Robot 2', {exact:true})).toBeVisible();
});
