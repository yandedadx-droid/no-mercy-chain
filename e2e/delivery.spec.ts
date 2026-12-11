import { logCount, observeLog } from './observed-log';
import { expect, openDetails, openMenu, test } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type:'json'};

test.beforeEach(async ({page}) => observeLog(page));

for (const players of [3, 4, 6]) {
  test(`G-01 菜单开 ${players} 人局，每人十张牌和一枚硬币`, async ({page}) => {
    await openMenu(page, '/?seed=100&speed=instant');

    await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await page.getByRole('button', {name: players + ' 人', exact: true}).click();
    await page.getByRole('button', {name: '开始对局'}).click();
    const facts = page.locator('.opponent .seat-facts');
    await expect(facts).toHaveCount(players - 1);
    for (const fact of await facts.all()) {
      await expect(fact.locator('span').first()).toHaveText('10 张');
      await expect(fact.locator('span').last()).toHaveText('1');
    }
    await expect(page.locator('.hand-title')).toContainText('10 张 · 硬币 1');
    await expect(page.getByTestId('hand').getByRole('button')).toHaveCount(10);
    await expect(page.locator('.kill strong')).toHaveText('20');
  });
}

test('G-10 灰牌说明不匹配的原因，悬停无效牌提示后仍能打出合法牌', async ({page}) => {
  await openMenu(page, '/?seed=100&speed=instant');
  await page.getByRole('button', {name: '开始对局'}).click();
  const decision = page.locator('.decision[data-request="play"]');
  await expect(decision).toBeVisible();
  const hand = page.getByTestId('hand');
  const illegal = hand.locator('button[data-legal="false"]').first();
  await illegal.hover();
  const detail = page.getByRole('dialog', {name: /详情$/});
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('需要同色、同数字或同符号');
  await expect(detail).toContainText('现在不能出牌');

  await illegal.click();
  await expect(illegal).toHaveAttribute('data-shake','true');
  await expect(detail).toHaveCount(0);
  await expect(hand.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByRole('button', {name: '确认出牌'})).toHaveCount(0);
  await hand.getByRole('button', {name: '红 5', exact: true}).click();
  await expect.poll(() => logCount(page,'你 打出 红 5',false)).toBeGreaterThan(0);
});

test('G-14 连续重开三次后只有一个对局、一个节拍计时器及一个牌桌订阅', async ({page}) => {
  await openMenu(page, '/?debug=1&autoplay=1&speed=instant&seed=7');

  await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  const counts = () => page.evaluate(() => window.gameResourceCounts?.());
  const openPause = page.getByRole('button', {name: '暂停', exact: true});
  await page.getByRole('button', {name: '开始对局'}).click();
  for (let deal = 0; deal <= 3; deal++) {
    if (deal > 0) {
      await openPause.click();
      await page.getByRole('button', {name: '重新开始'}).click();
    }
    await expect.poll(counts).toEqual({games: 1, timers: 1, subscribers: 1});
    await expect(page.locator('.table-page')).toHaveCount(1);
    await expect(page.getByTestId('events').getByRole('listitem')).toHaveCount(0);
  }
  await openPause.click();
  await page.getByRole('button', {name: '返回菜单'}).click();
  await expect.poll(counts).toEqual({games: 0, timers: 0, subscribers: 0});
});

test('G-12 跟随皮肤切换后发出 Glass 音效请求', async ({page}) => {
  await openMenu(page, '/?seed=100&speed=instant');
  await page.getByRole('button', {name: '音频', exact: true}).click();
  await expect(page.getByLabel('音效包')).toHaveValue('auto');
  await expect(page.getByRole('combobox', {name:'电台', exact:true}).locator('option')).toHaveCount(manifest.stations.length);
  await page.getByRole('button', {name: '音频', exact: true}).click();
  const sound = page.waitForResponse(response =>
    new URL(response.url()).pathname.endsWith('/sfx/glass/card.play.m4a'));
  await openDetails(page, '高级');
  await page.getByRole('combobox', {name:'皮肤', exact:true}).selectOption('vintage');
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'vintage');
  await page.getByRole('button', {name: '开始对局'}).click();
  expect((await sound).ok()).toBe(true);
});
