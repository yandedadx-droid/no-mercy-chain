import type { Locator, Page } from '@playwright/test';
import { assertTableAgreement, waitForTableInput } from './assert-table';
import { openMenu } from './fixtures';

function seeded(seed: number) {
  let value = seed >>> 0;
  return () => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 0x1_0000_0000;
  };
}

async function step(page: Page) {
  await waitForTableInput(page);
  return page.evaluate(() => {
    const error = document.querySelector('[role="alert"]');
    if (error) throw Error(error.textContent ?? '游戏错误');
    const decision = document.querySelector<HTMLElement>('.decision');
    const type = decision?.dataset.request;
    const list = type === 'orderCards' || type === 'selectCards' || type === 'duelPick';
    const ids = [...document.querySelectorAll<HTMLElement>(
      '.hand-card[data-legal="true"],.reserved-cards button[data-legal="true"]'
    )].filter(el => !list || !el.querySelector('.pick-index')).map(el => Number(el.dataset.cardId));
    const controls = '.responses button[data-confirm]:enabled,.choices button[data-confirm]:enabled,.colors button:enabled';
    return {
      id:decision?.dataset.requestId, type, ids, list, controls,
      buttons: document.querySelectorAll(controls).length,
      confirm:!!decision?.querySelector('button.primary:enabled'),
      picked:document.querySelectorAll('.hand-card .pick-index,.reserved-cards .pick-index').length,
      staged:decision?.dataset.carryMain,
      end:!!document.querySelector('.end-sheet'),
      out:!!document.querySelector('.overlay [aria-label="你已出局"]'),
    };
  });
}

export async function runMonkeyGame(page: Page, index: number) {
  const seed = (0x21000000 + 7919 * index) >>> 0;
  const players = [3,4,6][index % 3];
  const next = seeded(seed);
  const actions = {single:0, double:0, button:0};
  let checks = 0;
  let decisions = 0;
  await openMenu(page, '/?seed=' + seed + '&speed=instant&bots=random&debug=1');
  await page.getByRole('button', {name:players + ' 人',exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();
  let progress = '';
  let repeated = 0;
  const check = async () => {
    await assertTableAgreement(page);
    checks++;
  };
  const click = async (locator: Locator, kind: keyof typeof actions) => {

    const point = await locator.evaluate(el => {
      el.scrollIntoView({block:'nearest',inline:'nearest'});
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      if (!el.matches('button:enabled') || !el.contains(document.elementFromPoint(x,y))) {
        throw Error('无法点中控件：' + (el.getAttribute('aria-label') ?? el.textContent));
      }
      return {x,y};
    }, undefined, {timeout:4500});
    if (kind === 'double') await page.mouse.dblclick(point.x,point.y);
    else await page.mouse.click(point.x,point.y);
    actions[kind]++;
  };

  for (let i = 0; i < 1500; i++) {
    const ui = await step(page);
    await check();
    if (ui.end) return {index,seed,players,decisions,checks,...actions};

    const signature = [ui.id,ui.type,ui.staged,ui.picked,ui.out].join('/');
    repeated = signature === progress ? repeated + 1 : 0;
    if (repeated >= 4) throw Error('动作后决策没有进展 #' + index + ' seed=' + seed + ' ' + signature);
    if (signature !== progress) decisions++;
    progress = signature;

    if (ui.out) {
      await click(page.getByRole('button', {name:'直接看结果'}),'button');
      continue;
    }
    const primary = page.locator('.decision button.primary:enabled');
    if (ui.list && ui.confirm && (!ui.ids.length || next() < 0.70)) {
      await click(primary,'button');
      continue;
    }
    if (ui.buttons && (!ui.ids.length || next() < 0.60)) {
      await click(page.locator(ui.controls).nth(Math.floor(next() * ui.buttons)), 'button');
      continue;
    }
    if (!ui.ids.length) {
      if (ui.confirm) { await click(primary,'button'); continue; }
      throw Error('没有可点击的决策控件 #' + index + ' seed=' + seed + ' ' + JSON.stringify(ui));
    }
    const id = ui.ids[Math.floor(next() * ui.ids.length)];
    const card = page.locator('.hand-card[data-card-id="' + id + '"],.reserved-cards button[data-card-id="' + id + '"]');
    if (next() < 0.45 || ui.type === 'orderCards') {
      await click(card,'single');
      await check();
      if (ui.list && await card.getAttribute('aria-pressed') === 'true') continue;

      const detailAction = page.locator('.card-detail-action:enabled');
      if (ui.list && await detailAction.count()) { await click(detailAction,'button'); continue; }
      if (!ui.list && await primary.count()) { await click(primary,'button'); continue; }
    }
    await click(card,'double');
  }
  throw Error('超过决策上限 #' + index + ' seed=' + seed);
}
