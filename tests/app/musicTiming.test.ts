import { afterEach, expect, it, vi } from 'vitest';
import { Radio, type Station, type Track } from '../../src/ui/audio/radio';

class Media {
  static elements:Media[] = [];
  src = '';
  currentTime = 0;
  duration = 60;
  playbackRate = 1;
  preservesPitch = false;
  paused = true;
  ontimeupdate?:()=>void;
  constructor() { Media.elements.push(this); }
  getAttribute() {return this.src;}
  removeAttribute() {this.src='';}
  async play() {this.paused=false;}
  pause() {this.paused=true;}
}
class Gain {
  gain = {value:1,cancelScheduledValues:vi.fn(),setValueAtTime:vi.fn(),setTargetAtTime:vi.fn(),linearRampToValueAtTime:vi.fn()};
  connect(target:Gain) {return target;}
}
const track:Track = {title:'测试曲',file:'main.m4a',seconds:60,bpm:120,beatsPerBar:3};
function stream(file:string) {
  const media=Media.elements.find(m=>m.src.endsWith('/'+file));
  if (!media) throw Error('No media element for '+file);
  return media;
}
async function play(tracks:Track[]) {
  vi.useFakeTimers();
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('Audio',Media);
  const ctx = {get currentTime(){return performance.now()/1000;},createGain:()=>new Gain(),createMediaElementSource:()=>new Gain()};
  const radio=new Radio(ctx as unknown as AudioContext,new Gain() as unknown as GainNode,()=>{},()=>{throw Error('media failed');});
  const station:Station={id:'test',name:'测试',description:'',tracks};
  radio.select(station,true);
  await vi.advanceTimersByTimeAsync(0);
  return radio;
}
afterEach(()=>{Media.elements=[];vi.useRealTimers();vi.unstubAllGlobals();});

it('T-017 quantises the starts of independent music phrases in 3/4 at the actual media rate', async ()=>{
  const major={file:'major',hitMs:820};
  const power={file:'power',hitMs:1500};
  const radio=await play([{...track,stingers:{major,power}}]);
  const main=stream('main.m4a');
  main.currentTime=.75;
  main.playbackRate=1.1;
  const moodPhrase=vi.fn(), powerPhrase=vi.fn();
  radio.adapt(.7,'bright',moodPhrase);
  radio.power(powerPhrase);

  await vi.advanceTimersByTimeAsync(224);
  expect(powerPhrase).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(6);
  expect(powerPhrase).toHaveBeenCalledWith(power);
  expect(moodPhrase).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(420);
  expect(moodPhrase).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(45);
  expect(moodPhrase).toHaveBeenCalledWith(major);
  radio.pause();
});

it('T-017 a legacy track without layers or phrases can accelerate for an acquired card and recover', async ()=>{
  const radio=await play([track]);
  const main=stream('main.m4a');
  main.currentTime=.25;
  radio.adapt(.5,'neutral');
  radio.power(()=>{});
  await vi.advanceTimersByTimeAsync(255);
  expect(main.preservesPitch).toBe(true);
  expect(main.playbackRate).toBeGreaterThan(1.02);
  await vi.advanceTimersByTimeAsync(1100);
  expect(main.playbackRate).toBeCloseTo(1.02);
  expect(Media.elements).toHaveLength(2);
  radio.pause();
});

it('T-017 keeps the temporary power boost through a later atmosphere update and clears it on pause', async ()=>{
  const radio=await play([track]);
  const main=stream('main.m4a');
  main.currentTime=.25;
  radio.power(()=>{});
  await vi.advanceTimersByTimeAsync(260);
  const boosted=main.playbackRate;
  expect(boosted).toBeGreaterThan(1);
  radio.adapt(.9,'dark');
  expect(main.playbackRate).toBe(boosted);
  radio.pause();
  expect(main.playbackRate).toBe(1);
  radio.resume();
  await vi.advanceTimersByTimeAsync(0);
  expect(main.playbackRate).toBe(1);
  radio.pause();
});

it('T-017 corrects pulse drift above 30 ms and releases both outgoing streams after crossfade', async ()=>{
  const radio=await play([{...track,layers:{pulse:'pulse.m4a'}},{...track,file:'next.m4a'}]);
  const main=stream('main.m4a'),pulse=stream('pulse.m4a');
  expect(pulse.paused).toBe(false);
  main.currentTime=1;
  pulse.currentTime=.98;
  main.ontimeupdate?.();
  expect(pulse.currentTime).toBe(.98);
  pulse.currentTime=.96;
  main.ontimeupdate?.();
  expect(pulse.currentTime).toBe(1);
  radio.step(1);
  await vi.advanceTimersByTimeAsync(2600);
  expect(stream('next.m4a').paused).toBe(false);
  expect(main.paused).toBe(true);
  expect(pulse.paused).toBe(true);
  radio.pause();
});
