import { expect, openMenu, test, type Page } from './fixtures';
import { logCount, observeLog } from './observed-log';

type FxLayerRecord = {type:string; shown:string|null; total?:string|null; counter:number; flights:number};

async function start(page: Page, seed: number, speed: 'instant' | 'medium' = 'instant', autoplay = false) {
  await observeLog(page);
  await openMenu(page, '/?seed=' + seed + '&speed=' + speed + '&debug=1' + (autoplay ? '&autoplay=1' : ''));
  await page.getByRole('button', {name: '4 人', exact: true}).click();
  await page.getByRole('button', {name: '开始对局'}).click();
  await expect(page.locator('.table-page')).toBeVisible({timeout: 20_000});
}

async function recordImpacts(page: Page, trigger: string, after: boolean, windowMs = 450, timeout = 120_000) {
  return page.evaluate(({trigger, after, windowMs, timeout}) => new Promise<{
    triggered: boolean; surface: number; center: number; piles: number
  }>(resolve => {
    const surface = document.querySelector<HTMLElement>('.table-surface')!;
    const center = document.querySelector<HTMLElement>('.table-center')!;
    const piles = document.querySelector<HTMLElement>('.arena .piles')!;
    const previous = new Map<string, {x: number; y: number}>();
    const max = {surface: 0, center: 0, piles: 0};
    const start = performance.now();
    let triggered = false;
    let triggerAt = 0;
    const read = () => {
      for (const [name, element] of [['surface', surface], ['center', center], ['piles', piles]] as const) {
        const rect = element.getBoundingClientRect();
        const last = previous.get(name);
        if (last && (!after || triggered))
          max[name] = Math.max(max[name], Math.hypot(rect.left - last.x, rect.top - last.y));
        previous.set(name, {x: rect.left, y: rect.top});
      }
    };
    function frame(now: number) {
      read();
      if (!triggered && document.querySelector(trigger)) {
        triggered = true;
        triggerAt = now;

        for (const element of [surface, center, piles]) {
          const rect = element.getBoundingClientRect();
          previous.set(element === surface ? 'surface' : element === center ? 'center' : 'piles', {x: rect.left, y: rect.top});
        }
        max.surface = max.center = max.piles = 0;
      }
      if ((triggered && now - triggerAt >= windowMs) || now - start > timeout) {
        resolve({triggered, ...max});
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }), {trigger, after, windowMs, timeout});
}

test('T-038 普通出牌落地时多边形与牌桌中心不移动，牌堆仍有冲击', async ({page}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 100, 'medium');
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
  const sample = recordImpacts(page, '.fx-layer[data-effect="cardPlayed"][data-hit^="card.play"]', true, 600, 10_000);
  await page.getByTestId('hand').getByRole('button', {name: '红 5', exact: true}).click();
  const result = await sample;
  expect(result.triggered, 'a card landing happened while sampling').toBe(true);

  expect(result.piles, 'the pile still receives the landing impact').toBeGreaterThan(.5);
  expect(result.surface, 'the polygon surface never moves').toBeLessThanOrEqual(.5);
  expect(result.center, 'the table centre never moves').toBeLessThanOrEqual(.5);
});

test('T-038 背水一战落地时多边形不移动，牌堆仍有冲击', async ({page}) => {
  test.setTimeout(125_000);
  await page.setViewportSize({width: 1280, height: 800});

  await start(page, 3, 'medium');

  const sample = recordImpacts(page, '.fx-layer[data-effect="lastStandDiscarded"]', true, 1300, 115_000);
  const result = await sample;
  expect(result.triggered, 'the Last Stand impact happened while sampling').toBe(true);
  expect(result.piles, 'the pile still receives the Last Stand impact').toBeGreaterThan(.5);
  expect(result.surface, 'the polygon surface never moves on Last Stand').toBeLessThanOrEqual(.5);
  expect(result.center, 'the table centre never moves on Last Stand').toBeLessThanOrEqual(.5);
});

test('T-038 接罚牌只飞判定翻牌一次，抽到的牌由摸牌层计数', async ({page}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const layers: FxLayerRecord[] = [];
    Object.assign(window, {__fxLayers: layers});
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || !node.matches('.fx-layer[data-fx-event]')) continue;
        layers.push({type:node.dataset.fxEvent!, shown:node.getAttribute('data-flight-shown'),
          total:node.getAttribute('data-flight-total'), counter:node.querySelectorAll('[data-testid="flight-counter"]').length,
          flights:node.querySelectorAll('.fx-flight').length});
      }
    }).observe(document, {subtree: true, childList: true});
  });

  await start(page, 768, 'medium', true);
  await expect.poll(() => page.evaluate(() =>
    (window as typeof window & {__fxLayers:{type:string}[]}).__fxLayers.some(layer => layer.type === 'took')),
  {timeout: 75_000, intervals: [250, 500, 1000]}).toBe(true);
  const pair = await page.evaluate(() => {
    const layers = (window as typeof window & {__fxLayers:{type:string;shown:string|null;total:string|null;counter:number;flights:number}[]}).__fxLayers;
    const tookAt = layers.findIndex(layer => layer.type === 'took');
    const drew = [...layers.slice(0, tookAt)].reverse().find(layer => layer.type === 'drew');
    return {drew, took: layers[tookAt]};
  });

  expect(pair.drew, 'a drew layer precedes took').toBeTruthy();
  expect(pair.drew!.shown).toBe('8');
  expect(pair.drew!.counter).toBe(1);

  expect(pair.took.shown).toBe('1');
  expect(pair.took.flights).toBe(1);
  expect(pair.took.counter).toBe(0);
  await expect.poll(() => page.locator('.fx-receipt').textContent(), {timeout: 10_000}).toContain('9');
});

test('T-038 无判定翻牌的接罚层不飞牌也不计数', async ({page}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const layers: FxLayerRecord[] = [];
    Object.assign(window, {__fxLayers: layers});
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || !node.matches('.fx-layer[data-fx-event]')) continue;
        layers.push({type:node.dataset.fxEvent!, shown:node.getAttribute('data-flight-shown'),
          counter:node.querySelectorAll('[data-testid="flight-counter"]').length,
          flights:node.querySelectorAll('.fx-flight').length});
      }
    }).observe(document, {subtree: true, childList: true});
  });

  await start(page, 62, 'medium', true);
  await expect.poll(() => page.evaluate(() =>
    (window as typeof window & {__fxLayers:{type:string}[]}).__fxLayers.some(layer => layer.type === 'took')),
  {timeout: 75_000, intervals: [250, 500, 1000]}).toBe(true);
  const took = await page.evaluate(() => {
    const layers = (window as typeof window & {__fxLayers:{type:string;shown:string|null;counter:number;flights:number}[]}).__fxLayers;
    return layers.find(layer => layer.type === 'took')!;
  });
  expect(took.shown ?? '0').toBe('0');
  expect(took.flights).toBe(0);
  expect(took.counter).toBe(0);
});

test.describe('触屏长按', () => {
  test.use({hasTouch: true, viewport: {width: 1280, height: 800}});
  test('T-038 长按只查看，松手不打出；轻点仍然直接出牌', async ({page}) => {
    test.setTimeout(60_000);
    await start(page, 100, 'instant');
    await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
    const hand = page.getByTestId('hand');
    const card = hand.getByRole('button', {name: '红 5', exact: true});
    const box = (await card.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.evaluate(() => {
      const root = document.querySelector('[data-testid="hand"]')!;
      Object.assign(window, {__handClicks: 0});
      root.addEventListener('click', () => {
        (window as typeof window & {__handClicks:number}).__handClicks++;
      }, true);
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    await page.waitForTimeout(500);
    const detail = page.getByRole('dialog', {name: /详情$/});
    await expect(detail).toBeVisible({timeout: 2_000});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect(detail).toBeHidden();
    await page.waitForTimeout(250);

    if (await page.evaluate(() => (window as typeof window & {__handClicks:number}).__handClicks) === 0)
      await card.evaluate(el => el.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true})));
    await page.waitForTimeout(350);
    expect(await logCount(page, '你 打出 红 5')).toBe(0);
    await expect(card).toBeVisible();

    await page.touchscreen.tap(x, y);
    await expect.poll(() => logCount(page, '你 打出 红 5')).toBe(1);
  });
});

test('T-038 死亡之眼没有带牌，一次点击直接打出并进入选色', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 720});
  await start(page, 100);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
  const hand = page.getByTestId('hand');
  await hand.getByRole('button', {name: '红 5', exact: true}).click();
  await expect.poll(() => logCount(page, '你 打出 红 5')).toBe(1);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  const eye = hand.getByRole('button', {name: '死亡之眼', exact: true}).first();
  await eye.click();

  await expect(page.locator('.decision')).not.toHaveAttribute('data-carry-main');
  await expect(page.locator('.decision[data-request="color"]')).toBeVisible();
  await expect.poll(() => logCount(page, '你 打出 死亡之眼')).toBe(1);
});

test('T-038 可带牌的黑牌仍先选中，第二次点击单出并选色', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 720});
  await start(page, 148);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
  const hand = page.getByTestId('hand');
  await hand.getByRole('button', {name: '绿 9', exact: true}).click();
  await expect.poll(() => logCount(page, '你 打出 绿 9')).toBe(1);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  const wild = hand.getByRole('button', {name: '黑 +6', exact: true}).first();
  const id = await wild.getAttribute('data-card-id');
  await wild.click();
  await expect(page.locator('.decision')).toHaveAttribute('data-carry-main', id!);
  await expect.poll(() => logCount(page, '你 打出 黑 +6')).toBe(0);
  await wild.click();
  await expect(page.locator('.decision[data-request="color"]')).toBeVisible();
  await expect.poll(() => logCount(page, /你 打出 黑 \+6/)).toBe(1);
});
