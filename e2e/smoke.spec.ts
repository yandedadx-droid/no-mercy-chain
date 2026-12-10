import { expect, test } from './fixtures';

for (const language of [
  {locale:'zh-CN', title:'No Mercy 连锁版', enter:'按任意键开始', launch:'开始对局'},
  {locale:'en-US', title:'No Mercy: Chain Edition', enter:'Press Any Key', launch:'Start Game'},
] as const) {
  test.describe(language.locale, () => {
    test.use({locale:language.locale});

    test('首页显示本地化标题并加载所有预览牌面', async ({page}) => {
      await page.goto('/');
      await expect(page).toHaveTitle(language.title);
      const loading = page.locator('.loading-screen');
      await expect(loading).toHaveAttribute('data-phase', /^(loading|intro|ready)$/);

      await expect(loading).toHaveAttribute('data-phase', 'ready', {timeout: 15_000});
      for (const key of ['r7', 'w-d10', 'w-parry8', 'w-laststand', 'w-deatheye', 'back']) {
        const face = loading.locator(`img[src$="/cards/${key}.jpg"]`);
        await expect(face).toBeVisible();
        await expect.poll(() => face.evaluate(image =>
          image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0)).toBe(true);
      }
      const prompt = loading.getByTestId('loading-continue');
      await expect(prompt).toContainText(language.enter);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', {name:language.title, exact:true})).toBeVisible();
      await expect(page.getByRole('button', {name:new RegExp(language.launch)})).toBeVisible();
    });
  });
}
