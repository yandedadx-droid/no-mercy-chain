import { expect, openMenu, reloadMenu, test, type Page } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type:'json'};

async function start(page: Page, seed: number, speed: 'instant' | 'medium', autoplay = false) {
  await openMenu(page, '/?seed=' + seed + '&speed=' + speed + '&debug=1' + (autoplay ? '&autoplay=1' : ''));
  await page.getByRole('button', {name: '4 人', exact: true}).click();
  await page.getByRole('button', {name: '开始对局'}).click();
  await expect(page.locator('.table-page')).toBeVisible({timeout: 20_000});
}

test('T-040 Wild Card Party 电台在浏览器里加载并播放，跟随战况设置刷新后保留', async ({page}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const media: HTMLMediaElement[] = [];
    Object.assign(window, {__music: media});
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      media.push(this);
      return play.call(this);
    };
  });
  await openMenu(page, '/?seed=3&speed=instant');
  await page.getByRole('button', {name: '音频', exact: true}).click();
  const panel = page.locator('.audio-panel[aria-label="音频"]');
  const station = panel.getByRole('combobox', {name: '电台', exact: true});
  await expect(station.locator('option')).toHaveCount(manifest.stations.length);
  const wild = manifest.stations.find(item => item.id === 'wild-card-party')!;
  const request = page.waitForRequest(req => req.url().includes('/audio/music/wild-card-party/'));
  await station.selectOption('wild-card-party');
  await request;
  await expect(page.getByTestId('radio-track')).toHaveText(wild.tracks[0].title);
  const playing = () => page.evaluate(() => {
    const media = (window as typeof window & {__music:HTMLMediaElement[]}).__music;
    return media.some(element => element.src.includes('/audio/music/wild-card-party/') && !element.paused);
  });
  await expect.poll(playing, {timeout: 20_000}).toBe(true);
  const adaptive = panel.getByRole('combobox', {name: '音乐跟随战况', exact: true});
  await adaptive.selectOption('off');
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('nomercy.audio.settings')!).musicAdaptive)).toBe('off');
  await page.getByRole('button', {name: '音频', exact: true}).click();
  await reloadMenu(page);
  await page.getByRole('button', {name: '音频', exact: true}).click();
  await expect(page.locator('.audio-panel[aria-label="音频"]').getByRole('combobox', {name: '音乐跟随战况', exact: true}))
    .toHaveValue('off');
});

test('T-041 选色块显示该颜色在手里的张数', async ({page}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({width: 1280, height: 720});
  await start(page, 100, 'instant');
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible({timeout: 30_000});
  const hand = page.getByTestId('hand');
  await hand.getByRole('button', {name: '红 5', exact: true}).click();
  await expect(page.locator('.decision[data-request="play"]')).toBeVisible();
  await hand.getByRole('button', {name: '死亡之眼', exact: true}).first().click();
  const colour = page.locator('.decision[data-request="color"]');
  await expect(colour).toBeVisible();
  const result = await page.evaluate(() => {
    const view = window.readTableForTest?.()?.view;
    if (!view) return null;
    const counts: Record<string, number> = {};
    for (const card of view.hand) if (card.color) counts[card.color] = (counts[card.color] ?? 0) + 1;
    return {counts, tiles: [...document.querySelectorAll<HTMLElement>('.color-tile')].map(tile => ({
      color: tile.dataset.color!, text: tile.querySelector('.color-count')?.textContent ?? '',
    }))};
  });
  expect(result).not.toBeNull();
  expect(result!.tiles.length).toBe(4);
  for (const tile of result!.tiles)
    expect(tile.text).toBe('手里 ' + (result!.counts[tile.color] ?? 0) + ' 张');
});

test('T-041 最佳胜率徽章带 data-best，文字仍是纯估算', async ({page}) => {
  test.setTimeout(75_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 1, 'instant');
  await expect(page.locator('.decision[data-request="respond"]')).toBeVisible({timeout: 45_000});
  const best = page.locator('.responses .win-rate[data-best]');
  await expect(best.first()).toBeVisible({timeout: 20_000});
  const badges = await page.locator('.responses .win-rate[data-best]').evaluateAll(elements =>
    elements.map(element => element.textContent ?? ''));
  expect(badges.length).toBeGreaterThan(0);
  for (const text of badges) {
    expect(text).toMatch(/^≈ \d+%$/);
    expect(text).not.toContain('★');
  }
});

test('T-041 行动者标签已含回合标题时不再重复 h3', async ({page}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 768, 'medium', true);
  const sample = () => page.evaluate(() => {
    const decision = document.querySelector<HTMLElement>('.decision');
    if (!decision || decision.dataset.request) return null;

    if (document.querySelector('.hand .deal-progress')) return null;
    const label = decision.querySelector('.acting-label')?.textContent ?? '';
    if (!/的回合$/.test(label.trim())) return null;
    return {label, heading: decision.querySelector('h3')?.textContent ?? null};
  });
  await expect.poll(sample, {timeout: 75_000, intervals: [100, 200, 500]}).not.toBeNull();
  const state = await sample();
  expect(state).not.toBeNull();
  expect(state!.heading).toBeNull();
});

test('T-041 出局时刻有漫画聚焦线，红色呼吸挂在危险决策上', async ({page}) => {
  test.setTimeout(45_000);
  await start(page, 100, 'instant');
  const styles = await page.evaluate(() => {
    const table = document.querySelector<HTMLElement>('.table-page')!;
    const layer = document.createElement('div');
    layer.className = 'fx-layer';
    layer.dataset.effect = 'eliminated';

    layer.style.setProperty('--duration', '600ms');
    table.append(layer);
    const out = getComputedStyle(layer, '::before');
    const eliminated = {animation: out.animationName, background: out.backgroundImage};
    layer.remove();
    const decision = document.querySelector<HTMLElement>('.decision')!;
    const previous = decision.getAttribute('data-danger');
    decision.setAttribute('data-danger', 'true');
    const after = getComputedStyle(table, '::after');
    const danger = {animation: after.animationName, background: after.backgroundImage};
    if (previous === null) decision.removeAttribute('data-danger');
    else decision.setAttribute('data-danger', previous);
    return {eliminated, danger};
  });
  expect(styles.eliminated.animation).toBe('out-focus');
  expect(styles.eliminated.background).toContain('repeating-conic-gradient');
  expect(styles.danger.animation).toBe('danger-breath');
  expect(styles.danger.background).toContain('radial-gradient');
});

test('T-042 特殊牌特效层带牌型 / 牌色和签名，短字幕逐字拆分且文字不变', async ({page}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({width: 1280, height: 800});
  await start(page, 768, 'medium', true);
  const special = await page.waitForFunction(() => {
    const layer = document.querySelector<HTMLElement>('.fx-layer[data-card-kind]');
    if (!layer) return null;
    return {kind: layer.dataset.cardKind!, color: layer.dataset.cardColor!,
      sig: layer.querySelectorAll('.card-sig').length};
  }, undefined, {timeout: 90_000, polling: 'raf'});
  const value = await special.jsonValue() as {kind:string; color:string; sig:number};
  expect(value.kind).not.toBe('num');
  expect(['R','Y','G','B','W']).toContain(value.color);
  expect(value.sig).toBe(1);
  const caption = await page.waitForFunction(() => {
    const word = document.querySelector<HTMLElement>('.fx-layer .fx-word');
    if (!word) return null;
    const spans = [...word.querySelectorAll<HTMLElement>('.bounce-ch')];
    if (spans.length < 2) return null;
    return {text: word.textContent, joined: spans.map(span => span.textContent).join('')};
  }, undefined, {timeout: 90_000, polling: 'raf'});
  const letters = await caption.jsonValue() as {text:string; joined:string};
  expect(letters.joined).toBe(letters.text);
});

test('T-042 手牌里的黑牌带 data-black 全息标记', async ({page}) => {
  test.setTimeout(45_000);
  await start(page, 100, 'instant');
  const hand = page.getByTestId('hand');
  await expect(hand.locator('.hand-card[data-black]').first()).toBeVisible();
  await expect(hand.getByRole('button', {name: '死亡之眼', exact: true}).first()).toHaveAttribute('data-black');
});
