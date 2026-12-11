import { expect, openMenu, test, type Page } from './fixtures';

async function start(page: Page, seed: number, autoplay = false) {
  await openMenu(page, '/?seed=' + seed + '&speed=medium&debug=1' + (autoplay ? '&autoplay=1' : ''));
  await page.getByRole('button', {name: '4 人', exact: true}).click();
  await page.getByRole('button', {name: '开始对局'}).click();
  await expect(page.locator('.table-page')).toBeVisible({timeout: 20_000});
}

test('T-039 连锁表盘的 --tension 等于 total/斩杀线且显示总数', async ({page}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 768, true);
  const read = () => page.evaluate(() => {
    const chain = document.querySelector<HTMLElement>('.polygon-table .chain');
    const view = window.readTableForTest?.()?.view;
    if (!chain || !view?.chain) return null;
    const total = view.chain.total, line = view.killLine;
    const tension = chain.style.getPropertyValue('--tension').trim();
    const text = chain.querySelector('.chain-count strong')?.textContent ?? '';
    return {total, line, tension, text};
  });
  await expect.poll(async () => {
    const state = await read();
    if (!state || state.total <= 0 || state.line <= 0 || state.tension === '') return false;
    const expected = Math.min(1, state.total / Math.max(1, state.line));
    return Math.abs(Number(state.tension) - expected) < 1e-6
      && state.text.replace(/[^\d]/g, '') === String(state.total);
  }, {timeout: 80_000}).toBe(true);
  const state = await read();
  expect(state!.total, 'the dial was read on a real chain, not the empty state').toBeGreaterThan(0);
  expect(state!.tension).not.toBe('');
  const expected = Math.min(1, state!.total / Math.max(1, state!.line));
  expect(Math.abs(Number(state!.tension) - expected)).toBeLessThan(1e-6);
  expect(state!.text).toContain(String(state!.total));
});

test('T-039 当前颜色变化时 table-surface 内的 color-wave 重新挂载一次', async ({page}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 768, true);
  await expect(page.locator('.table-surface .color-wave')).toHaveCount(1);
  const result = await page.evaluate(() => new Promise<{
    from: string | null; to: string | null; count: number; same: boolean; probe: string | null; timeout?: boolean
  }>(resolve => {
    const table = document.querySelector<HTMLElement>('.polygon-table')!;
    const first = document.querySelector<HTMLElement>('.table-surface .color-wave')!;
    first.dataset.waveProbe = 'initial';
    const from = table.getAttribute('data-color');
    const started = performance.now();
    function check() {
      const to = table.getAttribute('data-color');
      if (to !== from) {
        const waves = [...document.querySelectorAll<HTMLElement>('.table-surface .color-wave')];
        resolve({from, to, count: waves.length, same: waves.length === 1 && waves[0] === first,
          probe: waves[0]?.dataset.waveProbe ?? null});
        return;
      }
      if (performance.now() - started > 60_000) { resolve({from, to, count: 0, same: true, probe: null, timeout: true}); return; }
      requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }));
  expect(result.timeout, 'a colour change happened during the sample').not.toBe(true);
  expect(result.to).not.toBe(result.from);
  expect(result.count, 'exactly one wave overlay remains').toBe(1);
  expect(result.same, 'the wave element was replaced, not reused').toBe(false);
  expect(result.probe, 'the replacement is a fresh node').toBeNull();
});

test('T-039 回应按钮缩略图内的牌面符号层保持隐藏', async ({page}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 1);
  const decision = page.locator('.decision[data-request="respond"]');
  await expect(decision).toBeVisible({timeout: 40_000});
  const symbols = decision.locator('.responses .option-faces .card-symbol-layer');
  await expect(symbols.first()).toBeAttached();
  const displays = await symbols.evaluateAll(elements => elements.map(element => getComputedStyle(element).display));
  expect(displays.length).toBeGreaterThan(0);
  expect(new Set(displays)).toEqual(new Set(['none']));
});
