import { writeFile } from 'node:fs/promises';
import { expect, openDetails, openMenu, reloadMenu, test, type Page } from './fixtures';

function browserErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}
for (const viewport of [{width:1280,height:800},{width:1920,height:1080}]) {
  test('T-015 牌桌、暂停、减少动态与六段截图 '+viewport.width, async ({page}) => {
    test.setTimeout(180_000);
    const errors = browserErrors(page);
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion:'no-preference'});

    await openMenu(page, '/?seed=1841&autoplay=1&speed=medium');
    await page.getByRole('button',{name:'开始对局'}).click();
    const capture = (name:string) => page.screenshot({path:'evidence/screens/T-015/'+viewport.width+'-'+name+'.png'});
    async function reach(selector: string) {
      await page.waitForFunction(css => !!document.querySelector(css),selector,{polling:'raf',timeout:90_000});
      return page.locator(selector).first();
    }
    const tools = page.getByRole('navigation',{name:'牌桌工具'});
    await expect(tools.getByRole('button')).toHaveCount(2);
    await expect(page.locator('.table-page header')).toHaveCount(0);
    await tools.getByRole('button',{name:'设置'}).click();
    await openDetails(page.locator('.audio-panel'), '画面');
    const reduced = page.getByLabel('减少动态');
    await reduced.check();
    await expect(page.locator('.hand-card img').first()).toHaveCSS('animation-name','none');
    await reduced.uncheck();
    await tools.getByRole('button',{name:'设置'}).click();
    await tools.getByRole('button',{name:'暂停'}).click();
    const log = page.getByTestId('events');
    const frozen = await log.textContent();
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve,5000)));
    expect(await log.textContent()).toBe(frozen);
    await page.getByRole('button',{name:'继续',exact:true}).click();

    await reloadMenu(page);
    await page.getByRole('button',{name:'开始对局'}).click();
    await expect(page.locator('.deal-progress output')).toHaveText(/^[1-9]\d* \/ 40$/);
    await expect(page.locator('[data-effect="gameStarted"] .fx-flight')).toHaveCount(40);
    await capture('01-deal');
    await reach('[data-effect="cardPlayed"][data-hit="card.play"]');
    await capture('02-landing');
    await reach('[data-chain="true"] [data-light="chain"]');
    await capture('03-chain');
    await expect(page.locator('.hand-title')).toHaveAttribute('data-out','false');
    await expect(page.locator('.hand-card').first()).toBeVisible();
    const box = async (selector:string) => (await page.locator(selector).first().boundingBox({timeout:1500}))!;
    const hand = await box('.hand'), decision = await box('.decision');

    const faceHeight = await page.locator('.hand-card img').first().evaluate(element => element.clientHeight);
    expect(faceHeight).toBeGreaterThanOrEqual(viewport.height===800 ? 130 : 175);
    expect(faceHeight).toBeLessThanOrEqual(viewport.height===800 ? 150 : 205);

    expect(decision.x).toBeGreaterThanOrEqual(hand.x + hand.width - 1);
    expect(hand.y+hand.height).toBeLessThanOrEqual(viewport.height);

    const chain = await box('.chain'), polygon = await box('.polygon-table'), piles = await box('.piles');
    expect(piles.x+piles.width).toBeLessThanOrEqual(polygon.x+1);
    expect(chain.x).toBeGreaterThanOrEqual(polygon.x-1);
    expect(chain.x+chain.width).toBeLessThanOrEqual(polygon.x+polygon.width+1);
    expect(polygon.y+polygon.height).toBeLessThanOrEqual(decision.y);
    expect(chain.y+chain.height).toBeLessThan(decision.y);
    expect(await page.evaluate(() => document.documentElement.scrollHeight<=innerHeight && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await reach('[data-effect="killMoment"][data-hit="kill.moment"]');
    await capture('04-kill');
    const back = await reach('[data-effect="flipped"] .peel-back');

    await back.evaluate(el => {
      const animation = el.getAnimations()[0];
      animation.pause();
      animation.currentTime = Number(animation.effect!.getTiming().duration)*.55;
    });
    await capture('05-peel');
    await reach('.end-sheet .rim');
    await capture('06-result');
    expect(errors).toEqual([]);
  });
}

test('T-015 正常速度完整自动局的同步差与十秒帧时', async ({page},info) => {
  test.setTimeout(120_000);
  const errors = browserErrors(page);
  await page.setViewportSize({width:1280,height:800});
  await openMenu(page, '/?debug=1&seed=84&speed=medium&autoplay=1');
  const samples = await page.evaluateHandle(() => {
    const deltas:number[] = [], frames:number[] = [], idleFrames:number[] = [];
    let idlePrevious = 0;
    const audio = {scheduled:0};
    window.addEventListener('table-audio-peak',() => audio.scheduled++);
    window.addEventListener('table-impact', e => deltas.push((e as CustomEvent<{delta:number}>).detail.delta));
    let first = 0, previous = 0;
    function tick(t:number) {
      if (document.querySelector('.table-page')) {
        if (!first) first = t;
        if (previous) frames.push(t-previous);
        previous=t;
        if (t-first>=10_000) return;
      } else {
        if (idlePrevious) idleFrames.push(t-idlePrevious);
        idlePrevious = t;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    return {deltas,frames,idleFrames,audio};
  });
  await expect.poll(() => samples.evaluate(s => s.idleFrames.length)).toBeGreaterThanOrEqual(30);
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.getByTestId('result-seed')).toHaveText('84',{timeout:110_000});
  const {deltas,frames,idleFrames,audio} = await samples.jsonValue();
  expect(deltas.length).toBeGreaterThan(40);
  expect(frames.reduce((a,b)=>a+b,0)).toBeGreaterThanOrEqual(10_000);
  const ordered = deltas.map(Math.abs).sort((a,b)=>a-b);
  const median = (ordered[Math.floor((ordered.length-1)/2)]+ordered[Math.floor(ordered.length/2)])/2;
  const max = ordered.at(-1)!;
  const syncP95 = ordered[Math.ceil(ordered.length*.95)-1];
  const frameP95 = [...frames].sort((a,b)=>a-b)[Math.ceil(frames.length*.95)-1];
  const report = {seed:84,viewport:[1280,800],speed:'medium',samples:deltas.length,scheduled:audio.scheduled,median,max,syncP95,frameP95,frames,idleFrames,deltas,errors};
  const path = info.outputPath('T-015-sync-frames.json');
  await writeFile(path,JSON.stringify(report));
  await info.attach('T-015-sync-frames.json',{path,contentType:'application/json'});
  console.log('T-015',JSON.stringify({samples:deltas.length,median,max,syncP95,frameP95}));
  expect(errors).toEqual([]);
  expect(deltas).toHaveLength(audio.scheduled);
  expect(median).toBeLessThanOrEqual(10);
  expect(syncP95).toBeLessThanOrEqual(20);
  expect(frameP95).toBeLessThanOrEqual(20);
});
