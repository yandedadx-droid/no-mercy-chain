import { expect, it, vi } from 'vitest';
import { createGame, toPlayerView, type GameEvent } from '../../src/engine';
import { choreograph } from '../../src/ui/fx/choreography';
import { scenes } from '../../src/ui/fx/score';
import type { Impact } from '../../src/ui/fx/clock';

it.each([504,535])('T-015 pre-schedules the impact and records the delivered frame at %i ms', frame => {
  const audioPeak = 500;
  const event:GameEvent = {type:'killMoment',seat:0,count:22,initiator:1};
  const view = toPlayerView(createGame({players:4,seed:110}),0);
  scenes.set(event,{start:0,abort:new AbortController(),beats:[{
    key:'kill.moment',at:audioPeak,hitMs:460,playback:{outputStart:40,contextStart:.04,hitMs:460},
  }]});
  let timeline = 0;
  const animations: {startTime:number; readonly currentTime:number; cancel:()=>void}[] = [];
  const element = {
    dataset:{} as Record<string,string>,style:{setProperty:vi.fn()},
    getBoundingClientRect:() => ({x:0,y:0,width:20,height:20}),
    closest:() => element,querySelector:() => element,querySelectorAll:() => [],
    animate:() => {
      const animation = {startTime:0,get currentTime() {return timeline-this.startTime;},cancel:vi.fn()};
      animations.push(animation);
      return animation;
    },
  };
  let callback!:FrameRequestCallback;
  const impacts: Impact[] = [];
  vi.stubGlobal('requestAnimationFrame',(next:FrameRequestCallback) => {callback=next; return 1;});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());
  vi.stubGlobal('location',{search:'?debug=1'});
  vi.stubGlobal('window',{dispatchEvent:(e:CustomEvent<Impact>) => impacts.push(e.detail)});
  vi.stubGlobal('MutationObserver',class {observe() {} disconnect() {}});
  let stop: (() => void) | undefined;
  try {
    stop = choreograph(element as unknown as HTMLElement,event,view);
    const count = animations.length;
    expect(count).toBeGreaterThan(0);
    expect(animations.some(a => Math.abs(a.startTime-(audioPeak-1000/120))<.001)).toBe(true);
    timeline=490;
    callback(timeline);
    expect(impacts).toHaveLength(0);
    timeline=frame;
    callback(timeline);
    expect(impacts.map(i => i.delta)).toEqual([frame-audioPeak]);
    expect(animations).toHaveLength(count);
  } finally {stop?.(); vi.unstubAllGlobals();}
});
