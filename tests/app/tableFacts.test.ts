import { describe, expect, it } from 'vitest';
import { createTable } from '../../src/app/gameLog';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { eventForSeat, eventLogFields, runGame, toPlayerView, type Agent } from '../../src/engine';
import { createHeuristicAgent } from '../../src/ai';
import { GameRuntime } from '../../src/engine/runtime';
import { beginCoinEvent, endCoinEvent, spendCoin } from '../../src/engine/coins';
import { startChain } from '../../src/engine/chain';
import { table } from '../helpers/table';
import { BetLedger, EliminationFacts } from '../../src/ui/Elimination';
import { Responses } from '../../src/ui/Responses';
import { ChainPanel, KillEvidence } from '../../src/ui/Chain';
import { describeTake, tableCopy } from '../../src/ui/tableCopy';
import { groupedLogRows } from '../../src/ui/logRows';
import type { LogEntry } from '../../src/app/eventLog';

const view = toPlayerView(createTable({seed:14,players:4}), 0);

describe('T-027 牌桌事实', () => {
  it('04 formats the three public take intervals without recalculating hidden draws', () => {
    expect(describeTake({min:15,max:89,verdict:'certain'})).toBe('15–89，必进斩杀判定');
    expect(describeTake({min:3,max:5,verdict:'possible'})).toBe('3–5，可能进入斩杀判定');
    expect(describeTake({min:19,max:19,verdict:'safe'})).toBe('19，达不到斩杀线');
  });
  it('01 opening protection uses the actual three or six seats and the configured rule', () => {
    for (const count of [3,6]) expect(tableCopy.protection(count,true)).toContain(`前 ${count} 个普通回合不能发动数字效果`);
    expect(tableCopy.protection(3,false)).toContain('首轮保护已关闭');
  });
  it('05 identifies the acting receiver separately from the ordinary turn owner', () => {
    const chain = {target:3,initiator:2,deliverer:0,total:4,locked:false,verdictColor:null,lastAdder:null,steps:[],protected:[]};
    expect(tableCopy.actor({...view,current:2,chain},null)).toBe('等Robot 3 回应（Robot 2 的回合）');
    expect(tableCopy.actor({...view,current:2,chain:{...chain,target:0}},null)).toBe('等你回应（Robot 2 的回合）');
  });
  it('07 groups by engine event ID and preserves every original line in time order', () => {
    const chain = {id:1,kind:'chain'} as const;
    const duel = {id:2,kind:'duel'} as const;
    const entries: LogEntry[] = [
      {event:{type:'chainPassed',from:0,to:1,total:4},text:'加码',group:chain},
      {event:{type:'chainBounced',from:1,to:0,total:4},text:'退回',group:chain},
      {event:{type:'took',seat:0,total:5,flipped:1,drawn:4},text:'接下',group:chain},
      {event:{type:'duelStarted',seat:2,target:0},text:'挑战',group:duel},
    ];
    const rows = groupedLogRows([...entries].reverse(),new Set([1,2]));
    expect(rows.filter(row=>row.kind==='group').map(row=>row.text)).toEqual(['决斗 · 第 2 事件 · 1 条','连锁 · 第 1 事件 · 3 条 · 实收 5 = 翻 1 + 摸 4']);
    expect(rows.filter(row=>row.kind==='entry').map(row=>row.text)).toEqual(['挑战','加码','退回','接下']);
  });
});

it('02 seed 836 displays the original event-4 stake, final event 3 and returned principal', async () => {
  const seed = 836;
  const state = createTable({seed,players:4});
  const agents = state.persons.map((_,i) => createHeuristicAgent({seed:((seed ^ 0xa5a5a5a5) + i * 0x9e3779b9) >>> 0}));
  await runGame(state,{agents});
  const text = renderToStaticMarkup(createElement(BetLedger,{view:toPlayerView(state,0),history:true}));
  expect(text).toContain('截至第 3 事件终局');
  expect(text).toContain('Robot 3 · 押第 4 事件');
  expect(text).toContain('作废 · 返本 1 · 奖池分得 0 · 遗币分得 0');
});

it('02 shows both attached bettors and their separate proceeds from the actual settlement', async () => {
  const state = createTable({seed:4,players:4});
  state.evilPot = 3;
  state.persons[1].coins = 2;
  const runtime = new GameRuntime(state,{agents:[]});
  const ledger = () => renderToStaticMarkup(createElement(BetLedger,{view:toPlayerView(state,0)})).replace(/<[^>]+>/g,' ');
  for (const seat of [3,2]) await spendCoin(runtime,seat,'malice');
  expect(ledger().match(/已押注，待挂入/g)).toHaveLength(2);
  await beginCoinEvent(runtime,'chain');
  expect(ledger().match(/已挂/g)).toHaveLength(2);
  state.seats[1].alive = false;
  state.eliminationOrder.push(1);
  await endCoinEvent(runtime);
  expect(ledger()).toMatch(/Robot 3 · 押第 1 事件\s+押中 · 返本 1 · 奖池分得 2 · 遗币分得 1/);
  expect(ledger()).toMatch(/Robot 2 · 押第 1 事件\s+押中 · 返本 1 · 奖池分得 1 · 遗币分得 1/);
});

it.each([false,true])('03 real packet of one flip and nineteen draws, receipt and elimination evidence; reflected=%s', async reflected => {
  const state = table([['r1'],reflected ? ['w-laststand','y1'] : ['r-counter','y1'],['g1']],'r2',['b1']);
  state.publicPool = 1;
  state.persons[0].coins = 0;
  const actor:Agent = {async decide(req) {return {optionKey:req.type === 'save' ? 'lastStand' : 'take'};}};
  const entries:LogEntry[] = [];
  let hit = '', out = '', privateHidden = '';
  const runtime = new GameRuntime(state,{agents:[actor,actor,actor],onEvent(event,snapshot) {
    const observer = reflected ? 0 : 1;
    const current = toPlayerView(snapshot,observer);
    const logEntry = {event:eventForSeat(event,observer),text:'',...eventLogFields(event,current),
      group:{id:snapshot.eventCounter,kind:'chain' as const}};
    entries.unshift(logEntry);
    if (event.type === 'killMoment' && event.seat === observer) {
      hit = renderToStaticMarkup(createElement(KillEvidence,{view:current,entries,
        killMoment:{seat:observer,count:event.count,line:current.killLine,reflected}}));
    }
    if (event.type === 'eliminated' && event.seat === observer) {
      out = renderToStaticMarkup(createElement(EliminationFacts,{view:current,entry:logEntry}));
      privateHidden = renderToStaticMarkup(createElement(EliminationFacts,{
        view:toPlayerView(snapshot,2),entry:{...logEntry,event:eventForSeat(event,2)},
      }));
    }
  }});
  await startChain(runtime,0,{card:state.discardPile[0],carry:null,total:19,locked:true,verdictColor:'B'});
  for (const result of [hit,out]) {
    expect(result).toContain('实收 20 = 翻 1 + 摸 19');
    expect(result).toContain('当时斩杀线 20');
    expect(result).toContain(reflected ? '背水反扑 · 发起' : '连锁 · 发起');
  }
  expect(out).toContain(reflected ? '本次无回应步骤' : '你当时可选：红 反、接下');
  expect(privateHidden).not.toContain('你当时可选');
  expect(privateHidden).not.toContain('红 反');
});

it('03 duel receipt uses the original person occupying each seat; the viewer had no respond step', () => {

  const current = {...view,seat:1,seats:[view.seats[2],view.seats[0],view.seats[3],view.seats[1]]};
  const entry:LogEntry = {event:{type:'eliminated',seat:0,lastAdder:2,cause:{source:'duel',received:21,flipped:0,
    drawn:21,killLine:20,initiator:3,lastRaiser:2,yourLastOptions:{id:99,type:'react',options:[],coinActions:[]}}},
    text:'',personsBySeat:[0,1,2,3]};
  const text = renderToStaticMarkup(createElement(EliminationFacts,{view:current,entry}));
  expect(text).toContain('你 · 实收 21 = 翻 0 + 摸 21');
  expect(text).toContain('决斗 · 发起 Robot 3 · 最后加码 Robot 2');
  expect(text).toContain('本次无回应步骤');
});

it('04 seed 458 shows the engine’s 15–92 verdict on both the tension meter and the take button', async () => {
  const seed = 458;
  const state = createTable({seed,players:4});
  let checked = 0;
  const agents:Agent[] = state.persons.map((_,i) => {
    const bot = createHeuristicAgent({seed:((seed ^ 0xa5a5a5a5) + i * 0x9e3779b9) >>> 0});
    return {pollCoin:bot.pollCoin, decide(req,view,signal) {
      if (view.normalTurns === 5 && req.type === 'respond' && req.seat === 1 && view.takePreview?.min === 15) {
        const meter = renderToStaticMarkup(createElement(ChainPanel,{view}));
        const actions = renderToStaticMarkup(createElement(Responses,{request:req,view,answer:()=>{}}));
        expect(meter).toContain('15–92，必进斩杀判定');
        expect(actions).toContain('15–92，必进斩杀判定');
        checked++;
      }
      return bot.decide(req,view,signal);
    }};
  });
  await runGame(state,{agents});
  expect(checked).toBeGreaterThan(0);
});
