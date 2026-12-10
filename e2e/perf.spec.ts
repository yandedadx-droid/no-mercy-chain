import { expect, openMenu, test } from './fixtures';
import { cardKeys } from '../src/ui/cardAssets';

test.describe.configure({mode:'default'});
for (const rate of [1, 4]) {
  test(`T-024 @perf six seats, normal speed, CPU ×${rate}`, async ({page}, info) => {
    test.setTimeout(75_000);
    await page.setViewportSize({width:1280,height:800});
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', {rate});

    await page.addInitScript(() => {
      Object.assign(window,{__tableCommitCount:0,__REACT_DEVTOOLS_GLOBAL_HOOK__:{
        supportsFiber:true,inject:() => 1,onCommitFiberRoot:() => {
          const w = window as typeof window & {__tableCommitCount:number};
          w.__tableCommitCount++;
        },onCommitFiberUnmount:() => {},
      }});
    });
    await openMenu(page,(process.env.PERF_URL ?? '') + '/?autoplay=1&seed=110&speed=medium');
    await page.getByRole('button',{name:'6 人',exact:true}).click();
    await page.getByRole('button',{name:'开始对局'}).click();
    await expect(page.locator('.opponent')).toHaveCount(5);
    await page.waitForTimeout(3000);
    async function metrics() {
      const {metrics} = await cdp.send('Performance.getMetrics');
      return Object.fromEntries(metrics.map(({name,value}) => [name,value]));
    }
    const before = await metrics();
    const frames = await page.evaluate(() => new Promise<{
      p50:number; p95:number; p99:number; over33:number; fps:number; longest:number; longTasks:number;
      samples:number; mutations:number; averageAnimations:number; peakAnimations:number; nodes:number;
      filterAnimations:number; events:number; quality:string; commits:number;
    }>(resolve => {
      const intervals:number[] = [], tasks:PerformanceEntry[] = [], counts:number[] = [];
      let mutations = 0, filterAnimations = 0, events = 0;
      const table = document.querySelector<HTMLElement>('.table-page')!;
      const commits = () => (window as typeof window & {__tableCommitCount:number}).__tableCommitCount;
      const initialCommits = commits();
      const observer = new MutationObserver(records => {
        mutations += records.length;
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.matches('.fx-layer[data-effect]')) events++;
          }
        }
      });
      observer.observe(table,{attributes:true,childList:true,characterData:true,subtree:true});
      const long = new PerformanceObserver(list => tasks.push(...list.getEntries()));
      long.observe({type:'longtask'});
      let last = 0, start = 0, nextSample = 0;
      function frame(now:number) {
        if (last) intervals.push(now-last);
        else { start=now; nextSample=now; }
        last=now;
        if (now>=nextSample) {
          const animations = document.getAnimations().filter(a=>a.playState==='running');
          counts.push(animations.length);
          for (const animation of animations) {
            const effect = animation.effect;
            if (effect instanceof KeyframeEffect && effect.getKeyframes().some(k=>'filter' in k)) filterAnimations++;
          }
          nextSample+=1000;
        }
        if (now-start<20_000) { requestAnimationFrame(frame); return; }
        tasks.push(...long.takeRecords());
        long.disconnect();
        observer.disconnect();
        const sorted=intervals.sort((a,b)=>a-b);
        const percentile=(p:number)=>sorted[Math.ceil(p*sorted.length)-1];
        resolve({p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),over33:intervals.filter(n=>n>33).length,
          fps:1000*intervals.length/(now-start),longest:Math.max(0,...tasks.map(t=>t.duration)),longTasks:tasks.length,
          samples:intervals.length,mutations,averageAnimations:counts.reduce((sum,n)=>sum+n,0)/counts.length,
          peakAnimations:Math.max(...counts),nodes:document.querySelectorAll('*').length,filterAnimations,events,
          quality:table.dataset.quality??'full',commits:commits()-initialCommits});
      }
      requestAnimationFrame(frame);
    }));
    const after = await metrics();
    const delta = (key:string) => after[key]-before[key];
    const result = {...frames,rate,styleSeconds:delta('RecalcStyleDuration'),styleCount:delta('RecalcStyleCount'),
      layoutSeconds:delta('LayoutDuration'),layoutCount:delta('LayoutCount'),scriptSeconds:delta('ScriptDuration'),heapMB:after.JSHeapUsedSize/1e6};
    console.log('T-024 perf',JSON.stringify(result));
    await info.attach('perf.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
    expect(result.commits).toBeGreaterThan(0);
    expect(result.events,'the table must keep playing during the sample').toBeGreaterThan(0);
    expect(result.commits,'one React commit per visible game event in autonomous play').toBe(result.events);
    if (rate===4) {
      expect.soft(result.p95).toBeLessThanOrEqual(20);
      expect.soft(result.p99).toBeLessThanOrEqual(33);
      expect.soft(result.over33).toBeLessThanOrEqual(5);
      expect.soft(result.longTasks).toBeLessThanOrEqual(2);
      expect.soft(result.longest).toBeLessThanOrEqual(100);
      expect.soft(result.styleSeconds).toBeLessThanOrEqual(.8);
    } else {

      expect(Math.round(result.fps)).toBeGreaterThanOrEqual(60);
    }
  });
}

test('T-024 @opening decodes the complete face catalog in bounded batches', async ({page},info) => {
  await page.addInitScript(() => {
    const decoded = {urls:new Set<string>(),opening:new Set<string>(),active:0,peak:0};
    Object.assign(window,{__cardDecodes:decoded});
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function() {
      if (!this.src.includes('/cards/')) return decode.call(this);
      if (!document.querySelector('.table-page')) {
        await decode.call(this);
        decoded.opening.add(this.src);
        return;
      }
      decoded.active++;
      decoded.peak = Math.max(decoded.peak,decoded.active);
      try { await decode.call(this); decoded.urls.add(this.src); }
      finally { decoded.active--; }
    };
  });
  await openMenu(page,(process.env.PERF_URL ?? '')+'/?seed=110&speed=medium');
  await page.getByRole('button',{name:'6 人',exact:true}).click();
  await page.getByRole('button',{name:'开始对局'}).click();
  await expect(page.locator('.opponent')).toHaveCount(5);
  const counts = () => page.evaluate(() => {
    const {urls,opening,peak} = (window as typeof window &
      {__cardDecodes:{urls:Set<string>;opening:Set<string>;peak:number}}).__cardDecodes;
    return {beforeTable:opening.size,unique:urls.size,peak};
  });
  if (process.env.PERF_URL) await page.waitForTimeout(3000);
  else await expect.poll(async () => (await counts()).unique).toBe(cardKeys.length);
  const result = await counts();
  if (!process.env.PERF_URL) expect(result.peak).toBeLessThanOrEqual(4);
  console.log('T-024 opening',JSON.stringify(result));
  await info.attach('card-decode.json',{body:JSON.stringify(result),contentType:'application/json'});
});

test('T-027/16 sustained frame loss preserves the live response and target', async ({page}) => {
  await openMenu(page,'/?seed=3&speed=instant');
  await page.getByRole('button',{name:'6 人',exact:true}).click();
  await page.getByRole('button',{name:'开始对局'}).click();
  const response = page.locator('.decision[data-request="respond"]');
  await expect(response).toBeVisible();
  const id = await response.getAttribute('data-request-id');

  await page.evaluate(() => new Promise<void>(resolve => {
    const until = performance.now()+1700;
    const tick = () => {
      const next = performance.now()+36;
      while (performance.now()<next);
      if (performance.now()<until) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  }));
  await expect(page.locator('.table-page')).toHaveAttribute('data-quality','light');
  await expect(page.locator('.chain-count')).toBeVisible();
  await expect(page.locator('[data-fx-seat][data-target="true"]')).toBeVisible();
  await expect(page.getByRole('button',{name:/接下/}).first()).toBeEnabled();
  await expect(response).toHaveAttribute('data-request-id',id!);
});
