import { expect, openDetails, openMenu, reloadMenu, test, type Locator, type Page } from './fixtures';

async function englishMenu(page: Page, query = 'seed=100') {
  await openMenu(page, '/?speed=instant&' + query);
  await page.getByRole('button', {name:'English', exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
}

async function englishText(region: Locator) {
  const content = await region.evaluate(node => {
    const labels = [...node.querySelectorAll<HTMLElement>('[aria-label], [alt], [title]')]
      .filter(el => el.getClientRects().length)
      .map(el => ['aria-label','alt','title'].map(key => el.getAttribute(key) || '').join(' '));
    return [node instanceof HTMLElement ? node.innerText : node.textContent, ...labels].join('\n');
  });
  expect(content.match(/.{0,18}\p{Script=Han}.{0,18}/gu), 'visible copy and control labels').toBeNull();
}

async function fits(page: Page) {
  const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  const viewport = page.viewportSize()!;
  expect(size[0]).toBeLessThanOrEqual(viewport.width);
  expect(size[1]).toBeLessThanOrEqual(viewport.height);
  const clipped = await page.locator('.tutorial-toolbar button, .tutorial-footer button, .decision button, .responses button, .table-tools button, .end-sheet button')
    .evaluateAll(buttons => buttons.filter(button => button.clientWidth > 0 && (
      button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1
    )).map(button => button.textContent));
  expect(clipped, 'button copy must fit its control').toEqual([]);
}

async function rules(page: Page, heading: RegExp) {
  await page.keyboard.press('?');
  const popup = page.getByRole('dialog', {name:'Quick Rules', exact:true});
  await expect(popup.getByRole('heading', {name:heading})).toBeVisible();
  await englishText(popup);
  return popup;
}

const folder = 'evidence/screens/T-020b/';
for (const viewport of [{width:1280,height:800},{width:1920,height:1080}]) {
  test('T-020b English tutorial gates all ten steps and starts a real game at ' + viewport.width, async ({page}) => {
    await page.setViewportSize(viewport);
    await englishMenu(page);
    const audioRequests: string[] = [];
    page.on('request', req => {
      if (req.url().includes('/audio/')) audioRequests.push(new URL(req.url()).pathname);
    });
    await page.getByRole('button', {name:'Start Tutorial'}).click();
    const lesson = page.getByTestId('tutorial');
    const next = lesson.getByRole('button', {name:/^Next/});
    const card = (face: string) => lesson.locator('button[data-card="' + face + '"]');
    async function step(n: number) {
      await expect(lesson).toHaveAttribute('data-step', String(n));
      await englishText(lesson);
      const lines = await lesson.locator('.tutorial-lesson p').evaluate(el =>
        el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
      expect(lines).toBeLessThanOrEqual(2.05);
      await fits(page);
      if (![1,8,9].includes(n)) await expect(next).toHaveCount(0);
    }
    async function screenshot(n: number) {
      if (viewport.width === 1280) {
        await lesson.locator('.tutorial-count').evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(a => a.finished)));
        await page.screenshot({path:folder + 'tutorial-' + n + '.png'});
      }
    }
    await step(1);
    await expect(lesson.locator('.tutorial-card')).toHaveCount(7);
    await next.click();
    await step(2);
    await card('b5').click();
    await step(3);
    await expect(lesson.locator('.tutorial-counter-reel')).toHaveCSS('animation-duration', '0.4s');
    await expect(lesson.getByRole('status')).toContainText('Blue 5');
    await screenshot(3);
    await card('g3').dblclick();
    await step(3);
    await card(viewport.width === 1280 ? 'r2' : 'b5').dblclick();
    await step(4);
    await card('w-d6').dblclick();
    await step(4);
    await card('g3').click();
    await step(5);
    await expect(lesson.locator('.tutorial-meters')).toContainText('+4');
    await screenshot(5);
    await card('y-d2').dblclick();
    await step(6);
    await expect(lesson.locator('.tutorial-meters')).toContainText('+6');
    await expect(lesson.locator('.tutorial-meters')).toContainText('Locked');
    await card('b-dodge').dblclick();
    await step(7);
    await expect(lesson.locator('.tutorial-meters')).toContainText('+22');
    await screenshot(7);
    await lesson.getByRole('button', {name:'Take It',exact:true}).click();
    await step(7);
    await lesson.getByRole('button', {name:'Reveal Death Eye'}).click();
    await step(8);
    await lesson.getByRole('button', {name:'Mercy',exact:true}).click();
    const coins = page.getByRole('dialog', {name:'Quick Rules'});
    await expect(coins.getByRole('heading', {name:'Page 5 · Coins'})).toBeVisible();
    await coins.getByRole('button', {name:'Close Quick Rules'}).click();
    await next.click();
    await step(9);
    const help = await rules(page, /^Page 6 · Number Effects/);
    await help.getByRole('button', {name:'Close Quick Rules'}).click();
    await step(9);
    await next.click();
    await step(10);
    expect(audioRequests.some(path => path.endsWith('/kill.eye.m4a'))).toBe(true);
    expect(audioRequests.filter(path => path.includes('/voice/'))).toEqual([]);

    if (viewport.width === 1280) {
      await lesson.getByRole('button', {name:'Start Game'}).click();
      await expect(page.getByTestId('hand').getByRole('button')).toHaveCount(10);
    } else {
      await lesson.getByRole('button', {name:'Replay Tutorial'}).click();
      await step(1);
    }
    await reloadMenu(page);
    await expect(page.getByRole('button', {name:'Start Tutorial'})).toHaveCount(0);
    await expect(page.getByRole('button', {name:'Tutorial', exact:true})).toBeVisible();
  });
}

test('T-020b skipping mid-lesson persists and leaves the manual entry available', async ({page}) => {
  await englishMenu(page);
  await page.getByRole('button', {name:'Start Tutorial'}).click();
  await page.getByRole('button', {name:/^Next/}).click();
  await page.getByRole('button', {name:'Skip Tutorial'}).click();
  await reloadMenu(page);
  await expect(page.getByRole('button', {name:'Start Tutorial'})).toHaveCount(0);
  await page.getByRole('button', {name:'Tutorial',exact:true}).click();
  await expect(page.getByTestId('tutorial')).toHaveAttribute('data-step','1');
});

test('T-020b English hand, log, settings and number decision stay localized through Quick Rules', async ({page}) => {
  await page.setViewportSize({width:1280,height:800});
  await englishMenu(page);
  const settings = page.getByRole('button', {name:'Settings', exact:true});
  await settings.click();
  await openDetails(page.locator('.audio-panel'), 'Display');
  await page.getByRole('combobox', {name:'Table Background', exact:true}).selectOption('solid');
  await settings.click();
  await page.getByRole('button', {name:'Start Game'}).click();
  const table = page.locator('.table-page');
  const hand = page.getByTestId('hand');
  const play = page.locator('.decision[data-request="play"]');
  await expect(play).toBeVisible();
  await englishText(table);
  await fits(page);
  await page.screenshot({path:folder + 'english-table.png'});
  const red = hand.getByRole('button', {name:'Red 5',exact:true});
  await red.click();
  await englishText(table);
  const turnHelp = await rules(page, /^Page 1 · Playing a Turn/);
  await turnHelp.getByRole('button', {name:'Close Quick Rules'}).click();
  await expect(play).toBeVisible();

  const settingsButton = page.locator('.table-tools .audio-controls > button');
  const drawer = page.getByTestId('log-drawer');
  await page.locator('.log-tab').click();
  await expect(drawer).toContainText('Red 5');
  await expect(play).toBeVisible();
  await settingsButton.click();
  await openDetails(page.locator('.audio-panel'), 'Display');
  const language = page.getByRole('combobox', {name:'Language',exact:true});
  await englishText(page.locator('.audio-panel'));
  await language.selectOption('zh');
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
  await settingsButton.click();
  await page.locator('.log-tab').click();
  await expect(drawer).toContainText('你 打出 红 5');
  await settingsButton.click();
  await openDetails(page.locator('.audio-panel'), /Display|画面/);
  await page.getByRole('combobox', {name:/Language|语言/}).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByText('Rules for This Game · Change in the Main Menu', {exact:true})).toBeVisible();
  await settingsButton.click();
  await page.locator('.log-tab').click();
  await expect(drawer).toContainText('Red 5');
  await page.locator('.log-tab').click();
  await englishText(table);
  await table.locator('.log').screenshot({path:folder + 'english-log.png'});

  await hand.getByRole('button', {name:'Death Eye',exact:true}).first().click();
  await expect(page.locator('.decision')).toHaveAttribute('data-carry-main');
  await hand.getByRole('button', {name:'Blue 0',exact:true}).click();
  const confirm = page.locator('.decision[data-request="confirm"]');
  await expect(confirm).toBeVisible();
  const numberHelp = await rules(page, /^Page 6 · Number Effects/);
  await numberHelp.getByRole('button', {name:'Close Quick Rules'}).click();
  await expect(confirm).toBeVisible();
  await englishText(table);
});

test('T-027 locked response opens at the locked-card paragraph and returns to that response', async ({page}) => {
  await page.setViewportSize({width:1920,height:1080});
  await englishMenu(page, 'seed=7&bots=random');
  await page.getByRole('button', {name:'Start Game'}).click();
  const response = page.locator('.decision[data-request="respond"]');
  await expect(response).toBeVisible();
  await englishText(page.locator('.table-page'));
  await fits(page);

  await page.setViewportSize({width:1280,height:800});
  const lockedHelp = await rules(page, /^Page 2 · Chains/);
  await expect(lockedHelp.locator('[data-topic="lock"]')).toBeInViewport({ratio:1});
  await page.keyboard.press('Escape');
  await expect(response).toBeVisible();
  await response.getByRole('button', {name:/Take It/i}).click();
  await page.locator('.log-tab').click();

  await expect(page.getByTestId('log-drawer')).toContainText(/Received 0/i);
});

test('T-027 Kill Moment opens survival rules while the reveal decision is pending', async ({page}) => {
  await englishMenu(page, 'seed=4');
  await page.getByRole('button', {name:'Start Game'}).click();
  await page.locator('.responses').getByRole('button', {name:/Take It/i}).click();
  const save = page.locator('.decision[data-request="save"]');
  await expect(save).toBeVisible();
  const killHelp = await rules(page, /^Page 3 · Kill Moment/);
  await killHelp.getByRole('button', {name:'Close Quick Rules'}).click();
  await expect(save).toBeVisible();
  await englishText(page.locator('.table-page'));
});

test('T-020b English match reaches the localized results at 1920x1080', async ({page}) => {
  await page.setViewportSize({width:1920,height:1080});
  await englishMenu(page, 'seed=7&autoplay=1');
  await page.getByRole('button', {name:'Start Game'}).click();
  const results = page.locator('.end-sheet');
  await expect(results).toBeVisible({timeout:30_000});
  await englishText(results);
  await expect(results.getByRole('button', {name:'Play Again'})).toBeVisible();
  await fits(page);
});

test('T-027 opening and settings explain the configured protection length and the active variants', async ({page}) => {
  await openMenu(page, '/?speed=instant&seed=5');
  await page.getByRole('button', {name:'5 人',exact:true}).click();
  await page.getByRole('button', {name:'设置',exact:true}).click();
  const hint = '前 5 个普通回合不能发动数字效果；连锁照常，仍可能被斩杀。';
  await openDetails(page.getByRole('region', {name:'设置', exact:true}), '可选规则');
  await expect(page.getByText(hint, {exact:true})).toBeVisible();
  await page.getByRole('button', {name:'设置',exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  const table = page.locator('.table-page');
  await expect(table.getByText(hint, {exact:true})).toBeVisible();
  await table.getByRole('button', {name:'设置',exact:true}).click();
  const settings = table.locator('.game-settings');
  await expect(settings.getByText('本局规则 · 回菜单可改', {exact:true})).toBeVisible();
  await openDetails(table.locator('.audio-panel'), '本局规则');
  const protection = settings.getByRole('checkbox', {name:'首轮保护'});
  await expect(protection).toBeChecked();
  await expect(protection).toBeDisabled();
});
