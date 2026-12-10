import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createTable } from '../../src/app/gameLog';
import { responseOptions } from '../../src/engine/chain';
import { toPlayerView, type ChainPublic } from '../../src/engine';
import { Responses } from '../../src/ui/Responses';
import { table } from '../helpers/table';

it('T-027/06 退回落在未保护席位，末张清手和无退路均不预告传牌', () => {
  const state = table([['r1'],['b2'],['g1'],['r-counter','g2']]);
  state.seats[1].alive = false;
  const chain:ChainPublic = {total:12,target:3,initiator:0,deliverer:2,lastAdder:2,locked:true,protected:[2],verdictColor:null,steps:[]};
  state.chain = chain;
  const markup = () => {
    const view = toPlayerView(state,3);
    const options = responseOptions(state,chain);
    return renderToStaticMarkup(createElement(Responses,{view,request:{type:'respond',id:1,seat:3,person:3,
      chain,options,prompt:'',coinActions:[]},answer:()=>{}}));
  };
  expect(markup()).toContain('→ ' + state.persons[0].name + ' · 新总数 12');
  state.seats[3].hand.pop();
  expect(markup()).toContain('清手获胜');
  expect(markup()).not.toMatch(/退回|新总数|交给下家/);
  chain.protected.push(0);
  expect(markup()).not.toMatch(/清手获胜|退回|新总数/);
});

it.each([[3,5,5,'possible','3–5，可能进入斩杀判定'],[19,19,20,'safe','19，达不到斩杀线']] as const)(
  'T-027/04 同一实收从 %i 到 %i 直接更新按钮与刻度',async (min,max,killLine,verdict,text) => {
    const {ChainPanel} = await import('../../src/ui/Chain');
    const state = createTable({seed:14,players:4});
    state.chain = {total:2,target:0,initiator:3,deliverer:3,lastAdder:3,locked:true,protected:[],verdictColor:'B',steps:[]};
    const initial = toPlayerView(state,0);
    const view = {...initial,takePreview:{...initial.takePreview!,min,max,killLine,verdict}};
    const request = {type:'respond' as const,id:4,seat:0,person:0,chain:state.chain,options:responseOptions(state,state.chain),prompt:'',coinActions:[]};
    for (const markup of [renderToStaticMarkup(createElement(Responses,{request,view,answer:()=>{}})),
      renderToStaticMarkup(createElement(ChainPanel,{view}))]) expect(markup).toContain(text);
  });

it('R-31 excludes a response that shares neither colour nor symbol', () => {
  const state = table([['r1'], ['r-d2', 'g-counter', 'b-dodge'], ['y1']], 'r-counter');
  const chain: ChainPublic = { total: 0, target: 1, initiator: 0, deliverer: 0, lastAdder: 0,
    locked: false, verdictColor: null, protected: [], steps: [] };
  const [, greenCounter, blueDodge] = state.seats[1].hand;
  const keys = responseOptions(state, chain).map(option => option.key);
  expect(keys).toContain('respond:' + greenCounter.id);
  expect(keys).not.toContain('respond:' + blueDodge.id);
});
