import { expect, openDetails, openMenu, reloadMenu, test } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type:'json'};

for (const viewport of [{width:1280,height:800},{width:1920,height:1080}]) {
  for (const skin of ['comic','vintage']) {
    test('T-010 菜单、对局、斩杀与结果 '+skin+' '+viewport.width, async ({page}) => {
      test.setTimeout(150_000);
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.setViewportSize(viewport);
      await page.emulateMedia({reducedMotion:'no-preference'});

      await openMenu(page, '/?seed=510&speed=fast&autoplay=1');
      if (skin === 'vintage') {
        await openDetails(page, '高级');
        await page.getByRole('combobox', {name:'皮肤', exact:true}).selectOption('vintage');
      }
      await expect(page.locator('html')).toHaveAttribute('data-skin',skin);
      async function capture(scene: string) {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({path:'evidence/screens/T-010/'+skin+'-'+viewport.width+'x'+viewport.height+'-'+scene+'.png'});
      }
      await expect(page.getByRole('button',{name:'开始对局'})).toBeInViewport();
      await capture('menu');
      await page.getByRole('button',{name:'开始对局'}).click();
      await page.waitForFunction(() => !!document.querySelector('[data-effect="cardPlayed"][data-hit]'),
        undefined, {polling:'raf', timeout:45_000});
      const bounds = async (selector:string) => (await page.locator(selector).first().boundingBox())!;
      const arena = await bounds('.arena'), hand = await bounds('.hand'), decision = await bounds('.decision');
      expect(arena.y + arena.height).toBeLessThanOrEqual(decision.y);

      const overlapX = Math.min(decision.x + decision.width, hand.x + hand.width) - Math.max(decision.x, hand.x);
      const overlapY = Math.min(decision.y + decision.height, hand.y + hand.height) - Math.max(decision.y, hand.y);
      expect(overlapX <= 1 || overlapY <= 1, 'decision panel and hand do not overlap').toBe(true);
      expect(hand.y + hand.height).toBeLessThanOrEqual(viewport.height);
      await capture('table');
      const kill = page.locator('[data-effect="killMoment"][data-hit="kill.moment"] .fx-word');
      await page.waitForFunction(() => {
        const word = document.querySelector('[data-effect="killMoment"][data-hit="kill.moment"] .fx-word');
        return word && Number(getComputedStyle(word).opacity) > .8;
      }, undefined, {polling:'raf', timeout:80_000});
      await expect(kill).toBeInViewport();
      await capture('kill');
      await expect(page.getByTestId('result-seed')).toHaveText('510',{timeout:90_000});
      await expect(page.getByRole('button',{name:'再来一局'})).toBeInViewport();
      await capture('result');
      expect(errors).toEqual([]);
    });
  }
}

test('G-13 速查暂停与继续、牌面和本局规则', async ({page}) => {
  await openMenu(page, '/?seed=110&autoplay=1&speed=medium');
  await page.getByRole('button',{name:'开始对局'}).click();

  await expect(page.getByTestId('events')).toContainText('回合', {timeout: 20_000});
  await page.keyboard.press('?');
  const help = page.getByRole('dialog',{name:'规则速查'});
  const log = page.getByTestId('events');
  const frozen = await log.textContent();
  await help.getByRole('button',{name:'卡牌速查'}).click();
  await expect(help.locator('tbody tr:has(img)')).toHaveCount(12);
  await help.getByRole('button',{name:'可选规则'}).click();
  await expect(help.locator('[data-enabled]')).toHaveText(/首轮保护/);
  await page.waitForTimeout(2000);
  expect(await log.textContent()).toBe(frozen);
  await page.keyboard.press('Escape');
  await expect.poll(() => log.textContent()).not.toBe(frozen);
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  await page.getByRole('button',{name:'规则速查'}).click();
  await help.getByRole('button',{name:'关闭速查'}).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('G-12/G-15 刷新还原显示、规则与音频设置，对局内换肤保留手牌', async ({page}) => {
  await openMenu(page, '/?seed=5');
  const settings = page.getByRole('button',{name:'设置',exact:true});
  await settings.click();
  const panel = page.locator('.audio-panel');
  await openDetails(panel, '画面');
  await panel.getByRole('button',{name:'上海复古'}).click();
  await panel.getByLabel('对局速度').selectOption('fast');
  await openDetails(panel, '可选规则');
  await openDetails(panel, '声音与电台');
  for (const label of ['减少动态','押注加码','背水上限 5','静音']) await panel.getByLabel(label).check();
  for (const label of ['复古做旧叠加','首轮保护','英文解说']) await panel.getByLabel(label).uncheck();
  const radio = panel.getByRole('combobox', {name:'电台', exact:true});
  await expect(radio.locator('option')).toHaveCount(manifest.stations.length);
  await radio.selectOption({index:2});
  const station = await radio.inputValue();
  await panel.getByLabel('音效包').selectOption('glass');
  const sliders = panel.getByRole('slider');
  for (const slider of await sliders.all()) await slider.press('End');
  await reloadMenu(page);
  await expect(page.locator('html')).toHaveAttribute('data-skin','vintage');
  await expect(page.locator('html')).toHaveAttribute('data-aging','false');
  await settings.click();
  await openDetails(panel, '画面');
  await openDetails(panel, '可选规则');
  await openDetails(panel, '声音与电台');
  await expect(panel.getByLabel('对局速度')).toHaveValue('fast');
  for (const label of ['减少动态','押注加码','背水上限 5','静音']) await expect(panel.getByLabel(label)).toBeChecked();
  for (const label of ['复古做旧叠加','首轮保护','英文解说']) await expect(panel.getByLabel(label)).not.toBeChecked();
  await expect(radio).toHaveValue(station);
  await expect(panel.getByLabel('音效包')).toHaveValue('glass');
  for (const slider of await sliders.all()) await expect(slider).toHaveValue('100');
  await settings.click();
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.locator('[data-request="play"]')).toBeVisible();
  const hand = page.getByTestId('hand');

  const parked = async () => {
    await page.mouse.move(1,1);
    await expect(hand.locator('[data-hovered]')).toHaveCount(0);
    return hand.innerHTML();
  };
  const before = await parked();
  await settings.click();
  await expect(panel.getByText('本局规则 · 回菜单可改')).toBeVisible();
  await openDetails(panel, '本局规则');
  await openDetails(panel, '画面');
  for (const label of ['押注加码','首轮保护','背水上限 5']) await expect(panel.getByLabel(label)).toBeDisabled();
  await panel.getByRole('button',{name:'漫画宇宙'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin','comic');
  expect(await parked()).toBe(before);
  await settings.click();
  await page.keyboard.press('?');
  await page.getByRole('button',{name:'可选规则'}).click();
  await expect(page.locator('tr[data-enabled] th')).toHaveText(['押注加码','背水上限 5']);
});
