import { expect, test as base, type Locator, type Page } from '@playwright/test';

export { expect };
export type { Locator, Page };

const browserTest = process.env.E2E_BROWSER === 'bundled' && process.platform === 'darwin' ? base.extend({
  context: async ({playwright, launchOptions}, use) => {
    const browser = await playwright.chromium.launch(launchOptions);
    try {

      const context = await browser.newContext();
      try { await use(context); } finally { await context.close(); }
    } finally { await browser.close(); }
  },
}) : base;

export const test = browserTest.extend({
  locale: 'zh-CN',
  page: async ({page}, use) => {
    const errors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text() + ' ' + message.location().url);
    });
    page.on('pageerror', error => errors.push(error.message));
    await use(page);
    expect(errors, '浏览器控制台错误及未捕获异常').toEqual([]);
  },
});

export async function enterMenu(page: Page) {
  const loading = page.locator('.loading-screen');
  await loading.waitFor({state:'visible'});
  await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
  await expect(loading.getByTestId('loading-continue')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.start-menu')).toBeVisible();
}

export async function openMenu(page: Page, url: string) {

  await page.goto(/[?&]bots=/.test(url) ? url : url + (url.includes('?') ? '&' : '?') + 'bots=legacy');
  await enterMenu(page);
}

export async function reloadMenu(page: Page) {
  await page.reload();
  await enterMenu(page);
}

export async function openDetails(scope: Page | Locator, name: string | RegExp) {
  const summary = scope.locator('summary').filter({hasText: name}).first();
  await summary.waitFor({state: 'visible'});
  const open = await summary.evaluate(element => (element.parentElement as HTMLDetailsElement).open);
  if (!open) await summary.click();
  await expect.poll(() => summary.evaluate(element => (element.parentElement as HTMLDetailsElement).open)).toBe(true);
}
