import { expect, openMenu, reloadMenu, test, type Page } from './fixtures';
import { assertTableAgreement } from './assert-table';
import { logCount, observeLog } from './observed-log';

async function start(page: Page, seed = 100) {
  await observeLog(page);
  await openMenu(page, '/?speed=instant&debug=1&seed=' + seed);
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.locator('.decision[data-request]')).toBeVisible();
  return page.getByTestId('hand');
}
const detail = (page: Page) => page.getByRole('dialog', {name:/详情$/});
const played = (page: Page, name:string) => expect.poll(() => logCount(page,'你 打出 ' + name));

for (const reduced of [false,true]) {
  test('T-021 牌面色彩、阴影和反光 · ' + (reduced ? '减少动态' : '正常动态'), async ({page}) => {
    await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
    const hand = await start(page);
    const card = hand.getByRole('button',{name:'红 5',exact:true});
    const face = card.locator('img.face');
    await expect(face).toHaveCSS('translate','0px -16px');
    await expect(face).toHaveCSS('filter',/saturate\(1\.13\).*brightness\(1\.05\)/);
    await expect(hand.locator('[data-legal="false"]').first()).toHaveCSS('filter',/saturate\(0\.68\).*brightness\(0\.78\)/);
    const restingShadow = await face.evaluate(el => getComputedStyle(el).boxShadow);
    expect(restingShadow).toContain('14px');
    await card.hover({position:{x:12,y:33}});
    await expect(card).toHaveAttribute('data-hovered','true');
    const shine = () => card.evaluate(el => getComputedStyle(el,'::after').backgroundPosition);
    const before = await shine();
    await card.hover({position:{x:25,y:45}});
    await expect.poll(shine).not.toBe(before);
    await expect(detail(page)).toBeVisible();
    await expect(face).toHaveCSS('scale',reduced ? '1' : '1.08');
    await expect(face).toHaveCSS('box-shadow',/18px/);
    expect(await card.evaluate(el => getComputedStyle(el,'::after').animationName))
      .toBe(reduced ? 'none' : 'hand-card-sweep');
    await expect(face).toHaveCSS('translate','0px -16px');
    await expect(hand.locator('[data-advice-rank]')).toHaveCount(0);
  });
}

test('T-021 单击直接出牌，悬停查看完整规则，Esc 关闭', async ({page}) => {
  const hand = await start(page);
  const first = hand.getByRole('button',{name:'红 5',exact:true});
  await first.hover();
  await expect(detail(page)).toContainText('主动打出');
  await expect(detail(page)).toContainText('连锁中');
  await expect(detail(page)).toContainText('锁中能否出');
  await expect(detail(page)).toContainText('斩杀时刻');
  await expect(detail(page).locator('[data-advice-rank]')).toHaveCount(0);
  await assertTableAgreement(page);
  await page.keyboard.press('Escape');
  await expect(detail(page)).toBeHidden();
  await first.click();
  await played(page,'红 5').toBe(1);
  await expect(page.getByRole('button',{name:'确认出牌'})).toHaveCount(0);
});

test('T-021 不能出的牌单击摇动但不打出，悬停说明原因', async ({page}) => {
  const hand = await start(page);
  const card = hand.locator('[data-legal="false"]').first();
  await card.click();
  await expect(card).toHaveAttribute('data-shake','true');
  await expect(detail(page)).toHaveCount(0);
  await page.mouse.move(2,2);
  await card.hover();
  await expect(detail(page)).toContainText('现在不能出牌');
  await expect(detail(page)).toContainText('需要同色、同数字或同符号');
  await assertTableAgreement(page);
  await hand.getByRole('button',{name:'红 5',exact:true}).click();
  await played(page,'红 5').toBe(1);
});

for (const carried of [true,false]) {
  test('T-021 黑牌' + (carried ? '单击选中后点带牌出牌' : '没有带牌时一次点击单出并选颜色'), async ({page}) => {
    if (carried) {

      const hand = await start(page, 148);
      await hand.getByRole('button',{name:'绿 9',exact:true}).click();
      await played(page,'绿 9').toBe(1);
      await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
      const black = hand.getByRole('button',{name:'黑 +6',exact:true}).first();
      await black.click();
      await expect(page.locator('.decision')).toHaveAttribute('data-carry-main',(await black.getAttribute('data-card-id'))!);
      await assertTableAgreement(page);
      await hand.getByRole('button',{name:'蓝 0',exact:true}).first().click();
      await played(page,'黑 +6，带 蓝 0').toBe(1);
      await expect(page.getByRole('button',{name:'发动决斗'})).toBeVisible();
      return;
    }
    const hand = await start(page);
    await hand.getByRole('button',{name:'红 5',exact:true}).click();
    await played(page,'红 5').toBe(1);
    await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
    const eye = hand.getByRole('button',{name:'死亡之眼',exact:true}).first();

    await eye.click();
    await expect(page.locator('.decision')).not.toHaveAttribute('data-carry-main');
    await expect(page.locator('.decision[data-request="color"]')).toBeVisible();
    await played(page,'死亡之眼').toBe(1);
    await page.getByRole('button',{name:'蓝色',exact:true}).click();
    await expect.poll(() => logCount(page,'你 指定蓝色')).toBe(1);

    await assertTableAgreement(page);
  });
}

test('T-021 键盘左右移动焦点，回车与空格都是一次出牌', async ({page}) => {
  const hand = await start(page);
  const red = hand.getByRole('button',{name:'红 5',exact:true});
  await red.focus();
  await page.keyboard.press('ArrowRight');
  await expect(red).not.toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(red).toBeFocused();
  await page.keyboard.press('Enter');
  await played(page,'红 5').toBe(1);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  const eight = hand.getByRole('button',{name:'红 8',exact:true});
  await expect(eight).toHaveAttribute('data-legal','true');
  await eight.focus();
  await page.keyboard.press('Space');
  await played(page,'红 8').toBe(1);
});

test('T-021 关闭出牌推荐隐藏胜率估算，刷新保留偏好', async ({page}) => {
  const hand = await start(page,1);
  await expect(hand.locator('[data-advice-rank]')).toHaveCount(0);
  const rates = page.locator('.decision .win-rate');
  await expect(rates.first()).toBeVisible({timeout:10_000});
  await page.getByRole('button',{name:'设置',exact:true}).click();
  const toggle = page.getByRole('checkbox',{name:'出牌推荐'});
  await toggle.uncheck();
  await page.keyboard.press('Escape');
  await expect(rates).toHaveCount(0);
  await reloadMenu(page);
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await expect(toggle).not.toBeChecked();
});

test.describe('触屏', () => {
  test.use({hasTouch:true,viewport:{width:1280,height:800}});
  test('T-021 一次轻点直接出牌', async ({page}) => {
    const hand = await start(page);
    const red = hand.getByRole('button',{name:'红 5',exact:true});
    const box = (await red.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await played(page,'红 5').toBe(1);
    await expect(detail(page)).toHaveCount(0);
  });
});

test('R-22 两张同名弹反，单击实体牌保留所选 ID', async ({page}) => {
  const hand = await start(page,656);
  await page.locator('.responses button').filter({hasText:'接下'}).click();
  await expect(page.locator('[data-reaction="duelChallenge"]')).toBeVisible();
  const copies = hand.getByRole('button',{name:'弹反 +4',exact:true});
  await expect(copies).toHaveCount(2);
  const chosen = Number(await copies.last().getAttribute('data-card-id'));
  await copies.last().click();
  await expect.poll(() => page.evaluate(() => {
    const event = window.readTableForTest?.()?.events.slice().reverse().find(entry => entry.event.type === 'duelCancelled')?.event;
    return event?.type === 'duelCancelled' ? event.card.id : null;
  })).toBe(chosen);
});

test('T-024 RV-020 红闪详情悬停贴牌，避开手牌与决策面板', async ({page}) => {
  await page.setViewportSize({width:1280,height:800});
  const hand = await start(page,1);
  const card = hand.getByRole('button',{name:'红 闪',exact:true}).first();
  await card.hover();
  await expect(detail(page)).toBeVisible();
  const geometry = await detail(page).evaluate(panel => {
    const sheet = panel.getBoundingClientRect();
    const obstacles = Array.from(document.querySelectorAll('.hand,.decision'));
    return {covered:obstacles.filter(node => {
      const r=node.getBoundingClientRect();
      return sheet.right>r.left && sheet.left<r.right && sheet.bottom>r.top && sheet.top<r.bottom;
    }).map(node=>node.className), inside:sheet.left>=0 && sheet.top>=0 && sheet.right<=innerWidth && sheet.bottom<=innerHeight};
  });
  expect(geometry.covered).toEqual([]);
  expect(geometry.inside).toBe(true);
});

test('T-024 悬停 250 ms 才显示详情，按下有反馈，单击直接出牌', async ({page}) => {
  const hand = await start(page);
  const card = hand.getByRole('button',{name:'红 5',exact:true});
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  const b = (await card.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2,b.y + b.height / 2);
  await page.clock.runFor(249);
  await expect(detail(page)).toHaveCount(0);
  await page.clock.runFor(2);
  await expect(detail(page)).toBeVisible();
  await card.evaluate(el => {
    el.addEventListener('pointerdown', () => requestAnimationFrame(() => {
      el.setAttribute('data-observed-press',getComputedStyle(el.querySelector('.face')!).scale);
    }),{once:true});
  });
  await page.mouse.down();
  await page.clock.runFor(16);
  expect(Number(await card.getAttribute('data-observed-press'))).toBeLessThan(1);
  await page.mouse.up();
  await page.clock.runFor(32);
  await expect(detail(page)).toHaveCount(0);
  await expect.poll(() => logCount(page,'你 打出 红 5')).toBe(1);
});

test('T-024 单击后的第一帧从实体牌飞向弃牌堆', async ({page}) => {
  await openMenu(page,'/?seed=100&speed=medium&debug=1');
  await page.getByRole('button',{name:'开始对局'}).click();
  await page.getByRole('button',{name:'快过当前演出'}).click();
  const card = page.getByTestId('hand').getByRole('button',{name:'红 5',exact:true});
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('.hand-card[aria-label="红 5"]')!;
    const face = button.querySelector<HTMLElement>('.face')!;
    Object.assign(window,{tableFlightWitness:new Promise(resolve => {
      button.addEventListener('click', () => {
        const from = face.getBoundingClientRect();
        requestAnimationFrame(() => {
          const flight = document.querySelector<HTMLElement>('[data-effect="cardPlayed"] .fx-flight');
          const layer = flight?.parentElement?.getBoundingClientRect();
          resolve({from:{x:from.x+from.width/2,y:from.y+from.height/2},start:flight && layer
            ? {x:layer.x+parseFloat(flight.style.left),y:layer.y+parseFloat(flight.style.top)} : null,
            opacity:flight ? Number(getComputedStyle(flight).opacity) : 0,details:document.querySelectorAll('[data-card-detail]').length});
        });
      },{once:true});
    })});
  });
  await card.click();
  const reading = await page.evaluate(() => (window as typeof window & {tableFlightWitness:Promise<{
    from:{x:number;y:number};start:{x:number;y:number}|null;opacity:number;details:number;
  }>}).tableFlightWitness);
  expect(reading.start).not.toBeNull();
  expect(reading.details).toBe(0);
  expect(reading.opacity).toBeGreaterThan(.25);
  expect(Math.hypot(reading.start!.x-reading.from.x,reading.start!.y-reading.from.y)).toBeLessThan(3);
});

test('T-027/09 快过后在原位置连点两次保留本人回应和硬币',async ({page}) => {
  await openMenu(page,'/?seed=116&speed=medium&debug=1');
  await page.getByRole('button',{name:'开始对局'}).click();
  const skip = page.getByRole('button',{name:'快过当前演出'});
  await expect(skip).toBeVisible();
  const box = (await skip.boundingBox())!;
  const x = box.x+box.width/2, y = box.y+box.height/2;
  await page.mouse.click(x,y);
  const response = page.locator('.decision[data-request="respond"]');
  await expect(response).toBeVisible();
  await expect(response.locator('.responses button')).toHaveCount(1);
  await expect(response.locator('[data-option-key="take"]')).toBeVisible();
  const id = await response.getAttribute('data-request-id');
  const before = await page.evaluate(() => window.readTableForTest?.()?.view?.seats[0].coins);
  await page.mouse.dblclick(x,y);
  await expect(response).toHaveAttribute('data-request-id',id!);
  expect(await page.evaluate(() => window.readTableForTest?.()?.view?.seats[0].coins)).toBe(before);
});

test('T-027/09 跳过演出仍需本人选择两种合法救命方式',async ({page}) => {
  await openMenu(page,'/?seed=1567&speed=medium&debug=1');
  await page.getByRole('button',{name:'开始对局'}).click();
  const skip = page.getByRole('button',{name:'快过当前演出'});
  const take = page.locator('.responses [data-option-key="take"]');
  await skip.click();
  await take.click();
  await skip.click();
  await take.click();
  await expect(skip).toBeVisible();
  const box = (await skip.boundingBox())!;
  const x = box.x+box.width/2, y = box.y+box.height/2;
  await page.mouse.click(x,y);
  const save = page.locator('.decision[data-request="save"]');
  await expect(save).toBeVisible();
  await expect(save.locator('.choices button')).toHaveCount(2);
  const id = await save.getAttribute('data-request-id');
  await page.mouse.dblclick(x,y);
  await expect(save).toHaveAttribute('data-request-id',id!);
});
