import { expect, openMenu, test } from './fixtures';
import manifest from '../public/audio/manifest.json' with {type:'json'};

test('G-11/G-15 切台请求首曲，对局实际播放已解码的出牌音效', async ({page}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', error => errors.push(error.message));

  await page.addInitScript(() => {
    const bytes = new WeakSet<ArrayBuffer>();
    const clips = new WeakSet<AudioBuffer>();
    const read = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function() {
      const data = await read.call(this);
      if (this.url.endsWith('/sfx/alloy/card.play.m4a')) bytes.add(data);
      return data;
    };
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = async function(data, success, failure) {
      const buffer = await decode.call(this, data, success, failure);
      if (bytes.has(data)) clips.add(buffer);
      return buffer;
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      start.apply(this, args);
      if (this.buffer && clips.has(this.buffer)) document.body.dataset.cardSoundStarted = 'yes';
    };
  });
  const cardRequest = page.waitForRequest(req => req.url().endsWith('/' + manifest.sfx.alloy['card.play'].file));
  await openMenu(page, '/?seed=3&autoplay=1&speed=medium');
  await page.getByRole('button', {name:'音频', exact:true}).click();
  const stations = page.getByRole('combobox', {name:'电台', exact:true});
  await expect(stations.locator('option')).toHaveCount(manifest.stations.length);
  const initial = await stations.inputValue();
  const other = manifest.stations.find(s => s.id !== initial)!;
  const track = other.tracks[0];
  const musicRequest = page.waitForRequest(req => req.url().endsWith('/' + track.file));
  await stations.selectOption(other.id);
  await musicRequest;
  await expect(page.getByTestId('radio-track')).toHaveText(track.title);
  await page.getByRole('button', {name:'音频',exact:true}).click();
  await page.getByRole('button', {name:'开始对局'}).click();

  await cardRequest;
  await expect(page.locator('body')).toHaveAttribute('data-card-sound-started','yes', {timeout:30_000});
  expect(errors).toEqual([]);
});
