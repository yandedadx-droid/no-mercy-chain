import { mkdir } from 'node:fs/promises';
import { expect, openMenu, reloadMenu, test } from './fixtures';
import { assertTableAgreement, waitForTableInput } from './assert-table';

const deals = [{players:3,seed:1}, {players:4,seed:1}, {players:6,seed:3}] as const;

for (const {players,seed} of deals) {
  test('T-021 ' + players + ' 人连锁回应的牌面、详情与实际命中区域', async ({page}) => {

    test.setTimeout(240_000);
    const path = 'evidence/screens/T-021/hand';
    await mkdir(path,{recursive:true});
    for (const [width,height] of [[1280,720],[1280,800],[1920,1080]]) {
      for (const skin of ['comic','vintage']) {
        for (const reduced of [false,true]) {
          await page.setViewportSize({width,height});
          await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
          await openMenu(page, '/?seed=' + seed + '&speed=instant&debug=1');
          await page.evaluate(skin => localStorage.setItem('nomercy.preferences', JSON.stringify({skin})), skin);
          await reloadMenu(page);
          await page.getByRole('button',{name:players + ' 人',exact:true}).click();
          await page.getByRole('button',{name:'开始对局'}).click();
          const decision = page.locator('.decision[data-request="respond"]');
          await waitForTableInput(page);
          await expect(decision).toBeVisible();
          await assertTableAgreement(page);
          await page.mouse.move(2, 2);
          const hand = page.getByTestId('hand');
          const raised = hand.locator('.hand-card[data-legal="true"]');

          const checks = await raised.evaluateAll(buttons => buttons.map(button => {
            const faceNode = button.querySelector('img.face')!;
            const face = faceNode.getBoundingClientRect();
            const strip = button.getBoundingClientRect();
            const x = strip.left + Math.min(strip.width,face.width) / 2;
            const hit = document.elementFromPoint(x,face.top+6);
            return {id:button.getAttribute('data-card-id'), lift:getComputedStyle(faceNode).translate,
              hit:hit?.closest('.hand-card') === button};
          }));
          expect(checks.length).toBeGreaterThan(0);
          for (const card of checks) {
            expect(card.lift,'牌 ' + card.id + ' 的抬升').toContain('-16px');
            expect(card.hit,'牌 ' + card.id + ' 的抬高部分应当接受点击').toBe(true);
          }
          await expect(hand.locator('[data-advice-rank]')).toHaveCount(0);
          const preview = raised.first();
          await preview.hover();
          const detail = page.getByRole('dialog',{name:/详情/});
          await expect(detail).toBeVisible();
          await assertTableAgreement(page);
          const rect = await detail.boundingBox();
          expect(rect).not.toBeNull();
          expect(rect!.x).toBeGreaterThanOrEqual(0);
          expect(rect!.y).toBeGreaterThanOrEqual(0);
          expect(rect!.x + rect!.width).toBeLessThanOrEqual(width + 1);
          expect(rect!.y + rect!.height).toBeLessThanOrEqual(height + 1);
          const clear = await detail.evaluate(panel => {
            const r = panel.getBoundingClientRect();
            const protectedAreas = document.querySelectorAll('.hand,.decision');
            return Array.from(protectedAreas).every(area => {
              const other = area.getBoundingClientRect();
              return r.bottom <= other.top || r.top >= other.bottom || r.right <= other.left || r.left >= other.right;
            });
          });
          expect(clear, '详情挡住了其他操作或连锁信息').toBe(true);

          await page.locator('.table-page').screenshot({path:path + '/' + [players,skin,width+'x'+height,reduced?'reduced':'motion'].join('-')+'.jpg',quality:78});
          await page.keyboard.press('Escape');
          await expect(detail).toHaveCount(0);
        }
      }
    }
  });
}

test('手牌完整显示：拥挤牌面仍保持 330:512 全宽并互相叠压', async ({page}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({width:1280,height:800});

  await openMenu(page,'/?seed=29&autoplay=1&speed=medium');
  await page.getByRole('button',{name:'4 人',exact:true}).click();
  await page.getByRole('button',{name:'开始对局'}).click();
  const hand = page.getByTestId('hand');
  await expect.poll(() => hand.locator('.hand-card').count(), {timeout: 90_000}).toBeGreaterThanOrEqual(15);
  const geometry = await hand.evaluate(element => {

    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:var(--card-width)';
    element.append(probe);
    const cardWidth = probe.getBoundingClientRect().width;
    probe.remove();
    return {cardWidth, cards: [...element.querySelectorAll<HTMLElement>('.hand-card')].map(button => {
      const face = button.querySelector<HTMLImageElement>('img.face')!;
      const buttonBox = button.getBoundingClientRect();
      const style = getComputedStyle(face);
      return {faceWidth: face.offsetWidth, faceHeight: face.offsetHeight, buttonWidth: buttonBox.width,
        ratio: face.offsetHeight / face.offsetWidth, objectFit: style.objectFit};
    })};
  });
  expect(geometry.cards.length).toBeGreaterThanOrEqual(15);
  expect(geometry.cardWidth).toBeGreaterThan(0);
  for (const card of geometry.cards) {

    expect(Math.abs(card.faceWidth - geometry.cardWidth), 'face keeps the full card width').toBeLessThanOrEqual(.5);
    expect(Math.abs(card.ratio - 512 / 330), 'face keeps the 330:512 ratio').toBeLessThan(.02);
    expect(card.objectFit).toBe('fill');
  }
  expect(geometry.cards.some(card => card.faceWidth > card.buttonWidth + 1),
    'a crowded hand fans cards over each other').toBe(true);
});

test('手牌完整显示：悬停牌在最上层且完整可见，合法牌没有旧 z-index 2', async ({page}) => {
  test.setTimeout(75_000);
  await page.setViewportSize({width:1280,height:800});
  await openMenu(page,'/?seed=1&speed=instant&debug=1');
  await page.getByRole('button',{name:'4 人',exact:true}).click();
  await page.getByRole('button',{name:'开始对局'}).click();
  const decision = page.locator('.decision[data-request="respond"]');
  await waitForTableInput(page);
  await expect(decision).toBeVisible({timeout: 40_000});
  const hand = page.getByTestId('hand');
  const legal = hand.locator('.hand-card[data-legal="true"]');
  expect(await legal.count()).toBeGreaterThan(0);
  const zIndexes = await legal.evaluateAll(elements => elements.map(element => getComputedStyle(element).zIndex));
  expect(zIndexes.filter(value => value === '2')).toEqual([]);
  const target = legal.last();
  await target.hover();
  await expect(target).toHaveAttribute('data-hovered','true');
  await expect.poll(() => target.evaluate(element => getComputedStyle(element).zIndex)).toBe('4');
  const visible = await target.evaluate(element => {
    const face = element.querySelector<HTMLImageElement>('img.face')!;
    const box = face.getBoundingClientRect();

    const previous = face.style.pointerEvents;
    face.style.pointerEvents = 'auto';

    const probes = [[box.left + box.width * .2, box.top + box.height / 2], [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + box.width * .8, box.top + box.height / 2]].map(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return {card: hit?.closest('.hand-card') === element, hit: hit?.className ?? null};
    });
    face.style.pointerEvents = previous;
    return probes;
  });
  expect(visible.map(probe => probe.card), JSON.stringify(visible)).toEqual([true, true, true]);
});
