import { mkdir } from 'node:fs/promises';
import { expect, openDetails, openMenu, test, type Page } from './fixtures';

const directory = 'evidence/screens/T-024';
test.beforeAll(() => mkdir(directory,{recursive:true}).then(() => {}));

async function geometry(page:Page) {
  return page.evaluate(() => {
    const problems:string[] = [];
    const rect = (selector:string) => {
      const el = document.querySelector(selector);
      if (!el) throw Error('Missing ' + selector);
      return el.getBoundingClientRect();
    };
    const boxes = (selector:string) => Array.from(document.querySelectorAll(selector), e => e.getBoundingClientRect());
    const overlap = (a:DOMRect,b:DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const hand = rect('.hand');
    const actions = rect('.decision-actions');
    const chain = rect('.chain');
    const seats = boxes('.opponent');
    if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) problems.push('page scrolls');
    const drawer = boxes('.log-drawer');
    for (const b of [...seats,chain,actions,hand,...drawer]) {
      if (b.width<=0 || b.height<=0 || b.left<-.5 || b.top<-.5 || b.right>innerWidth+1 || b.bottom>innerHeight+1) problems.push('outside viewport '+JSON.stringify(b.toJSON()));
    }
    for (let i=0;i<seats.length;i++) {
      if (overlap(seats[i],chain) || seats.slice(i+1).some(s=>overlap(s,seats[i]))) problems.push('seat collision');
    }
    const primary = document.querySelector<HTMLElement>('.decision-actions [data-option-key="take"]');
    if (primary) {
      const box = primary.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width/2,box.top + box.height/2);
      if (!hit || !primary.contains(hit)) problems.push('take button covered');
    }

    const face = document.querySelector<HTMLImageElement>('.hand-card img');
    const faceHeight = face?.clientHeight ?? 0;
    const expected = innerWidth===1920 ? [190,205] : innerHeight===800 ? [140,150] : [112,150];
    if (faceHeight < expected[0] || faceHeight > expected[1]) problems.push('card height ' + faceHeight);
    if (actions.left < hand.right-1 || overlap(actions,chain) || drawer.some(b=>overlap(actions,b))) problems.push('actions overlap '+JSON.stringify({hand:hand.toJSON(),actions:actions.toJSON(),chain:chain.toJSON()}));
    return problems;
  });
}

for (const skin of ['comic','vintage']) for (const [width,height] of [[1280,720],[1280,800],[1920,1080]]) {
  test('T-024 牌桌几何与四态截图 '+[skin,width,height].join('-'), async ({page}) => {
    await page.setViewportSize({width,height});
    await page.addInitScript(skin => {
      localStorage.setItem('nomercy.preferences',JSON.stringify({skin,tableBackground:{
        mode:'fixed',style:skin,id:skin === 'comic' ? 'comic-cosmos' : 'vintage-neon-night',
      }}));
      localStorage.setItem('nomercy.audio.settings',JSON.stringify({muted:true}));
    },skin);
    async function start(seed:number) {
      await openMenu(page,'/?speed=instant&seed='+seed);
      await page.getByRole('button',{name:'开始对局'}).click();
      await expect(page.locator('.decision[data-request="respond"]')).toBeVisible();
    }
    async function capture(state:string) {
      expect(await geometry(page),[width,height,skin,state].join(' ')).toEqual([]);
      await page.locator('.chain').evaluate(panel => Promise.allSettled(
        [...panel.querySelectorAll('.digit-strip')].flatMap(el => el.getAnimations().map(animation => animation.finished))));
      await page.screenshot({path:directory+'/'+[skin,width+'x'+height,state].join('-')+'.png'});
    }
    await start(50);
    await expect(page.locator('.chain')).toContainText('已锁');
    await capture('locked');
    await start(58);
    await expect(page.locator('.chain')).toBeVisible();
    await capture('chain');
    await page.locator('.responses [data-option-key="take"]').click();
    await expect(page.locator('.chain')).toHaveAttribute('data-near','true');
    await expect(page.locator('.decision[data-request="respond"] .responses [data-option-key="take"]')).toBeVisible();
    await capture('red');
    await page.locator('.log-tab').click();
    await expect(page.getByTestId('log-drawer')).toBeVisible();
    await capture('log');
  });
}

for (const skin of ['comic','vintage']) for (const [width,height] of [[1280,720],[1280,800],[1920,1080]]) {
  test('T-027/18 三十张牌角在灰阶中仍对应引擎的四色 · '+[skin,width,height].join('-'), async ({page}) => {
    await page.setViewportSize({width,height});
    await page.addInitScript(skin => localStorage.setItem('nomercy.preferences',JSON.stringify({skin})),skin);
    await openMenu(page,'/?speed=instant&seed=270&debug=1');
    await page.getByRole('button',{name:'开始对局'}).click();
    const take = page.locator('.responses [data-option-key="take"]');
    await take.click();
    await expect(page.locator('.hand-card')).toHaveCount(14);
    await take.click();
    await expect(page.locator('.hand-card')).toHaveCount(30);
    await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
    const identity = () => page.evaluate(() => window.readTableForTest?.()?.request);
    const before = await identity();
    const settings = page.locator('.table-tools button[aria-label]').first();
    await settings.click();
    await openDetails(page.locator('.audio-panel'), '画面');
    const toggle = page.getByRole('checkbox',{name:/色觉辅助/});
    await toggle.check();
    await page.keyboard.press('Escape');
    await page.addStyleTag({content:'.hand { filter:grayscale(1) }'});
    const colors = await page.locator('.hand').evaluate(hand => {
      const mapping:Record<string,string> = {R:'●红',G:'▲绿',B:'■蓝',Y:'◆黄'};
      const cards = window.readTableForTest?.()?.view?.hand ?? [];
      const seen = new Set<string>();
      const issues:string[] = [];
      for (const card of cards) {
        if (!card.color) continue;
        const button = hand.querySelector<HTMLElement>('[data-card-id="'+card.id+'"]')!;
        const corner = button.querySelector<HTMLElement>('[data-aid-color="'+card.color+'"]');
        if (!corner) {issues.push('unmarked '+card.id);continue;}
        const box = corner.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
        if (corner.textContent !== mapping[card.color] || !box.height || hit?.closest('.hand-card') !== button) {
          issues.push(card.id+' '+card.color+' '+corner.textContent+' '+box.height);
        }
        seen.add(card.color);
      }
      return {seen:[...seen].sort(),issues};
    });
    expect(colors).toEqual({seen:['B','G','R','Y'],issues:[]});
    const marked = page.locator('.hand-card:has([data-aid-color="R"])').first();

    await marked.hover();
    await expect(page.locator('.card-detail-face [data-aid-color="R"]')).toHaveText('●红');
    await page.keyboard.press('Escape');
    await settings.click();
    await openDetails(page.locator('.audio-panel'), /画面|Display/);
    await page.getByRole('combobox',{name:/语言|Language/}).selectOption('en');
    await page.keyboard.press('Escape');
    await expect(marked.locator('[data-aid-color="R"]')).toHaveText('●R');
    await settings.click();
    await openDetails(page.locator('.audio-panel'), /画面|Display/);
    await page.getByRole('checkbox',{name:/色觉辅助|color.*assist/i}).uncheck();
    await page.keyboard.press('Escape');
    await expect(marked.locator('[data-aid-color="R"]')).toBeHidden();
    expect(await identity()).toEqual(before);
  });
}

test('T-027/07 打开日志分组并滚到底，每条原始记录均可读取',async ({page}) => {
  await openMenu(page,'/?speed=instant&seed=270&debug=1');
  await page.getByRole('button',{name:'开始对局'}).click();
  const take = page.locator('.responses [data-option-key="take"]');
  await take.click();
  await expect(page.locator('.hand-card')).toHaveCount(14);
  await take.click();
  await expect(page.locator('.hand-card')).toHaveCount(30);
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();

  const logs = await page.evaluate(() => window.readTableForTest!()!.logLines.slice().reverse());
  const recent = page.locator('.log-toasts');
  await expect(recent.locator('li')).toHaveText(logs.slice(-3).reverse());
  await page.locator('.log-tab').click();
  await expect(recent).toBeHidden();
  const drawer = page.getByTestId('log-drawer');
  const seen = new Map<number,string>();
  const groups = new Set<string>();
  const scroller = drawer.locator('.log-viewport');
  let previous = -1;
  for (;;) {
    const closed = drawer.locator('button[aria-expanded="false"]');
    if (await closed.count()) {
      const header = await closed.first().innerText();
      groups.add(header);
      await closed.first().click();
    } else {
      for (const row of await drawer.locator('[data-log-index]').evaluateAll(rows => rows.map(row => ({
        index:Number(row.getAttribute('data-log-index')),text:row.textContent ?? '',
      })))) seen.set(row.index,row.text);
      const top = await scroller.evaluate(el=>el.scrollTop);
      if (top === previous) break;
      previous = top;
      await scroller.evaluate(el => {el.scrollTop += Math.max(48,Math.floor(el.clientHeight*.65));});
      await page.evaluate(() => new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    }
  }
  expect(groups.size).toBeGreaterThanOrEqual(2);
  expect([...seen.keys()].sort((a,b)=>a-b)).toEqual(logs.map((_,i)=>i));
  expect(logs.map((_,i)=>seen.get(i))).toEqual(logs);
});

test('T-027/18 选色按钮与手牌使用同一组形状和短色名', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('nomercy.preferences',JSON.stringify({colorAid:true})));
  await openMenu(page,'/?speed=instant&seed=100');
  await page.getByRole('button',{name:'开始对局'}).click();
  const hand = page.getByTestId('hand');
  await hand.getByRole('button',{name:'红 5',exact:true}).dblclick();
  const eye = hand.getByRole('button',{name:'死亡之眼',exact:true}).first();
  await expect(eye).toHaveAttribute('data-legal','true');
  await eye.dblclick();

  const picker = page.getByRole('dialog').filter({has:page.locator('.colors')});

  for (const [color,shape,name] of [['R','●','红'],['G','▲','绿'],['B','■','蓝'],['Y','◆','黄']] as const) {
    const tile = picker.locator('button[data-color="'+color+'"]');
    await expect(tile).toBeVisible();
    await expect(tile.locator('.color-shape')).toHaveText(shape);
    await expect(tile.locator('b')).toContainText(name);
  }
  await picker.getByRole('button',{name:'蓝色',exact:true}).click();
  await expect(page.locator('.table-status .readout')).toHaveAttribute('data-color','B');
});

test('T-036 三视口四人数：正多边形固定居中，座位在外且全部落在视口内', async ({page}) => {
  test.setTimeout(240_000);
  for (const [width, height] of [[1280,720],[1280,800],[1920,1080]] as const) {
    for (const players of [3,4,5,6] as const) {
      await page.setViewportSize({width,height});
      await openMenu(page,'/?speed=instant&seed=23&bots=legacy');
      await page.getByRole('button',{name:players + ' 人',exact:true}).click();
      await page.getByRole('button',{name:'开始对局'}).click();
      await expect(page.locator('.polygon-table')).toBeVisible();
      await expect(page.locator('.table-surface')).toBeVisible();
      await expect(page.locator('.opponent')).toHaveCount(players - 1);
      await expect(page.getByTestId('hand')).toBeVisible();
      const problems = await page.evaluate(() => {
        const problems:string[] = [];
        const rect = (selector:string) => {
          const element = document.querySelector<HTMLElement>(selector);
          if (!element) throw Error('Missing ' + selector);
          return element.getBoundingClientRect();
        };
        const boxes = (selector:string) => Array.from(document.querySelectorAll<HTMLElement>(selector), element => element.getBoundingClientRect());
        const overlap = (a:DOMRect,b:DOMRect) => Math.min(a.right,b.right) - Math.max(a.left,b.left) > .5
          && Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > .5;
        const inside = (a:DOMRect) => a.left >= -.5 && a.top >= -.5 && a.right <= innerWidth + .5 && a.bottom <= innerHeight + .5;
        const polygon = rect('.polygon-table');
        const surface = rect('.table-surface');
        const centre = rect('.table-center');
        const piles = rect('.piles');
        const log = rect('.log');
        const hand = rect('.hand');
        const decision = rect('.decision');
        const aside = rect('aside');
        const seats = boxes('.opponent');
        if (document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1) problems.push('page scrolls');
        if (Math.abs(surface.width - surface.height) > 1) problems.push('table is not a square regular polygon');
        if (Math.abs(polygon.width - surface.width) > 1 || Math.abs(polygon.height - surface.height) > 1) problems.push('surface does not fill the polygon box');
        if (!inside(polygon) || !inside(surface) || !inside(centre)) problems.push('table outside viewport');
        if (centre.left < polygon.left - 1 || centre.right > polygon.right + 1) problems.push('centre panel outside polygon width');
        const clip = getComputedStyle(document.querySelector<HTMLElement>('.table-surface')!).clipPath;
        const pairs = Array.from(clip.matchAll(/(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%/g), match => ({x:Number(match[1]), y:Number(match[2])}));
        if (pairs.length !== seats.length + 1) problems.push('polygon vertices ' + pairs.length);
        const points = pairs.map(point => ({x:surface.left + surface.width * point.x / 100, y:surface.top + surface.height * point.y / 100}));
        if (points.length === seats.length + 1) {
          const sides = points.map((point,index) => Math.hypot(points[(index + 1) % points.length].x - point.x, points[(index + 1) % points.length].y - point.y));
          if (Math.max(...sides) - Math.min(...sides) > 1) problems.push('polygon sides differ');
          if (points.some(point => point.x < -.5 || point.y < -.5 || point.x > innerWidth + .5 || point.y > innerHeight + .5)) problems.push('polygon vertex outside viewport');
          const bottom = points.reduce((best,point) => point.y > best.y ? point : best, points[0]);
          const you = rect('.you-vertex');
          if (Math.abs(you.left + you.width / 2 - bottom.x) > 2 || Math.abs(you.top + you.height / 2 - bottom.y) > 2) problems.push('you marker off the bottom vertex');
        }
        for (const [index, seat] of seats.entries()) {
          if (!inside(seat)) problems.push('seat ' + index + ' outside viewport');
          if (Math.hypot(seat.left + seat.width / 2 - (polygon.left + polygon.width / 2),
            seat.top + seat.height / 2 - (polygon.top + polygon.height / 2)) <= polygon.width / 2) problems.push('seat ' + index + ' on the polygon');
          for (const [name, region] of Object.entries({centre, piles, log, hand, decision, aside})) {
            if (overlap(seat, region)) problems.push('seat ' + index + ' overlaps ' + name);
          }
          for (const other of seats.slice(index + 1)) if (overlap(seat, other)) problems.push('seats ' + index + ' overlap');
        }
        return problems;
      });
      expect(problems,[width,height,players].join('x')).toEqual([]);
    }
  }
});
