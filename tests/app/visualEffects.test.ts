import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createGame, toPlayerView, type GameEvent } from '../../src/engine';
import { Decisions } from '../../src/ui/Decisions';
import { Feedback } from '../../src/ui/fx/Feedback';
import { CardFace } from '../../src/ui/cards';
import { EggBanner } from '../../src/ui/fx/AtmosphereFx';
import { quietTable, type Atmosphere } from '../../src/app/atmosphere';

const view = toPlayerView(createGame({seed:25,players:4}), 0);
const atmosphere: Atmosphere = {...quietTable,
  intensity:.72, mood:'dark', danger:.86, handReaction:'relief', hitSeat:null, unoSeat:null, eyePhase:null, powerCardIds:[view.hand[0].id],
  eggs:['combo'], eggHistory:[{kind:'combo',turn:4}], comboDigit:7,
  curve:[{intensity:.2,mood:'neutral'},{intensity:.4,mood:'neutral'},{intensity:.72,mood:'dark'}],
};
const renderFeedback = (event: GameEvent, extra: Partial<React.ComponentProps<typeof Feedback>> = {}) => renderToStaticMarkup(createElement(Feedback, {
  event, view, duration:420, finish:()=>{}, skip:()=>{}, ...extra,
}));

it('T-017 renders a bounded death-eye black field, last-stand ripple, +10 pop and parry cue', () => {
  expect(renderFeedback({type:'deathEyeUsed',seat:0,count:5,privateTo:{seat:0,drawn:[],returned:[]}}))
    .toContain('data-testid="death-eye-scene"');
  expect(renderFeedback({type:'lastStandDiscarded',seat:0,count:2})).toContain('data-testid="last-stand-ripple"');
  expect(renderFeedback({type:'cardPlayed',seat:0,card:{id:901,kind:'wild10',color:null,value:null},carry:null}))
    .toContain('data-testid="plus-ten-impact"');
  expect(renderFeedback({type:'cardPlayed',seat:0,card:{id:902,kind:'parry8',color:null,value:null},carry:null}))
    .toContain('data-testid="parry-arrow"');
  expect(renderFeedback({type:'cardPlayed',seat:0,card:{id:903,kind:'num',color:'R',value:4},carry:{id:904,kind:'counter',color:'R',value:null}}))
    .toContain('data-testid="parry-arrow"');
});

it('T-017 keeps the death-eye field across the public draw phase and marks its closing phase', () => {
  const draw = renderFeedback({type:'drew',seat:0,count:5,privateTo:{seat:0,cards:[]}}, {deathEyePhase:'scan'});
  expect(draw).toContain('data-eye-phase="scan"');
  const close = renderFeedback({type:'deathEyeUsed',seat:0,count:5,privateTo:{seat:0,drawn:[],returned:[]}}, {deathEyePhase:'closing'});
  expect(close).toContain('data-eye-phase="closing"');
});

it('T-017 marks one-shot power-card and hand reaction states for reduced-motion-safe CSS', () => {
  const html = renderToStaticMarkup(createElement(Decisions, {view, request:null, paused:false, answer:()=>{}, atmosphere}));
  expect(html).toContain('data-hand-react="relief"');
  expect(html).toContain('data-power="true"');
  expect(html).toContain('data-hand-danger');
});

it('T-017 exposes each current-game egg once without covering controls', () => {
  const html = renderToStaticMarkup(createElement(EggBanner, {atmosphere}));
  expect(html).toContain('data-egg="combo"');
  expect(html).toContain('data-egg-kind="combo"');
  expect(html).toContain('同号三连');
  expect(html).toContain('>7</b>');
});

it('T-017 keeps a separate printable symbol layer for the backwater tremor', () => {
  const number = {id:990,kind:'num',color:'R',value:8} as const;
  const html = renderToStaticMarkup(createElement(CardFace, {card:number}));
  expect(html).toContain('class="card-symbol-layer"');
  expect(html).toContain('data-card-symbol="8"');
});
