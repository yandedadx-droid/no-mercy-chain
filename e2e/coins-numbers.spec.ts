import { logCount, observeLog } from './observed-log';
import { expect, openMenu, test, type Page } from './fixtures';

test.beforeEach(async ({page}) => observeLog(page));

test.use({viewport: {width: 1280, height: 800}});

async function start(page: Page, seed: number) {
  await openMenu(page, '/?speed=instant&seed=' + seed);
  await page.getByRole('button', {name: '开始对局'}).click();
}

async function capture(page: Page, name: string) {
  await expectFitsPage(page);
  return page.screenshot({path: 'evidence/screens/T-012/fix1-' + name + '.png', fullPage: true});
}

async function expectFitsPage(page: Page) {

  await expect.poll(() => page.evaluate(() => {
    const hand = document.querySelector<HTMLElement>('[data-testid="hand"]');
    if (!hand) return false;
    const rect = hand.getBoundingClientRect();
    return document.documentElement.scrollHeight <= 800 && rect.height > 0
      && rect.top >= 0 && rect.bottom <= 800.5;
  }), {timeout: 5_000}).toBe(true);
}

function take(page: Page) {
  return page.locator('.responses button').filter({hasText: '接下'}).click();
}

async function play(page: Page, card: string, carry?: string) {
  const hand = page.getByTestId('hand');
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
  await expect(hand.getByRole('button', {name: card, exact: true}).first()).toBeEnabled({timeout: 30_000});
  await hand.getByRole('button', {name: card, exact: true}).first().click();
  if (carry) {
    await expect(page.locator('.decision')).toHaveAttribute('data-carry-main');
    await expect(hand.getByRole('button', {name: carry, exact: true}).first()).toBeEnabled({timeout: 30_000});
    await hand.getByRole('button', {name: carry, exact: true}).first().click();
  }
}

test('R-25 在连锁中仁慈重摸十张，硬币进公共区', async ({page}) => {
  await start(page, 37);
  await take(page);
  const hand = page.getByTestId('hand').getByRole('button');
  await expect(hand).toHaveCount(14);
  await page.locator('.decision[data-request="respond"]').waitFor();
  await page.getByRole('button', {name: '仁慈', exact: true}).click();
  await expect(hand).toHaveCount(10);
  await expect(page.locator('.coin-pools')).toContainText('公共区 1 枚');
  await expect(page.locator('.responses')).toBeVisible();
  await capture(page, 'mercy');
});

test('R-20/R-22/R-26 押注决斗、必扣与比法切换，死亡之眼点选五张并排序', async ({page}) => {
  await start(page, 100);
  await play(page, '红 5');
  await play(page, '死亡之眼', '蓝 0');
  await expect(page.getByRole('button', {name: '发动决斗'})).toBeVisible();
  await page.getByRole('button', {name: '邪恶押注', exact: true}).click();
  await expect(page.locator('.hand-title')).toContainText('已押注');
  await expect(page.locator('[data-request="confirm"]')).toBeVisible();
  await capture(page, 'bet-confirm');
  await page.getByRole('button', {name: '发动决斗'}).click();
  await expect(page.locator('[data-request="target"]')).toBeVisible();
  await capture(page, 'duel-target');
  await page.getByRole('button', {name: 'Robot 1（座位 2）'}).click();
  const pick = page.locator('[data-request="duelPick"]');
  await expect(pick).toContainText('扣一张彩色数字牌（有就必须扣）');
  const commit = pick.getByRole('button', {name:'确认扣牌'});
  await expect(commit).toBeDisabled();
  await page.getByTestId('hand').locator('button.hand-card[data-legal="true"]').first().click();
  await expect(commit).toBeEnabled();
  await capture(page, 'duel-pick');
  await commit.click();
  const mode = page.locator('[data-reaction="duelMode"]');
  await expect(mode).toContainText('当前比大');
  await expect(page.locator('.duel')).toContainText('你 · 已扣牌');
  await mode.getByRole('button', {name: '红 反'}).click();
  await expect.poll(() => logCount(page,'你 出反，改为比小',false)).toBeGreaterThan(0);
  await expect(mode.getByRole('button', {name: '红 反'})).toHaveCount(0);
  await capture(page, 'duel-mode');
  await mode.getByRole('button', {name: '不出'}).click();
  await expect(page.locator('.duel')).toContainText('罚摸 10 张');
  await expect(page.locator('.hand-title')).not.toContainText('已押注');
  await expect(page.locator('.coin-pools')).toContainText('邪恶奖池 1 枚');
  const selection = page.locator('[data-request="selectCards"]');
  await expect(selection).toContainText('选择放回牌堆顶的 5 张牌');
  await capture(page, 'duel-result');

  const hand = page.getByTestId('hand').getByRole('button');
  await expect(hand).toHaveCount(20);
  const confirmSelection = selection.getByRole('button', {name:'确认选择'});
  await expect(confirmSelection).toBeDisabled();
  for (let i = 0; i < 5; i++) await hand.nth(i).click();
  await hand.nth(1).click();
  await expect(confirmSelection).toBeDisabled();
  await expect(hand.nth(2).locator('.pick-index')).toHaveText('2');
  await hand.nth(1).click();
  await expect(hand.nth(1).locator('.pick-index')).toHaveText('5');
  await capture(page, 'death-eye-select');
  await confirmSelection.click();

  const order = page.locator('[data-request="orderCards"]');
  await expect(order).toContainText('第 1 张在牌堆最上面');
  const reserved = order.getByRole('group', {name:'待选牌'}).getByRole('button');
  await expect(reserved).toHaveCount(5);
  await reserved.first().click();
  await order.getByRole('button', {name:'重选'}).click();
  await expect(order.getByRole('button', {name:'确认顺序'})).toBeDisabled();
  const returned: (string|null)[] = [];
  for (let i = 4; i >= 0; i--) {
    returned.push(await reserved.nth(i).getAttribute('aria-label'));
    await reserved.nth(i).click();
    await expect(reserved.nth(i).locator('.pick-index')).toHaveText(String(5 - i));
  }
  await capture(page, 'death-eye-order');
  await order.getByRole('button', {name:'确认顺序'}).click();
  await expect.poll(() => logCount(page,'从牌堆顶向下放回' + returned.join('、'),false)).toBeGreaterThan(0);
});

test('RV-009 三十张扇形手牌逐张命中并选中最后一张', async ({page}) => {
  await start(page, 37);
  await take(page);
  await expect(page.getByTestId('hand').getByRole('button')).toHaveCount(14);
  await take(page);
  const hand = page.getByTestId('hand');
  const cards = hand.getByRole('button');
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
  await expect.poll(async () => page.evaluate(() => {
    const hand = document.querySelector('[data-testid="hand"]');
    const buttons = [...(hand?.querySelectorAll('button.hand-card') ?? [])];
    if (!hand?.isConnected || buttons.length !== 30) return false;

    return buttons.every(button => {
      const rect = button.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.top > 0 && rect.bottom <= innerHeight + 1 &&
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === button;
    });
  }), {timeout: 30_000}).toBe(true);
  await expect(cards).toHaveCount(30);
  await expect(cards.last()).toBeEnabled();
  expect(await hand.evaluate(el => {
    const buttons = [...el.querySelectorAll('button')];
    return buttons.every(button => {
      const rect = button.getBoundingClientRect();
      return rect.top > 0 && rect.bottom <= innerHeight + 1 &&
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === button;
    });
  })).toBe(true);
  const requestId = await page.locator('.decision').getAttribute('data-request-id');
  const last = hand.locator('.hand-card[data-legal="true"]').last();
  await last.click();
  await expect.poll(() => page.evaluate(requestId => {
    const now = document.querySelector<HTMLElement>('.decision')?.dataset.requestId;
    return now !== requestId || !!document.querySelector('.hand-card[data-selected="true"]');
  }, requestId)).toBe(true);
  await capture(page, 'hand-30');
});

test('RV-010 相同组合只显示一次，可从手牌选黑弃再选带牌', async ({page}) => {
  await start(page, 15);
  const options = page.locator('.responses button');
  await expect(options).toHaveCount(3);
  await expect(options.nth(0).locator('img')).toHaveCount(2);
  await expect(options.nth(0)).toContainText('退回，再选弃同色牌');
  await expect(options.nth(1).locator('img')).toHaveCount(1);
  await expect(options.nth(2)).toContainText('斩杀线');
  await capture(page, 'chain-options');
  const hand = page.getByTestId('hand');
  await hand.getByRole('button', {name: '黑弃', exact: true}).first().click();
  await hand.getByRole('button', {name: '黄 反', exact: true}).click();
  await expect.poll(() => logCount(page,'你 打出 黑弃，带 黄 反',false)).toBeGreaterThan(0);
});

test('R-22 受挑战时可选择弹反', async ({page}) => {
  await start(page, 656);
  await take(page);
  const response = page.locator('[data-reaction="duelChallenge"]');
  await expect(response).toBeVisible();
  await capture(page, 'duel-challenge');
  const counter = response.getByRole('button', {name: '弹反 +4'});
  await expect(counter).toHaveCount(1);
  await expect(counter.locator('img')).toHaveCount(1);
  await expect(counter).toContainText('取消决斗');
  const copies = page.getByTestId('hand').getByRole('button', {name:'弹反 +4', exact:true});
  await expect(copies).toHaveCount(2);
  await copies.last().click();
  await expect.poll(() => logCount(page,/你 用弹反.*取消决斗/)).toBeGreaterThan(0);
});

test('R-23 接受换位后跟随新座位的手牌', async ({page}) => {
  await start(page, 305);
  await play(page, '蓝 4');
  await take(page);
  const response = page.locator('[data-reaction="swap"]');
  await expect(response).toBeVisible();
  await capture(page, 'swap-response');
  await response.getByRole('button', {name: '不出'}).click();
  await expect(page.locator('.swap-notice')).toContainText('你已换至座位 3');
  await capture(page, 'swap-done');
});

test('R-24 大洗牌投票可出反切换否决', async ({page}) => {
  await start(page, 37);
  await take(page);
  await expect(page.getByTestId('hand').getByRole('button')).toHaveCount(14);
  await take(page);
  await play(page, '绿 彩色弃牌');
  const vote = page.locator('[data-reaction="shuffle"]');
  await expect(vote).toBeVisible();
  await capture(page, 'shuffle-vote');
  const counter = vote.getByRole('button', {name:'红 反'});
  await expect(counter).toHaveCount(1);
  await expect(counter.locator('img')).toHaveCount(1);
  await expect(counter).toContainText('否决');
  await counter.click();
  await expect.poll(() => logCount(page,/你.*否决/)).toBeGreaterThan(0);
});

test('R-21/R-23 发动换位并指定对手', async ({page}) => {
  await start(page, 23);
  await take(page);
  await play(page, '黑 +10', '黄 7');
  const activate = page.getByRole('button', {name: '发动换位', exact: true});
  await expect(activate).toBeVisible();
  await capture(page, 'swap-confirm');
  await activate.click();
  const targets = page.locator('[data-request="target"]');
  await expect(targets).toBeVisible();
  await capture(page, 'swap-target');
  await targets.getByRole('button').first().click();
  await expect.poll(() => logCount(page,/你.*换位/)).toBeGreaterThan(0);
});

test('R-21/R-24 黑牌带 10 可放弃发动', async ({page}) => {
  await start(page, 52);
  await take(page);
  await play(page, '弹反 +8', '黄 10');
  await expect(page.getByRole('button', {name: '发动大洗牌', exact: true})).toBeVisible();
  await capture(page, 'shuffle-confirm');
  await page.getByRole('button', {name: '不发动', exact: true}).click();
  await expect(page.locator('[data-request="confirm"]')).toHaveCount(0);
});

test('R-25 他人回合的硬币请求排队，到下一安全点生效', async ({page}) => {
  const startTime = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({time: startTime});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await openMenu(page, '/?speed=medium&seed=37');
  await page.getByRole('button', {name: '开始对局'}).click();
  await page.getByRole('button', {name: '仁慈', exact: true}).click();
  await expect(page.locator('.coin-actions')).toContainText('将在下一个安全点生效');
  await capture(page, 'coin-queued');
  await page.clock.runFor(2000);
  await expect(page.locator('.coin-actions')).not.toContainText('将在下一个安全点生效');
  await expect(page.locator('.coin-pools')).toContainText('公共区 1 枚');
});

test('R-15/RV-013 黑弃可在手牌中选择同色牌并取消选择', async ({page}) => {
  await start(page, 14);
  await play(page, '黑弃', '绿 1');
  const panel = page.locator('[data-request="selectCards"]');
  await expect(panel).toContainText('已选 2 / 需 0–2 张');
  const hand = page.getByTestId('hand');
  await expect(hand.locator('button.hand-card[data-legal="true"]')).toHaveCount(2);
  const ban = hand.getByRole('button', {name:'绿 禁', exact:true});
  const six = hand.getByRole('button', {name:'绿 6', exact:true});
  await expect(ban).toHaveAttribute('aria-pressed','true');
  await expect(six).toHaveAttribute('aria-pressed','true');
  await ban.click();
  await expect(ban).toHaveAttribute('aria-pressed','false');
  await expect(six.locator('.pick-index')).toHaveText('1');
  await capture(page, 'black-discard');
  await panel.getByRole('button', {name:'确认选择'}).click();
  await expect.poll(() => logCount(page,'你 弃掉 1 张牌',false)).toBeGreaterThan(0);
});

test('RV-014 牌面到达前手牌与回应缩略图均占据完整牌位', async ({page}) => {
  await openMenu(page, '/?speed=instant&seed=15');
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/cards/y-counter.jpg', async route => {
    await ready;
    await route.continue();
  });
  try {
    await page.getByRole('button', {name:'开始对局'}).click();
    await expect(page.locator('.responses button')).toHaveCount(3);
    const images = page.locator('.controls img[src$="y-counter.jpg"]');
    await expect(images).toHaveCount(3);
    const boxes = () => images.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
    const before = await boxes();
    expect(before.every(height => height > 30)).toBe(true);
    expect(await images.evaluateAll(nodes => nodes.every(node => (node as HTMLImageElement).naturalWidth === 0))).toBe(true);
    await capture(page, 'loading-faces');
    release();
    await expect.poll(() => images.evaluateAll(nodes => nodes.every(node => (node as HTMLImageElement).naturalWidth > 0))).toBe(true);
    expect(await boxes()).toEqual(before);
  } finally {
    release();
  }
});
