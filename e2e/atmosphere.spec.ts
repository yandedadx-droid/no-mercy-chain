import { expect, openDetails, openMenu, reloadMenu, test, type Page } from './fixtures';

async function openTable(page:Page, seed:number, reduced = false) {
  await page.setViewportSize({width:1280,height:800});
  await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
  await openMenu(page, '/?debug=1&autoplay=1&speed=medium&seed='+seed);
  await page.getByRole('button',{name:'开始对局'}).click();
}

test('T-017 死亡之眼开眼时保留决策区，结束看牌后退场', async ({page}) => {
  test.setTimeout(85_000);

  await openTable(page,26);
  const eye = page.getByTestId('death-eye-scene');
  await expect(eye).toBeVisible({timeout:65_000});
  await page.waitForFunction(()=>{
    const scene=document.querySelector('[data-testid="death-eye-scene"]');
    return scene && Number(getComputedStyle(scene).opacity)>.75;
  });
  await expect(eye).toHaveCSS('pointer-events','none');
  await expect(page.getByTestId('hand')).toBeInViewport();
  await page.screenshot({path:'evidence/screens/T-017/death-eye.png'});
  await expect(page.getByTestId('events')).toContainText('死亡之眼');
  await expect(eye).toHaveCount(0,{timeout:25_000});
});

for (const reduced of [false,true]) {
  test('RV-021 强力牌入手事件只点亮新牌 · ' + (reduced ? '减少动态' : '正常动态'), async ({page}, info) => {
    await page.setViewportSize({width:1280,height:800});
    await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'});
    await openMenu(page,'/?debug=1&autoplay=1&speed=medium&seed=65');

    const receipt = page.evaluate(() => new Promise<{
      marked:number[]; acquired:number[]; animation:string; inViewport:boolean; turn:number
    }>(resolve => {
      const observer = new MutationObserver(() => {
        const face = document.querySelector<HTMLElement>('.hand-card[data-power="true"] .face');
        if (!face) return;
        const state = window.readTableForTest?.();
        const draw = state?.log[0]?.event;
        if (!state?.view || draw?.type !== 'drew' || !draw.privateTo || draw.seat !== state.view.seat) return;
        const box = face.getBoundingClientRect();
        observer.disconnect();
        resolve({marked:[...document.querySelectorAll<HTMLElement>('.hand-card[data-power="true"]')].map(c=>Number(c.dataset.cardId)),
          acquired:draw.privateTo.cards.map(c=>c.id),animation:getComputedStyle(face).animationName,
          inViewport:box.left>=0 && box.right<=innerWidth+1 && box.top>=0 && box.bottom<=innerHeight+1,
          turn:state.view.normalTurns});
      });
      observer.observe(document.body,{attributes:true,attributeFilter:['data-power'],childList:true,subtree:true});
    }));
    await page.getByRole('button',{name:'开始对局'}).click();
    const sample = await receipt;
    expect(sample.turn).toBe(2);
    expect(sample.marked).toEqual(sample.acquired);
    expect(sample.marked).toEqual([86]);
    expect(sample.inViewport).toBe(true);
    expect(sample.animation).toMatch(reduced ? /^none$/ : /power/);
    await info.attach('power-receipt.json',{body:JSON.stringify(sample),contentType:'application/json'});
    if (!reduced) await info.attach('power.png',{body:await page.screenshot(),contentType:'image/png'});
  });
}

test('T-017 强度曲线与本局彩蛋能从诊断面板读出', async ({page}) => {
  test.setTimeout(55_000);
  await openTable(page,3);
  await page.locator('.fx-readings summary').click();
  const panel=page.getByRole('region',{name:'牌局强度与彩蛋'});
  await expect(panel).toContainText('出牌变奏',{timeout:30_000});
  await expect(panel.getByRole('img',{name:/强度曲线/}).locator('polyline')).toHaveAttribute('points',/\d+,\d+.* \d+,\d+/);
});

test('T-017 正常速度十秒内保持 60 Hz 目标帧时', async ({page}) => {
  test.setTimeout(40_000);
  await openTable(page,3);
  const frames = await page.evaluate(()=> new Promise<number[]>(resolve=>{
    const samples:number[]=[];
    let start=0, previous=0;
    function tick(now:number) {
      if (!start) start=now;
      if (previous) samples.push(now-previous);
      previous=now;
      if (now-start>=10_000) resolve(samples.sort((a,b)=>a-b));
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }));
  expect(frames[Math.floor(frames.length*.5)]).toBeLessThanOrEqual(17);
  expect(frames[Math.ceil(frames.length*.95)-1]).toBeLessThanOrEqual(20);
});

test('T-017 最后一张传说牌获胜保留结果页印章', async ({page}) => {
  await openMenu(page, '/?debug=1&autoplay=1&speed=instant&seed=57');
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.getByTestId('result-seed')).toHaveText('57',{timeout:15_000});
  const stamp=page.locator('.end-sheet [data-result-stamp="photofinish"]');
  await expect(stamp).toBeVisible();
  await page.screenshot({path:'evidence/screens/T-017/photofinish.png'});
});

test('T-017 两套皮肤的牌桌背景可固定并刷新，跨皮肤恢复随机', async ({page}) => {
  await openMenu(page, '/?seed=65&speed=medium');
  const settings = page.getByRole('button', {name:'设置', exact:true});
  const panel = page.getByRole('region', {name:'设置', exact:true});
  const mode = panel.getByRole('combobox', {name:'牌桌背景', exact:true});
  const images = panel.getByRole('combobox', {name:'牌桌图片', exact:true});
  const dim = panel.getByRole('slider', {name:/背景暗度/});
  await settings.click();
  await openDetails(panel, '画面');
  await mode.selectOption('fixed');
  await expect(images.locator('option')).toHaveCount(8);
  await images.selectOption('comic-skyline');
  await dim.press('Home');
  await dim.press('ArrowRight');
  const level = await dim.inputValue();
  await panel.getByRole('button', {name:'上海复古', exact:true}).click();
  await expect(mode).toHaveValue('random');
  await mode.selectOption('fixed');
  await expect(images.locator('option')).toHaveCount(12);
  await images.selectOption('vintage-neon-night');
  await reloadMenu(page);
  await settings.click();
  await openDetails(panel, '画面');
  await expect(images).toHaveValue('vintage-neon-night');
  await expect(dim).toHaveValue(level);
  await panel.getByRole('button', {name:'漫画宇宙', exact:true}).click();
  await expect(mode).toHaveValue('random');
  await mode.selectOption('fixed');
  await images.selectOption('comic-skyline');
  await reloadMenu(page);
  await settings.click();
  await openDetails(panel, '画面');
  await expect(images).toHaveValue('comic-skyline');
  await settings.click();
  await page.getByRole('button', {name:'开始对局'}).click();
  await expect.poll(() => page.locator('.arena').evaluate(node =>
    getComputedStyle(node, '::after').backgroundImage)).toContain('/backgrounds/comic/skyline.webp');
  const dimensions = await page.evaluate(async () => {
    const image = new Image();
    image.src = new URL('backgrounds/comic/skyline.webp', document.baseURI).href;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  expect(dimensions).toEqual([1920,1080]);
  await page.screenshot({path:'evidence/screens/T-017/background.png'});
});

test('T-017 等待手动选择时可以打瞌睡，键盘唤醒后会重新计时',async ({page})=>{
  await openMenu(page, '/?seed=100&speed=instant');
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  const hand=page.getByTestId('hand');
  await expect(hand).toHaveAttribute('data-hand-idle','true',{timeout:10_000});
  await page.keyboard.press('Tab');
  await expect(hand).not.toHaveAttribute('data-hand-idle','true');
  await expect(hand).toHaveAttribute('data-hand-idle','true',{timeout:10_000});
});

test('T-017 背水击中时手牌和弃牌堆的独立符号层按次序起跳',async ({page})=>{

  test.setTimeout(100_000);
  await openTable(page,3);
  await page.waitForFunction(()=>{
    const beat=document.querySelector('[data-last-stand="true"][data-hit="kill.laststand"]');
    const symbol=document.querySelector('.hand-card .card-symbol-layer');
    return beat && symbol && getComputedStyle(symbol).animationName.includes('symbol');
  },undefined,{polling:'raf',timeout:60_000});
  const hand=page.locator('.hand-card .card-symbol-layer');
  const delays=await hand.evaluateAll(elements=>elements.map(el=>getComputedStyle(el).animationDelay));
  expect(new Set(delays).size).toBeGreaterThan(1);
  await expect(page.locator('.discard-anchor .card-symbol-layer').first()).toHaveCSS('animation-name',/symbol/);
  await page.screenshot({path:'evidence/screens/T-017/last-stand.png'});
});
