import { expect, openMenu, test, type Page } from './fixtures';

async function watchTurnMarks(page: Page) {
  await page.addInitScript(() => {
    type Mark = {effect:string; seat:number|null; at:number; kind:'show'|'land'};
    const marks: Mark[] = [];
    Object.assign(window, {__pacingMarks:marks});
    const mark = (target: Element, kind: Mark['kind']) => {
      if (!(target instanceof HTMLElement) || target.dataset.effect !== 'cardPlayed') return;
      marks.push({effect:'cardPlayed', seat:target.dataset.seat ? Number(target.dataset.seat) : null, at:performance.now(), kind});
    };
    new MutationObserver(records => {
      for (const mutation of records) {
        if (mutation.type === 'childList') {
          for (const node of mutation.addedNodes) {
            if (!(node instanceof HTMLElement) || !node.matches('.fx-layer[data-effect]')) continue;
            marks.push({effect:node.dataset.effect!, seat:node.dataset.seat ? Number(node.dataset.seat) : null,
              at:performance.now(), kind:'show'});
          }
        } else if (mutation.type === 'attributes' && mutation.attributeName === 'data-hit') {
          mark(mutation.target as Element, 'land');
        }
      }
    }).observe(document, {subtree:true, childList:true, attributes:true, attributeFilter:['data-hit']});
  });
}

test('T-032 normal pace leaves a visible robot reaction before the card lands', async ({page}) => {
  test.setTimeout(75_000);
  await watchTurnMarks(page);
  await openMenu(page, '/?seed=108&autoplay=1&speed=medium');
  await page.getByRole('button', {name:'4 人', exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  const delta = await page.waitForFunction(() => {
    const marks = (window as typeof window & {__pacingMarks:{effect:string; seat:number|null; at:number; kind:string}[]}).__pacingMarks;
    for (const land of marks) {
      if (land.effect !== 'cardPlayed' || land.kind !== 'land' || land.seat === null) continue;
      const turn = [...marks].reverse().find(mark => mark.effect === 'turnStarted' && mark.kind === 'show'
        && mark.seat === land.seat && mark.at <= land.at);
      if (turn) return land.at - turn.at;
    }
    return null;
  }, undefined, {timeout:60_000});
  expect(await delta.jsonValue()).toBeGreaterThanOrEqual(550);
});

test('T-032 a large penalty flies at most twelve cards and the counter reaches the packet size', async ({page}) => {
  test.setTimeout(90_000);

  await openMenu(page, '/?seed=29&autoplay=1&speed=medium');
  await page.getByRole('button', {name:'4 人', exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  const layer = await page.waitForFunction(() =>
    document.querySelector('[data-effect="drew"][data-flight-shown="12"]'), undefined, {timeout:75_000});
  const info = await layer.evaluate(el => {
    if (!el) throw Error('penalty layer disappeared');
    return {
      total:el.getAttribute('data-flight-total'),
      flights:el.querySelectorAll('.fx-flight').length,
      counter:el.querySelector('[data-testid="flight-counter"]')?.textContent ?? null,
    };
  });
  expect(info.total).toBe('16');
  expect(info.flights).toBe(12);

  const counter = await layer.evaluate(async el => {
    if (!el) throw Error('penalty layer disappeared');
    const node = el.querySelector('[data-testid="flight-counter"]');
    const deadline = performance.now() + 8_000;
    while (performance.now() < deadline) {
      if (node?.textContent === '+16') return node.textContent;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return node?.textContent ?? null;
  });
  expect(counter).toBe('+16');
});

test('T-032 reduced motion turns card flights into short in-place fades', async ({page}) => {
  test.setTimeout(90_000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await openMenu(page, '/?seed=29&autoplay=1&speed=medium');
  await page.getByRole('button', {name:'4 人', exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  const layer = await page.waitForFunction(() => {
    const el = document.querySelector('[data-effect="drew"][data-flight-shown="12"]');
    return el && el.querySelectorAll('.fx-flight[data-fade="true"]').length ? el : null;
  }, undefined, {timeout:75_000});
  const fades = await layer.evaluate(el => {
    if (!el) throw Error('penalty layer disappeared');
    return [...el.querySelectorAll('.fx-flight')].map(flight => {
    const animations = flight.getAnimations();
    return {
      fade:flight.getAttribute('data-fade') === 'true',
      opacityOnly:animations.some(animation => {
        const effect = animation.effect;
        return effect instanceof KeyframeEffect && effect.getKeyframes().every(keyframe => !('transform' in keyframe));
      }),
    };
    });
  });
  expect(fades.length).toBe(12);
  expect(fades.every(fade => fade.fade)).toBe(true);
  expect(fades.some(fade => fade.opacityOnly)).toBe(true);
});

test('T-032 instant pace keeps the autonomous flow quick', async ({page}) => {
  test.setTimeout(45_000);
  await openMenu(page, '/?seed=110&autoplay=1&speed=instant');
  await page.getByRole('button', {name:'4 人', exact:true}).click();
  const started = Date.now();
  await page.getByRole('button', {name:'开始对局'}).click();
  await expect(page.getByTestId('result-seed')).toHaveText('110', {timeout:40_000});
  expect(Date.now() - started).toBeLessThan(20_000);
});

test('T-032 a robot seat shows its thinking moment without shifting the layout', async ({page}) => {
  test.setTimeout(45_000);

  await openMenu(page, '/?seed=1&speed=medium');
  await page.getByRole('button', {name:'4 人', exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  const seat = page.locator('.opponent[data-thinking="true"]').first();
  await expect(seat).toBeVisible({timeout:35_000});
  await expect(seat.locator('.thinking i')).toHaveCount(3);
  expect(await seat.locator('.thinking').getAttribute('aria-label')).toBe('思考中');
});
