import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Decisions } from '../../src/ui/Decisions';
import { impactBoundary } from '../../src/ui/fx/clock';
import { player } from '../../src/ui/audio/player';
import manifest from '../../public/audio/manifest.json';
import { expect, it, vi } from 'vitest';
import { createGame, toPlayerView, type GameEvent, type PlayerView } from '../../src/engine';
import { createScore, scenes } from '../../src/ui/fx/score';
import { GameController, eventDuration } from '../../src/app/controller';

it.each([3,4,5,6])('T-015 deals each seat once per round and fits the instant opening under 500 ms (%i seats)', players => {
  const view = toPlayerView(createGame({players,seed:110}),0);
  const event: GameEvent = {type:'gameStarted',firstSeat:2};
  const score = createScore();
  const duration = score.present(event,view,'instant',0);
  const scene = scenes.get(event)!;
  expect(duration).toBeLessThanOrEqual(500);
  expect(scene.deal!.seats).toEqual(Array.from({length:players*10},(_,i) => i%players));
  expect(scene.beats.map(b => b.key)).toEqual(Array(players*10).fill('card.draw'));
  expect(scene.beats.at(-1)!.at-scene.start).toBeLessThan(duration);
  score.cancel();
  expect(scene.abort.signal.aborted).toBe(true);
});

it('T-015 staggers the carried card and reserves time after each landing', () => {
  const view = toPlayerView(createGame({players:4,seed:110}),0);
  const e: GameEvent = {type:'cardPlayed',seat:0,card:view.hand[0],carry:view.hand[1]};
  const time = createScore().present(e,view,'medium',eventDuration(e,'medium'));
  const scene = scenes.get(e)!;
  expect(scene.beats.map(b=>b.key)).toEqual(['card.play','card.carry']);
  expect(scene.beats[1].at-scene.beats[0].at).toBeGreaterThan(200);
  expect(scene.beats[1].at-scene.start).toBeLessThan(time);
});

it('T-015 the screenshot replay retains real hand geometry candidates through kill, peel and result', async () => {
  const game = new GameController({seed:55,players:4,speed:'instant',autoplay:true});
  const events:string[] = [];
  let minHand = Infinity;
  let alive = true;
  let spectator = '';
  const watch = (view:PlayerView) => {
    if (view.seats[view.seat!].alive) return;
    spectator = renderToStaticMarkup(createElement(Decisions,{view,request:null,paused:false,answer:()=>{}}));
  };
  game.store.subscribe(() => {
    const view = game.store.getSnapshot().view!;
    const event = game.presentation?.event;
    if (!event) return;
    events.push(event.type);
    minHand = Math.min(minHand,view.hand.length);
    alive &&= view.seats[view.seat!].alive;
  });
  try {
    await game.start();
    expect(alive).toBe(true);
    expect(minHand).toBeGreaterThan(0);
    const order = ['cardPlayed','chainStarted','killMoment','flipped','gameOver'].map(k => events.indexOf(k));
    expect(order.every((n,i) => n>=0 && (!i || n>order[i-1]))).toBe(true);
  } finally { game.dispose(); }

  const eliminated = new GameController({seed:110,players:4,speed:'instant',autoplay:true});
  eliminated.store.subscribe(() => {if (!spectator) watch(eliminated.store.getSnapshot().view!);});
  try {
    await eliminated.start();
    expect(spectator).toContain('正在观看剩余玩家的对局');
    expect(spectator).toContain('场上剩余');
    expect(spectator).toContain('斩杀线');
  } finally { eliminated.dispose(); }
});

it('T-015 quantizes the actual seed 110 cue sequence at controlled 60 Hz and 30 Hz refresh intervals', async () => {
  vi.useFakeTimers();
  const score = createScore();
  const clips: Partial<Record<Parameters<typeof player.hitMs>[0],{hitMs:number}>> = manifest.sfx.alloy;
  vi.spyOn(player,'hitMs').mockImplementation(key => clips[key]?.hitMs ?? 0);
  const peaks:number[] = [];
  const game = new GameController({seed:110,players:4,speed:'medium',autoplay:true},(e,v,speed,base) => {
    const duration = score.present(e,v,speed,base);
    peaks.push(...scenes.get(e)!.beats.map(beat => beat.at));
    return duration;
  });
  try {
    const done = game.start();
    await vi.runAllTimersAsync();
    await done;
    expect(game.store.getSnapshot().view?.result).toBeTruthy();
    for (const hz of [60,30]) {
      const interval = 1000/hz;
      const deltas = peaks.map(peak => Math.abs(Math.ceil(impactBoundary(peak,interval)/interval)*interval-peak)).sort((a,b) => a-b);
      const median = (deltas[Math.floor((deltas.length-1)/2)]+deltas[Math.floor(deltas.length/2)])/2;
      const p95 = deltas[Math.ceil(deltas.length*.95)-1];
      console.log('T-015 sampled-clock model', {hz,count:deltas.length,median,p95,max:deltas.at(-1)});
      expect(median).toBeLessThanOrEqual(10);
      expect(p95).toBeLessThanOrEqual(20);
      expect(deltas.at(-1)!).toBeLessThanOrEqual(interval/2+.001);
    }
  } finally {game.dispose(); vi.restoreAllMocks(); vi.useRealTimers();}
});
