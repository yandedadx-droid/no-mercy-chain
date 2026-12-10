import { expect, openDetails, openMenu, test } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type:'json'};

interface VoiceSample {key:string; voice:string; frame:number; accentAt:number; delay:number}
interface ImpactSample {key:string; onset:number; hitMs:number; frame:number; delta:number}
interface SourcePeak {key:string; peak:number}

declare global { interface Window { tableAudioTest: {sources:SourcePeak[]; voices:VoiceSample[]; hits:ImpactSample[]} } }

for (const simulated of [false,true]) {
  test('T-024 三层声画时序与真实声源起点 '+(simulated ? '（模拟 150 ms）' : '（默认输出）'), async ({page},info) => {
    test.setTimeout(180_000);
    const clips = Object.entries({...manifest.sfx.alloy,...manifest.voice.alloy})
      .map(([key,clip]) => [clip.file,{key,hitMs:clip.hitMs}] as const);
    await page.addInitScript(({simulated,clips}) => {
      if (simulated) {
        Object.defineProperty(AudioContext.prototype,'outputLatency',{get:() => .15});
        Object.defineProperty(AudioContext.prototype,'baseLatency',{get:() => 0});
        AudioContext.prototype.getOutputTimestamp = () => ({contextTime:0,performanceTime:0});
      }

      const files = new Map(clips);
      const bytes = new WeakMap<ArrayBuffer,string>();
      const buffers = new WeakMap<AudioBuffer,string>();
      const sources: SourcePeak[] = [], voices: VoiceSample[] = [], hits: ImpactSample[] = [];
      Object.assign(window,{tableAudioTest:{sources,voices,hits}});
      const read = Response.prototype.arrayBuffer;
      Response.prototype.arrayBuffer = async function() {
        const data = await read.call(this);
        bytes.set(data,new URL(this.url).pathname.slice(1));
        return data;
      };
      const decode = BaseAudioContext.prototype.decodeAudioData;
      BaseAudioContext.prototype.decodeAudioData = async function(data,ok,fail) {
        const result = await decode.call(this,data,ok,fail);
        const file = bytes.get(data);
        if (file) buffers.set(result,file);
        return result;
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        start.apply(this,args);
        const clip = files.get(this.buffer && buffers.get(this.buffer) || '');
        if (!clip) return;
        const ctx = this.context as AudioContext;
        const now = ctx.currentTime;
        const onset = Math.max(now,args[0] ?? now);
        const stamp = ctx.getOutputTimestamp();
        const peak = !simulated && stamp.contextTime && stamp.performanceTime !== undefined
          ? stamp.performanceTime + (onset-stamp.contextTime)*1000 + clip.hitMs
          : performance.now() + (onset-now)*1000 + (simulated ? 150 : (ctx.baseLatency+ctx.outputLatency)*1000) + clip.hitMs;
        sources.push({key:clip.key,peak});
      };
      window.addEventListener('table-impact',event => hits.push((event as CustomEvent<ImpactSample>).detail));
      window.addEventListener('table-voice-impact',event => voices.push((event as CustomEvent<VoiceSample>).detail));
    }, {simulated,clips});
    await openMenu(page,'/?debug=1&autoplay=1&seed=110&speed=medium');
    await page.getByRole('button',{name:'开始对局'}).click();
    await expect(page.getByTestId('result-seed')).toHaveText('110',{timeout:160_000});
    const {voices,hits,sources} = await page.evaluate(() => window.tableAudioTest);
    const delays = voices.map(row => row.delay);
    const fraction = delays.filter(ms => ms >= 90 && ms <= 140).length/delays.length;
    const errors = hits.map(s => Math.abs(s.delta)).sort((a,b) => a-b);
    const nearest = (key:string,at:number) => sources.filter(s => s.key === key).sort((a,b) => Math.abs(a.peak-at)-Math.abs(b.peak-at))[0];
    const independent = hits.filter(s => ['card.play','card.play.alt','chain.start','kill.moment'].includes(s.key))
      .map(s => ({key:s.key,delta:nearest(s.key,s.frame)!.peak-s.frame}));
    const report = {simulated,voices,hits,sources,fraction,median:errors[Math.floor(errors.length/2)],independent};
    await info.attach('audio-sync.json',{body:JSON.stringify(report),contentType:'application/json'});
    console.log('T-024 audio',JSON.stringify({simulated,count:voices.length,fraction,median:report.median,
      maxOutputError:Math.max(...independent.map(s => Math.abs(s.delta))),delays}));
    expect(delays.length).toBeGreaterThanOrEqual(6);
    expect(fraction).toBeGreaterThanOrEqual(.90);
    expect(report.median).toBeLessThanOrEqual(10);
    for (const key of ['card.play','chain.start','kill.moment']) expect(independent.some(s => s.key === key)).toBe(true);
    for (const s of voices) expect(Math.abs(nearest(s.voice,s.accentAt)!.peak-s.accentAt)).toBeLessThanOrEqual(10);
    if (simulated) for (const s of independent) expect(Math.abs(s.delta),s.key).toBeLessThanOrEqual(20);
  });
}

test('T-024 设置检测蓝牙延迟并持久化校准，八次跟拍完成', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype,'outputLatency',{get:() => .15});
    Object.defineProperty(AudioContext.prototype,'baseLatency',{get:() => 0});
    AudioContext.prototype.getOutputTimestamp = () => ({contextTime:0,performanceTime:0});
  });
  await openMenu(page,'/?seed=100&speed=instant');
  await page.getByRole('button',{name:'开始对局'}).click();
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await openDetails(page.locator('.audio-panel'), '声画同步');
  const field = page.getByRole('group',{name:'声画同步'});
  await expect(field).toContainText('检测到较高音频延迟，可校准');
  const adjust = field.getByRole('slider');
  await adjust.fill('25');
  await field.getByRole('button',{name:'开始节拍器'}).click();
  await expect.poll(() => page.locator('.calibration-light').evaluate(el => el.getAnimations().length)).toBeGreaterThan(0);
  await field.getByRole('button',{name:'停止测试'}).click();
  await field.getByRole('button',{name:'开始跟拍测试'}).click();
  const tap = field.getByRole('button',{name:/跟着声音点击/});

  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(i === 0 ? 380 : 640);
    await tap.press('Enter');
  }
  await expect(field.getByRole('status').filter({hasText:'已保存校准'})).toBeVisible();
  const saved = Number(await adjust.inputValue());
  expect(Number.isFinite(saved)).toBe(true);
  await page.reload();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nomercy.audio.settings')!).calibrationMs)).toBe(saved);
});
