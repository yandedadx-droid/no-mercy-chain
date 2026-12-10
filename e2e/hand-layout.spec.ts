import { mkdir } from 'node:fs/promises';
import { expect, openMenu, reloadMenu, test } from './fixtures';
import { assertTableAgreement, waitForTableInput } from './assert-table';

const deals = [{players:3,seed:1}, {players:4,seed:1}, {players:6,seed:3}] as const;

for (const {players,seed} of deals) {
  test('T-021 ' + players + ' 人连锁回应的牌面、详情与实际命中区域', async ({page}) => {
    test.setTimeout(90_000);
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
