import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createGame, legalPlays, previewTake, toPlayerView, type DecisionRequest } from '../../src/engine';
import { Decisions } from '../../src/ui/Decisions';
import { ChainPanel, SeatBadges } from '../../src/ui/Chain';

const view = toPlayerView(createGame({seed: 7, players: 4}), 0);
const base = {id: 1, person: 0, seat: 0, prompt: '请选择', coinActions: []} as const;
const options = [{key: 'take', label: '接下惩罚', cardId: null, carryId: null, preview: '接下连锁'}];
function render(request: DecisionRequest) {
  return renderToStaticMarkup(createElement(Decisions, {view, request, paused: false, answer: () => {}}));
}

it('G-10 RV-013/RV-016 shows bounded hand selection, click order and mandatory duel confirmation', () => {
  const cards = view.hand.slice(0, 2);
  const order = render({...base, type: 'orderCards', cards});
  expect(order).toContain('第 1 张在牌堆最上面');
  expect(order).toContain('已选 0 / 需 2 张');
  expect(order.match(/data-legal="true"/g)).toHaveLength(2);
  expect(order).toContain('disabled="">确认顺序');
  const selection = render({...base, type: 'selectCards', candidates: cards, min: 1, max: 2, reason: '弃牌'});
  expect(selection).toContain('disabled="">确认选择');
  const duel = render({...base, type: 'duelPick', candidates: cards});
  expect(duel).toContain('disabled="">确认扣牌');
});

it('G-10 renders engine option labels for every generic button request', () => {
  const chain = {total: 4, target: 0, deliverer: 1, initiator: 1, lastAdder: 1,
    locked: false, verdictColor: null, protected: [], steps: []};
  const requests: DecisionRequest[] = [
    {...base, type: 'save', options},
    {...base, type: 'confirm', options},
    {...base, type: 'target', options: [{...options[0], seat: 1}]},
  ];
  const response = renderToStaticMarkup(createElement(Decisions,{view:{...view,chain,
    takePreview:previewTake(4,null,view.drawCount,view.discardCount,20)},request:{...base,type:'respond',chain,options},paused:false,answer:()=>{}}));
  expect(response).toContain('接下惩罚');
  expect(response).toContain('接下实收 4，达不到斩杀线 / 斩杀线 20');
  for (const request of requests) expect(render(request)).toContain('>接下惩罚</button>');
});

it.each([19, 20, 21])('RV-003 shows the projected pre-flip total %i against the kill line', total => {
  const chain = {total, target: 0, deliverer: 1, initiator: 1, lastAdder: 1,
    locked: true, verdictColor: 'R' as const, protected: [0], steps: []};
  const html = renderToStaticMarkup(createElement(Decisions, {
    view: {...view, chain, killLine: 20, takePreview:previewTake(total,'R',30,1,20)}, request: null, paused: false, answer: () => {},
  }));
  expect(html).toContain('你被连锁打中！');
  expect(html).toContain('接下实收 ' + (total + 1) + '–30，必进斩杀判定');
  expect(html).toContain('斩杀线 20');
  expect(html).toContain('黑弃带闪／反');
  expect(html).toContain('受击</');
  expect(html).toContain('保护</');
});

it('RV-003 shows a locked verdict color and moves the target badge with the public chain', () => {
  const chain = {total: 6, target: 2, deliverer: 0, initiator: 1, lastAdder: 0,
    locked: true, verdictColor: 'G' as const, protected: [1], steps: []};
  const panel = renderToStaticMarkup(createElement(ChainPanel, {view: {...view, chain}}));
  expect(panel).toContain('已锁');
  expect(panel).toContain('data-color="G"');
  expect(panel).toContain('猜绿色');
  const badges = (seat: number) => renderToStaticMarkup(createElement(SeatBadges, {seat, chain}));
  expect(badges(2)).toContain('受击');
  expect(badges(1)).toContain('发起');
  expect(badges(1)).toContain('保护');
  expect(badges(0)).not.toContain('受击');
  expect(renderToStaticMarkup(createElement(ChainPanel, {view}))).toBe('');
});

it('R-17 / R-18 renders the actual receipt, save effects and backlash destination', () => {
  const killMoment = {seat: 0, count: 23, line: 20, reflected: true};
  for (const [key, label, effect] of [
    ['deathEye', '亮出死亡之眼', '免于出局，收下这叠牌'],
    ['lastStand', '亮出背水一战', '将整叠牌交给连锁发起人'],
    ['mercy', '花一枚硬币使用仁慈', '整叠牌放回堆底，保留手牌'],
  ]) {
    const request = {...base, type: 'save', options: [{key, label}]} as const;
    const html = renderToStaticMarkup(createElement(Decisions, {view, request, killMoment, paused: false, answer: () => {}}));
    expect(html).toContain('斩杀时刻！你收到 23 张，斩杀线 20');
    expect(html).toContain(label);
    expect(html).toContain(effect);
  }
  const panel = renderToStaticMarkup(createElement(ChainPanel, {view, killMoment}));
  expect(panel).toContain('背水反扑 → 发起人' + view.seats[0].name);
});

it('R-25 keeps ordinary decisions usable when both optional coin actions are available', () => {
  const html = render({...base, type: 'confirm', options: [{key: 'yes', label: '发动'}], coinActions: ['mercy', 'malice']});
  expect(html).toContain('>发动</button>');
  expect(html).not.toContain('仁慈重摸');
  expect(html).not.toContain('邪恶押注');
});

it.each([
  ['duelChallenge', 'parry4', '弹反 +4', '取消决斗，不加牌'],
  ['duelMode', 'counter', '红 反', '改为比小'],
  ['swap', 'dodge', '红 闪', '取消换位'],
  ['shuffle', 'counter', '红 反', '撤销否决'],
] as const)('RV-012 %s groups duplicate reactions and highlights both physical cards', (context, kind, label, effect) => {
  const first = {id: 1, kind, value: null, color: kind === 'parry4' ? null : 'R' as const};
  const hand = [first, {...first, id:2}];
  const request: DecisionRequest = {...base, type:'react', context, high:true, veto:true,
    options: [...hand.map(c => ({key:'card:' + c.id, label})), {key:'pass', label:'不出'}]};
  const html = renderToStaticMarkup(createElement(Decisions, {view:{...view, hand}, request, paused:false, answer:() => {}}));
  expect(html.split('<b>' + label + '</b>')).toHaveLength(2);
  expect(html).toContain(effect);
  expect(html.match(/data-legal="true"/g)).toHaveLength(2);
  expect(html.match(/<img /g)).toHaveLength(3);
});

it('R-01/R-27 caps a locked verdict preview when only three recyclable cards remain', () => {
  const chain = {total:20, target:0, initiator:1, deliverer:1, lastAdder:1,
    locked:true, verdictColor:'R' as const, protected:[], steps:[]};
  const html = renderToStaticMarkup(createElement(Decisions, {
    view:{...view,chain,drawCount:0,discardCount:4,takePreview:previewTake(20,'R',0,4,20)}, request:{...base,type:'respond',chain,options},
    paused:false, answer:() => {},
  }));
  expect(html).toContain('接下实收 3，达不到斩杀线 / 斩杀线 20');
  expect(html).not.toContain('会进入斩杀时刻');
  expect(html).not.toContain('＋翻牌');
});

it('G-10 explains ordinary mismatches and forced draws on unavailable cards', () => {
  const drawnId = view.hand.find(card => card.color === null)!.id;
  for (const afterDraw of [false, true]) {
    const options = legalPlays(view.hand, view.currentColor, view.currentSymbol, afterDraw ? drawnId : undefined);
    const html = render({...base, type: 'play', options, afterDraw});
    const reason = afterDraw ? '必须包含刚摸到的牌' : '需要同色、同数字或同符号';
    const disabled = html.match(/<button[^>]*data-legal="false"[^>]*>/g) ?? [];
    expect(disabled.length).toBeGreaterThan(0);
    expect(disabled.every(tag => tag.includes(reason))).toBe(true);
  }
});

it('R-02/R-17 only highlights the physical copy that the save request can reveal', async () => {
  const {table} = await import('../helpers/table');
  const {GameRuntime} = await import('../../src/engine/runtime');
  const {receivePacket} = await import('../../src/engine/kill');
  const state = table([['r1'],['w-deatheye','w-deatheye','g6'],['g1']]);
  const physical = state.seats[1].hand[0].id;
  let offered: number[] = [], revealed: number | undefined;
  const runtime = new GameRuntime(state,{
    agents:state.seats.map(() => ({
      async decide(request,view) {
        expect(request.type).toBe('save');
        const html = renderToStaticMarkup(createElement(Decisions,{view,request,paused:false,answer:() => {}}));
        offered = [...html.matchAll(/data-card-id="(\d+)" data-legal="true"/g)].map(match => Number(match[1]));
        return {optionKey:'deathEye'};
      },
    })),
    onEvent(event) { if (event.type === 'saveRevealed') revealed = event.card.id; },
  });
  const packet = state.drawPile.splice(-20);
  state.pendingCards.push(...packet);
  await receivePacket(runtime,{target:1,initiator:0,lastAdder:0},packet);
  expect(revealed).toBe(physical);
  expect(offered).toEqual([revealed]);
});
