import { mkdir } from 'node:fs/promises';
import { expect, openDetails, openMenu, reloadMenu, test, type Page } from './fixtures';

const directory = 'evidence/screens/T-036';
test.beforeAll(() => mkdir(directory, {recursive:true}).then(() => {}));

async function startGame(page: Page, players: 3 | 4 | 5 | 6, material: 'acrylic' | 'wood' = 'acrylic',
  query = 'speed=instant&seed=23&bots=legacy', freeze = false) {
  await page.addInitScript(({material}) => {
    if (!localStorage.getItem('nomercy.preferences')) {
      localStorage.setItem('nomercy.preferences', JSON.stringify({
        tableMaterial:material,
        tableBackground:{mode:'fixed', style:'comic', id:'comic-cosmos'},
      }));
    }
    if (!localStorage.getItem('nomercy.audio.settings')) {
      localStorage.setItem('nomercy.audio.settings', JSON.stringify({muted:true, playing:false}));
    }
  }, {material});
  await openMenu(page, '/?' + query);
  await page.getByRole('button', {name:players + ' 人', exact:true}).click();

  if (freeze) {
    await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  }
  await page.getByRole('button', {name:'开始对局'}).click();
  await expect(page.locator('.polygon-table')).toBeVisible();
  await expect(page.getByTestId('hand')).toBeVisible();
}

async function openDisplaySettings(page: Page) {
  await page.getByRole('button', {name:'设置'}).first().click();
  const panel = page.getByRole('region', {name:'设置', exact:true});
  await expect(panel).toBeVisible();
  await openDetails(panel, '画面');
  return panel;
}

for (const material of ['acrylic', 'wood'] as const) {
  for (const players of [3, 4, 6] as const) {
    for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
      test('T-036 牌桌材质截图 ' + [material, players + 'p', width + 'x' + height].join(' '), async ({page}) => {
        test.setTimeout(60_000);
        await page.setViewportSize({width, height});
        await startGame(page, players, material);
        await page.waitForTimeout(300);
        await expect(page.locator('.table-surface')).toHaveAttribute('data-material', material);
        await page.screenshot({path:directory + '/' + material + '-' + players + 'p-' + width + 'x' + height + '.png'});
      });
    }
  }
}

test('T-036 亚克力默认：无边框、磨砂模糊，形状为多边形裁切', async ({page}) => {
  await page.setViewportSize({width:1280, height:800});
  await startGame(page, 4, 'acrylic');
  const surface = page.locator('.table-surface');
  await expect(surface).toHaveAttribute('data-material', 'acrylic');
  const style = await surface.evaluate(element => {
    const computed = getComputedStyle(element);
    return {
      borders:[computed.borderTopWidth, computed.borderRightWidth, computed.borderBottomWidth, computed.borderLeftWidth],
      outline:computed.outlineWidth,
      backdrop:computed.backdropFilter,
      clip:computed.clipPath,
      shapes:element.querySelectorAll('polygon,path,line,polyline').length,
    };
  });
  expect(style.borders.every(width => parseFloat(width) === 0)).toBe(true);
  expect(parseFloat(style.outline)).toBe(0);
  expect(style.shapes).toBe(0);
  expect(style.clip).toContain('polygon(');
  expect(style.backdrop).toContain('blur(14px)');
});

test('T-036 实木材质在设置中切换并跨刷新保留', async ({page}) => {
  await page.setViewportSize({width:1280, height:800});
  await startGame(page, 4, 'acrylic');
  const panel = await openDisplaySettings(page);
  const wood = panel.getByRole('button', {name:'实木', exact:true});
  await wood.click();
  await expect(wood).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator('.table-surface')).toHaveAttribute('data-material', 'wood');
  expect(await page.locator('.table-surface').evaluate(element => getComputedStyle(element).backgroundImage)).toContain('wood-table.jpg');

  await reloadMenu(page);
  await page.getByRole('button', {name:'开始对局'}).click();
  await expect(page.locator('.polygon-table')).toBeVisible();
  await expect(page.locator('.table-surface')).toHaveAttribute('data-material', 'wood');
  expect(await page.locator('.table-surface').evaluate(element => getComputedStyle(element).backgroundImage)).toContain('wood-table.jpg');
  const reopened = await openDisplaySettings(page);
  await expect(reopened.getByRole('button', {name:'实木', exact:true})).toHaveAttribute('aria-pressed', 'true');
});

test('T-036 每个 Robot 的手牌是真实牌背半扇，最多 15 张且从不露牌面', async ({page}) => {
  await page.setViewportSize({width:1280, height:800});
  await startGame(page, 6, 'acrylic');
  const seats = page.locator('.opponent');
  await expect(seats).toHaveCount(5);

  const fans = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.opponent')).map(seat => ({
    visible:Number(seat.querySelector('.backs')?.getAttribute('data-visible')),
    count:seat.querySelector('.fan-count')?.textContent?.trim(),
    sources:Array.from(seat.querySelectorAll<HTMLImageElement>('.opponent-card img'), image => image.getAttribute('src') ?? ''),
  })));
  expect(fans).toHaveLength(5);
  for (const [index, fan] of fans.entries()) {
    expect(fan.visible, 'seat ' + index + ' fan size').toBeLessThanOrEqual(15);
    expect(fan.sources.length, 'seat ' + index + ' back count').toBe(fan.visible);
    expect(fan.count, 'seat ' + index + ' badge').not.toBe('');
    for (const source of fan.sources) expect(source, 'seat ' + index + ' card back').toMatch(/\/cards\/back\.jpg$/);
  }
});

test('T-036 斩杀震屏时正多边形与桌面材质纹丝不动', async ({page}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({width:1280, height:800});
  await startGame(page, 4, 'acrylic', 'autoplay=1&speed=medium&seed=541&bots=legacy', true);
  const rects = () => page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {x:rect.x, y:rect.y, width:rect.width, height:rect.height};
    };
    return {polygon:box('.polygon-table'), surface:box('.table-surface')};
  });
  const before = await rects();
  let shaking = false;

  for (let tick = 0; tick < 360 && !shaking; tick++) {
    await page.clock.runFor(150);
    shaking = await page.locator('.arena[data-shaking="true"]').count() > 0;
  }
  expect(shaking, 'kill-moment shake').toBe(true);
  const during = await page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {x:rect.x, y:rect.y, width:rect.width, height:rect.height};
    };
    const layers = Array.from(document.querySelectorAll<HTMLElement>('.arena[data-shaking="true"] .piles, .arena[data-shaking="true"] .opponents'));

    for (const layer of layers) {
      layer.style.animation = 'none';
      void layer.offsetWidth;
      layer.style.animation = '';
    }
    const animations = layers.flatMap(layer => layer.getAnimations());
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = 64;
    }
    return {
      polygon:box('.polygon-table'), surface:box('.table-surface'),
      animations:animations.map(animation => (animation as CSSAnimation).animationName),
      seatTransform:getComputedStyle(document.querySelector<HTMLElement>('.opponents')!).transform,
    };
  });
  expect(during.animations).toContain('table-impact-shake');
  expect(during.seatTransform).not.toBe('none');
  expect(during.polygon).toEqual(before.polygon);
  expect(during.surface).toEqual(before.surface);
  await page.screenshot({path:directory + '/kill-shake-1280x800.png'});
});
