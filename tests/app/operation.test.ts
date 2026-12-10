import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createGame, toPlayerView, type DecisionRequest, type PlayOption } from '../../src/engine';
import { Decisions, defaultSelection, groupPlayOptions } from '../../src/ui/Decisions';
import { acceptWinRates, formatWinRate } from '../../src/ui/Responses';

const view = toPlayerView(createGame({seed:7,players:4}), 0);
const base = {id:1, person:0, seat:0, prompt:'', coinActions:[]} as const;

it('T-035 groups each Wild into its solo play and every legal carry', () => {
  const options = [
    {cardId:1, carryId:null},
    {cardId:1, carryId:2},
    {cardId:1, carryId:3},
    {cardId:4, carryId:null},
  ];
  expect(groupPlayOptions(options)).toEqual([
    {mainId:1, solo:true, carries:[2,3]},
    {mainId:4, solo:true, carries:[]},
  ]);
  expect(groupPlayOptions([{cardId:1, carryId:2},{cardId:1, carryId:3}])).toEqual([
    {mainId:1, solo:false, carries:[2,3]},
  ]);
});

it('T-035 preselects the whole colour for Wild Discard but not for other selections', () => {
  const candidates = view.hand.slice(0,3);
  const wild = {...base, type:'selectCards', candidates, min:0, max:candidates.length, reason:'黑弃',
    promptMessage:{key:'prompt.discardExtras', params:{color:'R'}}} as DecisionRequest;
  expect(defaultSelection(wild)).toEqual(candidates.map(card => card.id));
  const deathEye = {...base, type:'selectCards', candidates, min:2, max:2, reason:'死亡之眼',
    promptMessage:{key:'prompt.deathEye', params:{count:2}}} as DecisionRequest;
  expect(defaultSelection(deathEye)).toEqual([]);
  expect(defaultSelection(null)).toEqual([]);
});

it('T-035 formats approximate odds and ignores a stale worker reply', () => {
  expect(formatWinRate(0.34)).toBe('≈ 34%');
  expect(formatWinRate(0)).toBe('≈ 0%');
  expect(formatWinRate(1.4)).toBe('≈ 100%');
  expect(formatWinRate(undefined)).toBe('—');
  expect(formatWinRate(Number.NaN)).toBe('—');
  const rates = new Map([['a', 0.5]]);
  expect(acceptWinRates(7, 7, rates)).toBe(rates);
  expect(acceptWinRates(8, 7, rates)).toBeNull();
  expect(acceptWinRates(undefined, 7, rates)).toBeNull();
});

it('T-035 lists play options as rows with a small estimating badge, hidden when advice is off', () => {
  const options = view.hand.slice(1,3).map((card, i): PlayOption => ({
    key:'play:' + card.id, label:'出 ' + card.id, cardId:card.id, carryId:null, preview:'出牌',
    numberEffect:i === 0 ? 'available' : undefined,
  }));
  const request: DecisionRequest = {...base, type:'play', options, afterDraw:false};
  const html = renderToStaticMarkup(createElement(Decisions, {view, request, paused:false, answer:() => {}}));
  expect(html.match(/data-option-row/g)).toHaveLength(2);
  expect(html.match(/data-win-rate="loading"/g)).toHaveLength(2);
  expect(html).toContain('估算中…');
  const hidden = renderToStaticMarkup(createElement(Decisions, {view, request, paused:false, showAdvice:false, answer:() => {}}));
  expect(hidden).not.toContain('data-win-rate');
});
