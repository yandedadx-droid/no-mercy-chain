import { expect, it } from 'vitest';
import { FrameQuality } from '../../src/ui/fx/quality';

it('T-027/16 reduces decorations for sustained stalls, ignores isolated hitches and recovers slowly', () => {
  const quality = new FrameQuality();
  let time = 0;
  function feed(frames:number, gap:number) {
    for (let i=0; i<frames; i++) quality.sample(time+=gap);
  }
  feed(50,16.7); feed(1,120); feed(80,16.7);
  expect(quality.level).toBe('full');
  feed(70,35);
  expect(quality.level).toBe('light');
  feed(120,16.7);
  expect(quality.level).toBe('light');
  feed(660,16.7);
  expect(quality.level).toBe('full');
  quality.resetWindow();
  quality.sample(time+=300_000);
  expect(quality.level).toBe('full');
});

it('T-027/16 reduces after three consecutive one-second windows with scattered missed frames', () => {
  const quality = new FrameQuality();
  let time = 0;
  quality.sample(time);
  function windowWithMiss(miss: boolean) {
    const end = time + 1000;
    if (miss) quality.sample(time += 40);
    while (time < end) quality.sample(time += 16);
  }
  windowWithMiss(true);
  windowWithMiss(true);
  windowWithMiss(false);
  windowWithMiss(true);
  windowWithMiss(true);
  expect(quality.level).toBe('full');
  windowWithMiss(true);
  expect(quality.level).toBe('light');
});
