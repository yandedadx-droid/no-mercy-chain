import { mkdir } from 'node:fs/promises';
import { expect, openDetails, openMenu, test, type Page } from './fixtures';

type Viewport = {width: number; height: number};
type MatrixCase = Viewport & {players: 3 | 4 | 6; skin: 'comic' | 'vintage'; reduced: boolean};

const viewports: readonly Viewport[] = [
  {width: 1280, height: 800},
  {width: 1920, height: 1080},
];
const cases: readonly MatrixCase[] = viewports.flatMap(viewport =>
  ([3, 4, 6] as const).flatMap(players =>
    (['comic', 'vintage'] as const).flatMap(skin =>
      [false, true].map(reduced => ({...viewport, players, skin, reduced})))));

const eventSeeds: Record<MatrixCase['players'], number> = {3: 44, 4: 1, 6: 47};

type Geometry = {
  issues: string[];
  scroll: {width: number; height: number};
  viewport: {width: number; height: number};
};

async function settingsFor(page: Page, skin: MatrixCase['skin'], reduced: boolean) {
  await page.getByRole('button', {name: '设置'}).first().click();
  const panel = page.getByRole('region', {name: '设置', exact:true});
  await expect(panel).toBeVisible();
  await openDetails(panel, '画面');
  await panel.getByRole('button', {name: skin === 'comic' ? '漫画宇宙' : '上海复古'}).click();
  const motion = panel.getByRole('checkbox', {name: '减少动态'});
  if (await motion.isChecked() !== reduced) await motion.setChecked(reduced);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

async function checkGeometry(page: Page, label: string) {
  const geometry = await page.evaluate((): Geometry => {
    const issues: string[] = [];
    const viewport = {width: window.innerWidth, height: window.innerHeight};
    const scroll = {width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight};
    if (scroll.width > viewport.width + 1) issues.push(`horizontal scroll ${scroll.width} > ${viewport.width}`);
    if (scroll.height > viewport.height + 1) issues.push(`vertical scroll ${scroll.height} > ${viewport.height}`);

    const visible = (element: Element) => {
      const node = element as HTMLElement;
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0 && box.width > 0 && box.height > 0;
    };
    const inViewport = (element: Element) => {
      const box = (element as HTMLElement).getBoundingClientRect();
      return box.left >= -1 && box.top >= -1 && box.right <= viewport.width + 1 && box.bottom <= viewport.height + 1;
    };
    const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const labelOf = (element: Element) => element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 24) ?? 'unnamed';

    const interactive = Array.from(document.querySelectorAll<HTMLButtonElement>('button:enabled')).filter(visible);
    for (const button of interactive) {
      const box = button.getBoundingClientRect();
      const x = Math.max(0, Math.min(viewport.width - 1, box.left + box.width / 2));
      const y = Math.max(0, Math.min(viewport.height - 1, box.top + box.height / 2));
      const target = document.elementFromPoint(x, y);
      const owner = target?.closest('button');
      if (owner !== button) issues.push(`button obscured ${labelOf(button)}`);
      if (!inViewport(button)) issues.push(`button out of viewport ${labelOf(button)}`);
    }

    if (!document.querySelector('.end-sheet')) {
      const regions = ['.piles', '.polygon-table', '.log', '.hand', '.decision', 'aside'];
      const boxes = regions.flatMap(selector => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element || !visible(element)) { issues.push(`missing or hidden ${selector}`); return []; }
        if (!inViewport(element)) issues.push(`${selector} out of viewport`);
        return [{selector, box: element.getBoundingClientRect()}];
      });
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        if (overlap(boxes[i].box, boxes[j].box)) issues.push(`regions overlap ${boxes[i].selector} and ${boxes[j].selector}`);
      }

      for (const selector of ['.table-mode', '.you-vertex']) {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element || !visible(element)) issues.push(`missing or hidden ${selector}`);
        else if (!inViewport(element)) issues.push(`${selector} out of viewport`);
      }

      const seats = Array.from(document.querySelectorAll<HTMLElement>('.polygon-table .opponent')).filter(visible);
      if (seats.length < 2) issues.push('too few opponent seats');
      const centre = document.querySelector<HTMLElement>('.polygon-table .table-center');
      if (!centre || !visible(centre)) issues.push('missing or hidden table centre');
      else {
        if (!inViewport(centre)) issues.push('.table-center out of viewport');
        if (centre.scrollHeight > centre.clientHeight + 6) issues.push(`.table-center content overflows ${centre.scrollHeight}/${centre.clientHeight}`);
      }

      const polygonElement = document.querySelector<HTMLElement>('.polygon-table');
      const surface = document.querySelector<HTMLElement>('.table-surface');
      const polygonBox = polygonElement?.getBoundingClientRect();
      if (!polygonElement || !surface || !polygonBox) issues.push('missing polygon surface');
      else {
        const surfaceBox = surface.getBoundingClientRect();
        if (Math.abs(surfaceBox.width - surfaceBox.height) > 1) issues.push(`polygon is not square ${surfaceBox.width}x${surfaceBox.height}`);
        const clip = getComputedStyle(surface).clipPath;
        const pairs = Array.from(clip.matchAll(/(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%/g), match => ({x:Number(match[1]), y:Number(match[2])}));
        const expected = seats.length + 1;
        if (pairs.length !== expected) issues.push(`polygon vertices ${pairs.length} != ${expected}`);
        const points = pairs.map(point => ({x:surfaceBox.left + surfaceBox.width * point.x / 100, y:surfaceBox.top + surfaceBox.height * point.y / 100}));
        if (points.length === expected) {
          const sides = points.map((point, index) => Math.hypot(points[(index + 1) % points.length].x - point.x, points[(index + 1) % points.length].y - point.y));
          if (Math.max(...sides) - Math.min(...sides) > 1) issues.push(`polygon sides differ ${Math.min(...sides).toFixed(1)}..${Math.max(...sides).toFixed(1)}`);
          const bottom = points.reduce((best, point) => point.y > best.y ? point : best, points[0]);
          if (Math.abs(bottom.x - (surfaceBox.left + surfaceBox.width / 2)) > 1) issues.push('you are not at the bottom vertex x');
          const you = document.querySelector<HTMLElement>('.you-vertex');
          if (you) {
            const youBox = you.getBoundingClientRect();
            if (Math.abs(youBox.left + youBox.width / 2 - bottom.x) > 2 || Math.abs(youBox.top + youBox.height / 2 - bottom.y) > 2) {
              issues.push('you marker is not on the bottom vertex');
            }
          }
        }
      }

      const obstacles = [...seats, ...(centre ? [centre] : [])];
      for (const [i, seat] of seats.entries()) {
        const box = seat.getBoundingClientRect();
        if (!inViewport(seat)) issues.push(`opponent ${i} out of viewport`);
        for (const other of seats.slice(i + 1)) if (overlap(box, other.getBoundingClientRect())) issues.push(`seats overlap ${i}`);
        if (centre && overlap(box, centre.getBoundingClientRect())) issues.push(`seat ${i} overlaps table centre`);
        if (polygonBox && Math.hypot(box.left + box.width / 2 - (polygonBox.left + polygonBox.width / 2),
          box.top + box.height / 2 - (polygonBox.top + polygonBox.height / 2)) <= polygonBox.width / 2) {
          issues.push(`seat ${i} sits on the polygon`);
        }
        for (const selector of ['.piles', '.log', '.hand', '.decision']) {
          const obstacle = document.querySelector<HTMLElement>(selector);
          if (obstacle && visible(obstacle) && overlap(box, obstacle.getBoundingClientRect())) issues.push(`seat ${i} overlaps ${selector}`);
        }
      }
      if (obstacles.length < 3) issues.push('missing seat or centre geometry');
    }

    for (const dialog of Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')).filter(visible)) {
      if (!inViewport(dialog)) issues.push(`dialog out of viewport ${dialog.getAttribute('aria-label') ?? 'unnamed'}`);
    }
    return {issues, scroll, viewport};
  });
  expect(geometry.issues, `${label} geometry`).toEqual([]);
}

const stateNames = ['deal','play','chain','digits','kill','death-eye','result'] as const;
type State = typeof stateNames[number];

async function currentStates(page: Page, reduced: boolean) {
  return page.evaluate(reduced => {
    const event = document.querySelector<HTMLElement>('.fx-layer[data-effect]')?.dataset.effect;
    const states: State[] = [];
    if (event === 'gameStarted') states.push('deal');
    if (event === 'cardPlayed') states.push('play');
    if (event === 'chainStarted') states.push('chain');
    if (event === 'duelStarted' || event === 'swapDone' || event === 'shuffleDone') states.push('digits');
    if (event === 'killMoment') states.push('kill');

    if (reduced ? event === 'deathEyeUsed' : document.querySelector('[data-death-eye="true"] .death-eye')) states.push('death-eye');
    if (document.querySelector('.end-sheet')) states.push('result');
    return states;
  }, reduced);
}

async function holdFrame(page: Page, state: State, reduced: boolean) {
  return page.evaluate(({state,reduced}) => {
    const layer = state === 'death-eye' && !reduced
      ? document.querySelector('[data-death-eye="true"]') : document.querySelector('.fx-layer[data-effect]');

    for (const animation of layer?.getAnimations({subtree:true}) ?? []) {
      const t = animation.effect?.getTiming();
      if (typeof t?.duration !== 'number' || t.duration <= 0) continue;
      animation.pause();
      animation.currentTime = (t.delay ?? 0) + t.duration * .60;
    }
    const marker = state === 'death-eye' && !reduced ? layer?.querySelector('.death-eye')
      : state === 'result' ? document.querySelector('.end-sheet')
      : ['digits','kill','death-eye'].includes(state) ? layer?.querySelector('.fx-word') : layer;
    if (!marker) return null;
    const box = marker.getBoundingClientRect();
    return {width:box.width,height:box.height,opacity:Number(getComputedStyle(marker).opacity),text:marker.textContent};
  },{state,reduced});
}

test.beforeAll(async () => { await mkdir('evidence/screens/T-021',{recursive:true}); });
test.describe.configure({mode:'parallel'});
for (const matrix of cases) {
  const suffix = [matrix.players,matrix.skin,matrix.reduced ? 'reduced' : 'motion',matrix.width].join('-');
  test('T-021 图层几何矩阵 ' + suffix, async ({page}) => {
    test.setTimeout(150_000);
    await page.setViewportSize({width:matrix.width,height:matrix.height});
    await page.emulateMedia({reducedMotion:matrix.reduced ? 'reduce' : 'no-preference'});
    await page.addInitScript(() => localStorage.setItem('nomercy.audio.settings',JSON.stringify({muted:true,playing:false})));
    await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
    await openMenu(page, '/?autoplay=1&bots=legacy&speed=fast&seed=' + eventSeeds[matrix.players]);
    await settingsFor(page,matrix.skin,matrix.reduced);
    await page.getByRole('button',{name:matrix.players + ' 人',exact:true}).click();
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await page.getByRole('button',{name:'开始对局'}).click();

    const seen = new Set<State>();
    for (let tick=0; tick<1500 && !seen.has('result'); tick++) {
      for (const state of await currentStates(page,matrix.reduced)) {
        if (seen.has(state)) continue;
        let marker = await holdFrame(page,state,matrix.reduced);

        for (let frame = 0; marker && marker.opacity <= .5 && frame < 100; frame++) {
          await page.clock.runFor(16);
          expect(await currentStates(page,matrix.reduced),suffix + '/' + state + ' impact beat').toContain(state);
          marker = await holdFrame(page,state,matrix.reduced);
        }
        expect(marker,suffix + '/' + state).not.toBeNull();
        expect(marker!.height).toBeGreaterThan(10);
        expect(marker!.width).toBeGreaterThan(10);
        expect(marker!.opacity,suffix + '/' + state + ' opacity').toBeGreaterThan(.50);
        if (state === 'digits') expect(marker!.text).toMatch(/大洗牌|换位|决斗/);
        if (state === 'kill') expect(marker!.text).toContain('斩');
        if (state === 'death-eye' && matrix.reduced) expect(marker!.text).toContain('死亡之眼');
        await checkGeometry(page,suffix + '/' + state);
        await page.screenshot({path:'evidence/screens/T-021/' + suffix + '-' + state + '.jpg',quality:80});
        seen.add(state);
      }
      if (!seen.has('result')) await page.clock.fastForward(400);
    }
    expect([...seen].sort(),suffix + ' 七个实到状态').toEqual([...stateNames].sort());
  });
}
