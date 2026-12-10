import { expect, openDetails, openMenu, test } from './fixtures';

test('T-021 生产构建的背景缩略图和桌面取自同一张可解码图片', async ({page}) => {
  await openMenu(page, '/?speed=instant&seed=100');
  await page.getByRole('button', {name:'设置',exact:true}).click();
  const settings = page.getByRole('region', {name:'设置', exact:true});
  await openDetails(settings, '画面');
  await settings.getByRole('combobox', {name:'牌桌背景', exact:true}).selectOption('fixed');
  const imageChoice = settings.getByRole('combobox', {name:'牌桌图片', exact:true});
  await imageChoice.selectOption('comic-skyline');
  const thumb = imageChoice.locator('..').locator('img');
  await expect(thumb).toBeVisible();
  const expected = new URL('backgrounds/comic/skyline.webp', page.url()).href;
  expect(await thumb.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return [image.currentSrc, image.naturalWidth, image.naturalHeight];
  })).toEqual([expected, 1920, 1080]);
  await page.getByRole('button', {name:'设置',exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  const actual = await page.locator('.arena').evaluate(node => {
    const style = getComputedStyle(node,'::after');
    return style.backgroundImage.match(/url\("([^"]+)"\)/)?.[1];
  });
  expect(actual).toBe(expected);
  const size = await page.evaluate(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return [image.naturalWidth,image.naturalHeight];
  }, expected);
  expect(size).toEqual([1920,1080]);
});
