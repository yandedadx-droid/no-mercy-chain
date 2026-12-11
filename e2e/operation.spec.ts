import { mkdir } from 'node:fs/promises';
import { expect, openMenu, test, type Page } from './fixtures';
import { logCount, observeLog } from './observed-log';

const shots = 'evidence/screens/T-035';

async function start(page: Page, seed = 100) {
  await observeLog(page);
  await openMenu(page, '/?speed=instant&debug=1&seed=' + seed);
  await page.getByRole('button', {name:'开始对局'}).click();
  await expect(page.locator('.decision[data-request]')).toBeVisible();
  return page.getByTestId('hand');
}

async function carryDeal(page: Page) {
  const hand = await start(page, 148);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  await hand.getByRole('button',{name:'绿 9',exact:true}).click();
  await expect.poll(() => logCount(page,'你 打出 绿 9')).toBe(1);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  return hand;
}

function insideViewport(box: {x:number;y:number;width:number;height:number}, width:number, height:number) {
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1;
}

test('T-035 单击彩色牌直接打出，不再需要确认', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});
  const hand = await start(page);
  await mkdir(shots,{recursive:true});
  await page.screenshot({path:shots + '/hand-idle.png', fullPage:true});
  await hand.getByRole('button',{name:'红 5',exact:true}).click();
  await expect.poll(() => logCount(page,'你 打出 红 5')).toBe(1);
  await expect(page.getByRole('button',{name:'确认出牌'})).toHaveCount(0);
});

test('T-035 黑牌先选中，再点高亮彩色牌带出', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});
  const hand = await carryDeal(page);
  const wild = hand.getByRole('button',{name:'黑 +6',exact:true}).first();
  const id = await wild.getAttribute('data-card-id');
  await wild.click();
  await expect(page.locator('.decision')).toHaveAttribute('data-carry-main',id!);
  await expect(wild).toHaveAttribute('data-selected','true');
  await expect(page.locator('.option-row[data-selected]')).toHaveCount(1);
  await mkdir(shots,{recursive:true});
  await page.screenshot({path:shots + '/black-selected.png', fullPage:true});
  await hand.getByRole('button',{name:'蓝 0',exact:true}).first().click();
  await expect.poll(() => logCount(page,'你 打出 黑 +6，带 蓝 0')).toBe(1);
});

test('T-035 可带牌的黑牌连点两次单出，再按 1–4 选颜色', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});

  const hand = await carryDeal(page);
  const wild = hand.getByRole('button',{name:'黑 +6',exact:true}).first();
  await wild.click();
  await expect(page.locator('.decision')).toHaveAttribute('data-carry-main');
  await wild.click();
  await expect.poll(() => logCount(page,'你 打出 黑 +6')).toBe(1);
  const colour = page.locator('.decision[data-request="color"]');
  await expect(colour).toBeVisible();
  const tiles = colour.locator('.color-tile');
  await expect(tiles).toHaveCount(4);
  for (const tile of await tiles.all()) {
    const box = (await tile.boundingBox())!;

    expect(box.width).toBeGreaterThan(72);
    expect(box.height).toBeGreaterThan(72);
  }
  await mkdir(shots,{recursive:true});
  await page.screenshot({path:shots + '/color-picker.png', fullPage:true});
  await page.keyboard.press('1');
  await expect.poll(() => logCount(page,'你 指定红色')).toBe(1);
});

test('T-035 悬停显示完整牌面，弹层在视口内且让开决策区', async ({page}) => {
  await mkdir(shots,{recursive:true});
  for (const [width,height] of [[1280,720],[1920,1080]] as const) {
    await page.setViewportSize({width,height});
    const hand = await start(page);

    const card = hand.getByRole('button',{name:'蓝 彩色弃牌',exact:true}).last();
    await card.hover();
    const detail = page.getByRole('dialog',{name:/详情$/});
    await expect(detail).toBeVisible({timeout:3_000});
    const box = (await detail.boundingBox())!;
    expect(insideViewport(box,width,height),JSON.stringify(box)).toBe(true);
    const decision = (await page.locator('.decision').boundingBox())!;
    const overlaps = box.x < decision.x + decision.width && box.x + box.width > decision.x
      && box.y < decision.y + decision.height && box.y + box.height > decision.y;
    expect(overlaps,'完整牌面盖住了右侧决策按钮').toBe(false);
    await expect(detail).toContainText('主动打出');
    await expect(detail).toContainText('连锁中');
    await expect(detail).toContainText('锁中能否出');
    await expect(detail).toContainText('斩杀时刻');
    await expect(detail).toContainText('现在不能出牌');
    await page.screenshot({path:shots + '/hover-' + width + 'x' + height + '.png', fullPage:true});
    await page.mouse.move(2,2);
    await expect(detail).toBeHidden();
  }
});

test('T-035 连锁右侧面板：接下醒目、每个回应都有去向', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});
  await start(page,1);
  const decision = page.locator('.decision[data-request="respond"]');
  await expect(decision).toBeVisible();
  const take = decision.locator('[data-option-key="take"]');
  await expect(take).toBeVisible();
  await expect(take).toContainText('接下');
  await expect(take).toContainText('斩杀线');
  const keys = await decision.locator('.responses button').evaluateAll(buttons => buttons.map(button => button.getAttribute('data-option-key')));
  expect(keys.length).toBeGreaterThan(1);
  expect(keys).toContain('take');
  const responseRows = decision.locator('.responses button[data-option-row]');
  await expect(responseRows.first()).toBeVisible();
  await expect(responseRows.first()).toContainText('→');
  const takeBox = (await take.boundingBox())!;
  const rowBox = (await responseRows.first().boundingBox())!;
  expect(takeBox.y).toBeLessThan(rowBox.y);
  await mkdir(shots,{recursive:true});
  await page.screenshot({path:shots + '/chain.png', fullPage:true});
  await take.click();
  await expect.poll(() => logCount(page,/你 接下 \d+ 张/)).toBe(1);
  await expect(page.locator('.decision[data-request="respond"]')).toHaveCount(0);
});

test('T-035 黑弃弃同色牌默认全选，可取消后再确认', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});
  const hand = await start(page,14);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  await hand.getByRole('button',{name:'黑弃',exact:true}).first().click();
  await expect(page.locator('.decision')).toHaveAttribute('data-carry-main');
  await hand.getByRole('button',{name:'绿 1',exact:true}).first().click();
  await expect.poll(() => logCount(page,'你 打出 黑弃，带 绿 1')).toBe(1);
  const selection = page.locator('.decision[data-request="selectCards"]');
  await expect(selection).toBeVisible();
  await expect(selection).toContainText('选择要弃掉的绿色牌');
  await expect(selection).toContainText('已选 2 / 需 0–2 张');
  const pressed = hand.locator('.hand-card[aria-pressed="true"]');
  await expect(pressed).toHaveCount(2);
  await expect(selection.getByRole('button',{name:'确认选择'})).toBeEnabled();
  await mkdir(shots,{recursive:true});
  await page.screenshot({path:shots + '/discard.png', fullPage:true});
  await hand.getByRole('button',{name:'绿 6',exact:true}).click();
  await expect(selection).toContainText('已选 1 / 需 0–2 张');
  await selection.getByRole('button',{name:'确认选择'}).click();
  await expect.poll(() => logCount(page,'你 弃掉 1 张牌',false)).toBeGreaterThan(0);
});

test('T-035 黑牌带牌组合显示在右侧，并在右下角给出近似胜率', async ({page}) => {
  await page.setViewportSize({width:1280,height:720});
  await carryDeal(page);
  const carries = page.locator('.option-row[data-carry-id]');
  await expect(carries.first()).toBeVisible();
  const badges = carries.locator('.win-rate');
  await expect(badges.first()).toBeVisible();

  await expect.poll(async () => (await badges.allTextContents()).filter(text => /^≈ \d+%$/.test(text)).length)
    .toBeGreaterThan(0);
  await carries.last().click();
  await expect.poll(() => logCount(page,/你 打出 黑 \+6，带 /,false)).toBe(1);
});
