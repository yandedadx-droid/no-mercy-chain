import { mkdir } from 'node:fs/promises';
import { expect, openMenu, reloadMenu, test, type Locator, type Page } from './fixtures';

const folder = 'evidence/screens/T-034/';

async function chooseLocale(page: Page, locale: 'zh' | 'en') {
  if (locale === 'en') {
    await page.getByRole('button', {name: 'English', exact: true}).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  }
}

async function openTutorial(page: Page, locale: 'zh' | 'en') {
  await openMenu(page, '/?speed=instant&seed=100');
  await chooseLocale(page, locale);

  await page.locator('.start-menu__tutorial > button').first().click();
  const tutorial = page.getByTestId('tutorial');
  await expect(tutorial).toBeVisible();
  return tutorial;
}

async function jump(page: Page, chapter: number) {
  await page.locator(`[data-chapter-jump="${chapter}"]`).click();
  await expect(page.getByTestId('tutorial')).toHaveAttribute('data-chapter', String(chapter));
}

async function fits(page: Page) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  const viewport = page.viewportSize()!;
  expect(size.width).toBeLessThanOrEqual(viewport.width);
  expect(size.height).toBeLessThanOrEqual(viewport.height);
}

async function inside(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box, 'element has a box').not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
}

async function screenshot(page: Page, name: string) {
  await mkdir(folder, {recursive: true});
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction(() => [...document.images].every(image => image.complete));
  await page.screenshot({path: folder + name + '.png'});
}

for (const viewport of [{width: 1280, height: 720}, {width: 1920, height: 1080}]) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`T-034 Chinese tutorial pages by card type, jumps, completes 04 and skips at 15 ${size}`, async ({page}) => {
    await page.setViewportSize(viewport);
    const voice: string[] = [];
    page.on('request', request => { if (request.url().includes('/voice/')) voice.push(request.url()); });
    const tutorial = await openTutorial(page, 'zh');
    await fits(page);
    await expect(tutorial).toHaveAttribute('data-chapter', '1');
    const step = page.getByTestId('tutorial-step-number');
    await expect(step).toContainText('01');
    await expect(step).toContainText('15');
    const fontSize = await step.locator('b').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize, 'big step number').toBeGreaterThanOrEqual(30);
    await expect(page.locator('[data-skip]')).toBeVisible();
    await inside(page, page.getByTestId('tutorial-chapter-panel'));
    const tiles = page.getByTestId('tutorial-card-tile');
    expect(await tiles.count()).toBeGreaterThan(0);
    for (const tile of await tiles.all()) await inside(page, tile);
    await screenshot(page, `tutorial-zh-01-${size}`);

    await page.locator('[data-nav="next"]').click();
    await expect(tutorial).toHaveAttribute('data-chapter', '2');
    await page.locator('[data-nav="prev"]').click();
    await expect(tutorial).toHaveAttribute('data-chapter', '1');

    for (let chapter = 1; chapter <= 15; chapter++) {
      await jump(page, chapter);
      await inside(page, page.getByTestId('tutorial-chapter-panel'));
      const overflow = await page.locator('.tutorial-chapter-heading h1').evaluate(el => el.scrollWidth - el.clientWidth);
      expect(overflow, `chapter ${chapter} title fits its column`).toBeLessThanOrEqual(1);
      for (const tile of await page.getByTestId('tutorial-card-tile').all()) await inside(page, tile);
      const practicePanel = page.getByTestId('tutorial-practice');
      if (await practicePanel.count()) await inside(page, practicePanel);
      await fits(page);
    }

    await jump(page, 4);
    await expect(page.locator('[data-chapter-jump="4"]')).toHaveAttribute('aria-current', 'step');
    const practice = page.getByTestId('tutorial-practice');
    await expect(practice).toBeVisible();
    await inside(page, practice);
    await expect(practice).toContainText('红反');
    await expect(practice.locator('button[data-card="g-d2"]')).toBeVisible();
    await practice.locator('button[data-card="r-d2"]').click();
    await expect(practice.locator('[role="status"]')).toHaveAttribute('data-feedback', 'done');
    await expect(practice.locator('[role="status"]')).toContainText('做对了');
    await expect(page.locator('[data-chapter-jump="4"]')).toHaveAttribute('data-done', 'true');
    await screenshot(page, `tutorial-zh-04-${size}`);

    await jump(page, 15);
    await expect(practice).toBeVisible();
    await expect(practice).toContainText('26');
    await inside(page, practice);
    await expect(page.locator('[data-skip]')).toBeVisible();
    await screenshot(page, `tutorial-zh-15-${size}`);

    await page.locator('[data-skip]').click();
    await expect(page.getByTestId('start-menu')).toBeVisible();
    await expect(page.getByTestId('tutorial')).toHaveCount(0);
    expect(voice, 'the tutorial never requests voice audio').toEqual([]);
  });

  test(`T-034 English tutorial shows English chapter copy and card-tile names ${size}`, async ({page}) => {
    await page.setViewportSize(viewport);
    const tutorial = await openTutorial(page, 'en');
    await fits(page);
    await expect(tutorial).toHaveAttribute('data-chapter', '1');
    await expect(page.locator('.tutorial-chapter-heading h1')).toHaveText('Goal & Turn');
    await expect(page.locator('.tutorial-chapter-heading .tutorial-label')).toHaveText('The "GOAL"');
    const body = await page.locator('.tutorial-copy').innerText();
    expect(body).not.toMatch(/\p{Script=Han}/u);
    await expect(page.getByTestId('tutorial-card-tile').first().locator('.tutorial-card-names b'))
      .toHaveText(/^[A-Z0-9 +]+$/);

    await jump(page, 3);
    await expect(page.locator('.tutorial-chapter-heading h1')).toHaveText('Draw Cards +2 / +4 / Wild +6 / +10');
    const overflow = await page.locator('.tutorial-chapter-heading h1').evaluate(el => el.scrollWidth - el.clientWidth);
    expect(overflow, 'chapter 03 English title fits its column').toBeLessThanOrEqual(1);
    await expect(page.getByTestId('tutorial-practice')).toContainText('green +4');
    await inside(page, page.getByTestId('tutorial-chapter-panel'));
    for (const tile of await page.getByTestId('tutorial-card-tile').all()) await inside(page, tile);
    await screenshot(page, `tutorial-en-03-${size}`);

    await jump(page, 11);
    await expect(page.locator('.tutorial-lines')).toContainText('never carry a card');
    await jump(page, 12);
    await expect(page.locator('.tutorial-lines')).toContainText('never carry a card');
    await page.locator('[data-skip]').click();
    await expect(page.getByTestId('start-menu')).toBeVisible();
  });
}

for (const locale of ['zh', 'en'] as const) {
  test(`T-034 skipping mid-lesson persists across a reload and the manual entry reopens chapter 1 (${locale})`, async ({page}) => {
    const copy = locale === 'zh'
      ? {begin: '开始教学', skip: '跳过教学', manual: '新手教学'}
      : {begin: 'Start Tutorial', skip: 'Skip Tutorial', manual: 'Tutorial'};
    await page.setViewportSize({width: 1280, height: 720});
    await openMenu(page, '/?speed=instant&seed=100');
    await chooseLocale(page, locale);
    await expect(page.getByRole('button', {name: copy.begin, exact: true})).toBeVisible();
    await page.getByRole('button', {name: copy.begin, exact: true}).click();
    const tutorial = page.getByTestId('tutorial');
    await expect(tutorial).toBeVisible();
    await expect(tutorial).toHaveAttribute('data-chapter', '1');
    await expect(page.locator('[data-skip]')).toHaveText(copy.skip);
    await page.locator('[data-nav="next"]').click();
    await expect(tutorial).toHaveAttribute('data-chapter', '2');
    await page.locator('[data-skip]').click();
    await expect(page.getByTestId('start-menu')).toBeVisible();
    await expect(page.getByTestId('tutorial')).toHaveCount(0);

    await reloadMenu(page);
    await expect(page.getByRole('button', {name: copy.begin, exact: true})).toHaveCount(0);
    await expect(page.locator('.start-menu__tutorial section')).toHaveCount(0);
    const manual = page.locator('.start-menu__tutorial > button').first();
    await expect(manual).toHaveText(copy.manual);
    await manual.click();
    await expect(page.getByTestId('tutorial')).toHaveAttribute('data-chapter', '1');
    await expect(page.getByTestId('tutorial-step-number')).toContainText('01');
  });
}
