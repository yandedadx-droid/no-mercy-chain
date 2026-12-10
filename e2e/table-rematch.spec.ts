import { expect, openDetails, openMenu, test, type Page } from './fixtures';

async function exported(page:Page) {
  const next = page.waitForEvent('download');
  await page.getByRole('button',{name:'导出对局日志',exact:true}).click();
  const stream = await (await next).createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString()) as {
    config:{rules:{firstRoundProtection:boolean};players:number}; decisions:unknown[]; events:unknown[];
  };
}

test('T-027/20 改规则再开保留其余设置，普通重开继承原局规则', async ({page}) => {
  await openMenu(page,'/?autoplay=1&speed=instant&seed=159');
  await page.getByRole('button',{name:'3 人',exact:true}).click();
  await openDetails(page, '高级');
  await page.locator('.start-menu').getByRole('combobox',{name:'皮肤',exact:true}).selectOption('vintage');
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.locator('.end-sheet')).toBeVisible({timeout:20_000});
  const first = await exported(page);
  expect(first.config.rules.firstRoundProtection).toBe(true);
  await page.getByRole('button',{name:'改规则再开'}).click();
  await expect(page.getByRole('button',{name:'3 人',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('html')).toHaveAttribute('data-skin','vintage');
  await page.getByRole('button',{name:'设置',exact:true}).click();
  const settings = page.getByRole('region',{name:'设置',exact:true});
  await expect(settings.getByRole('combobox',{name:'对局速度'})).toHaveValue('instant');
  await openDetails(settings, '可选规则');
  await settings.getByRole('checkbox',{name:/首轮保护/}).uncheck();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.locator('.end-sheet')).toBeVisible({timeout:20_000});
  expect((await exported(page)).config).toMatchObject({players:3,rules:{firstRoundProtection:false}});
  await page.getByRole('button',{name:'再来一局'}).click();
  await expect(page.locator('.end-sheet')).toBeVisible({timeout:20_000});
  expect((await exported(page)).config.rules.firstRoundProtection).toBe(false);
  expect(first.config.rules.firstRoundProtection).toBe(true);
});

test('T-024 高档计算经 Worker，与相同种子的现有策略逐条一致',async ({page}) => {
  let workers = 0;
  page.on('worker',() => { workers++; });
  await page.addInitScript(() => {
    const mode = new URLSearchParams(location.search).get('workerTest');
    if (mode === 'unavailable') Object.defineProperty(window,'Worker',{value:undefined});
    if (mode === 'denied') Object.defineProperty(window,'Worker',{value:class {
      constructor() { throw new DOMException('Worker construction denied','SecurityError'); }
    }});
  });
  async function run(mode:string) {
    await openMenu(page,'/?autoplay=1&speed=instant&seed=57&workerTest='+mode);
    await page.locator('.start-menu select').filter({has:page.locator('option[value="expert"]')}).selectOption('expert');
    await page.getByRole('button',{name:'开始对局'}).click();
    await expect(page.locator('.end-sheet')).toBeVisible({timeout:20_000});
    return exported(page);
  }
  const staged = await run('available');
  expect(workers).toBe(1);
  for (const mode of ['unavailable','denied']) {
    const baseline = await run(mode);
    expect(workers).toBe(1);
    expect(staged.decisions).toEqual(baseline.decisions);
    expect(staged.events).toEqual(baseline.events);
  }
});
