import type { Page } from '@playwright/test';

export async function assertTableAgreement(page: Page) {
  return page.evaluate(() => {
    const state = window.readTableForTest?.();
    if (!state?.view) throw Error('没有取得人类玩家视图');
    const {view, request, events, log, logLines, responseText} = state;
    const prefix = '第 ' + view.normalTurns + ' 回合，请求 ' + (request?.id ?? '等待') + '：';
    const report = {check(actual: unknown, expected: unknown, label: string) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw Error(prefix + label + '，界面 ' + JSON.stringify(actual) + '，引擎 ' + JSON.stringify(expected));
      }
    }}.check;
    const publicEvents = events.filter(entry => entry.event.type !== 'gameStarted').reverse();
    report(log.length, publicEvents.length, '日志数量');
    for (const [index, entry] of log.entries()) {
      const recorded = publicEvents[index];
      const event = entry.event;
      if (event.type === 'drew' || event.type === 'deathEyeUsed') {

        report({type:event.type,seat:event.seat,count:event.count}, recorded.event, '公开摸牌或放回事件');
        if (!entry.text.startsWith(recorded.text)) throw Error(prefix + '私有说明与公开事件不一致');
      } else if (event.type === 'eliminated' && event.cause) {

        if (view.seats[event.seat].person !== 0) report(event.cause.yourLastOptions, null, '对手的出局选项保密');
        report({...event, cause:{...event.cause, yourLastOptions:null}}, recorded.event, '公开出局事件');
        report(entry.text, recorded.text, '公开出局文字');
      } else {
        report(event, recorded.event, '日志事件');
        report(entry.text, recorded.text, '公开日志文字');
      }
    }

    if (document.querySelector('.end-sheet')) {
      if (!view.result || events.at(-1)?.event.type !== 'gameOver') throw Error(prefix + '结果页没有对应的游戏结束事件');
      return;
    }

    report([...document.querySelectorAll('[data-testid="events"] li')].map(li => li.textContent),
      logLines.slice(0,3), '最新三条提示的顺序或文字');
    for (const row of document.querySelectorAll<HTMLElement>('[data-log-index]')) {
      report(row.textContent, logLines[log.length - 1 - Number(row.dataset.logIndex)],'抽屉逐条记录');
    }
    const decision = document.querySelector<HTMLElement>('.decision');
    report(decision?.dataset.request ?? null, request?.type ?? null, '决策类型');
    report(decision?.dataset.requestId ?? null, request ? String(request.id) : null, '决策编号');
    if (request?.type === 'respond' || request?.type === 'react') {

      const text = (key: string) => [responseText[key].label, responseText[key].preview ?? ''].join('/');
      const labels = new Set(request.options.map(o => text(o.key)));
      const buttons = [...document.querySelectorAll<HTMLElement>('.decision .responses button')];
      report(buttons.map(button => {
        const option = request.options.find(o => o.key === button.dataset.optionKey);
        if (!option) throw Error(prefix + '回应按钮没有合法选项');
        const main = 'cardId' in option ? option.cardId : view.hand.find(c => 'card:' + c.id === option.key)?.id;
        const carry = 'carryId' in option ? option.carryId : null;
        report(button.dataset.cardId,main == null ? undefined : String(main),'回应按钮主牌');
        report(button.dataset.carryId,carry == null ? undefined : String(carry),'回应按钮带牌');
        const preview = responseText[option.key].preview === undefined ? '' : button.querySelector('small')?.textContent;
        return [button.querySelector('b')?.textContent,preview].join('/');
      }),[...labels],'回应按钮及预览');
    } else if (request?.type === 'color') {

      report([...document.querySelectorAll<HTMLElement>('.decision [data-color]')].map(b => [b.dataset.color,b.querySelector('b')?.textContent]),
        request.options.map(o => [o.key,o.label]),'选色按钮');
    } else if (request?.type === 'save' || request?.type === 'confirm' || request?.type === 'target') {

      report([...document.querySelectorAll('.decision .choices button')].map(b => b.firstChild?.textContent),
        request.options.map(o => o.label.replace(/电脑 (\d+)/g, 'Robot $1')),'自救、确认或目标按钮');
    }
    const hand = [...document.querySelectorAll<HTMLElement>('.hand .hand-card')];
    const ids = {get(buttons: HTMLElement[]) {
      return buttons.map(button => Number(button.dataset.cardId));
    }}.get;
    report(ids(hand), view.hand.map(card => card.id), '手牌实体与顺序');
    const count = document.querySelector('.hand-title > span')?.textContent?.match(/·\s*(\d+)\s*张/);
    report(count ? Number(count[1]) : null, view.hand.length, '手牌标题的张数');

    const eligible = new Set<number>();
    if (request?.type === 'play' || request?.type === 'respond') {
      const staged = decision?.dataset.carryMain;

      if (staged !== undefined && request.options.some(option => option.cardId === Number(staged))) {
        eligible.add(Number(staged));
      }
      for (const option of request.options) {
        if (staged === undefined && option.cardId !== null) eligible.add(option.cardId);
        if (staged !== undefined && option.cardId === Number(staged) && option.carryId !== null) {
          eligible.add(option.carryId);
        }
      }
    } else if (request?.type === 'save') {
      for (const option of request.options) {
        const revealed = view.hand.find(card => card.kind === option.key);
        if (revealed) eligible.add(revealed.id);
      }
    } else if (request?.type === 'react') {
      for (const card of view.hand) {
        const key = 'card:' + card.id;
        if (request.options.some(o => o.key === key)) eligible.add(card.id);
      }
    } else if (request && !('options' in request)) {
      const candidates = request.type === 'orderCards' ? request.cards : request.candidates;
      const picked = new Set(ids([...document.querySelectorAll<HTMLElement>(
        '.hand-card:has(.pick-index), .reserved-cards button:has(.pick-index)')]));
      const reserved = [...document.querySelectorAll<HTMLElement>('.reserved-cards button')];
      const outside = candidates.filter(card => !view.hand.some(held => held.id === card.id));
      report(ids(reserved),outside.map(card => card.id),'待排序区实体与顺序');
      const ordinals = [...document.querySelectorAll('.hand-card .pick-index,.reserved-cards .pick-index')]
        .map(el => Number(el.textContent)).sort((a,b) => a-b);
      report(ordinals,Array.from({length:picked.size}, (_,i) => i+1),'多选实体顺序编号');
      const max = request.type === 'selectCards' ? request.max : candidates.length;
      for (const card of candidates) {
        if (request.type === 'duelPick' || picked.size < max || picked.has(card.id)) eligible.add(card.id);
      }
      report(ids(reserved.filter(el => el.dataset.legal === 'true')),
        outside.filter(card => eligible.has(card.id)).map(card => card.id),'待排序区合法集合');
    }
    report(ids(hand.filter(button => button.dataset.legal === 'true')),
      view.hand.filter(card => eligible.has(card.id)).map(card => card.id), '可出手牌集合');
  });
}

export async function waitForTableInput(page: Page) {

  await page.evaluate(() => new Promise<void>((resolve,reject) => {
    const ready = '.end-sheet,.overlay [aria-label="你已出局"],.decision[data-request],[role="alert"]';
    let last = document.querySelector('[data-testid="events"] li');
    let lastProgress = performance.now();
    const poll = () => {
      if (document.querySelector(ready)) { resolve(); return; }
      const current = document.querySelector('[data-testid="events"] li');
      if (current !== last) { last = current; lastProgress = performance.now(); }
      if (performance.now() - lastProgress > 6000) { reject(Error('连续 6 秒没有新事件或决策')); return; }
      setTimeout(poll,50);
    };
    poll();
  }));
}
