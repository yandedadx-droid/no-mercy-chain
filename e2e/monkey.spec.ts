import { expect, test } from './fixtures';
import { runMonkeyGame } from './monkey-runner';

const count = Number(process.env.E2E_MONKEY_GAMES ?? 3);
if (!Number.isSafeInteger(count) || count < 1) throw Error('E2E_MONKEY_GAMES 必须为正整数');
test.describe.configure({mode:'parallel'});
for (let index = 0; index < count; index++) {
  test('T-021 随机点击完整对局 #' + index, async ({page}, info) => {
    test.setTimeout(180_000);
    await page.setViewportSize({width:1280,height:800});
    await page.addInitScript(() => localStorage.setItem('nomercy.audio.settings', JSON.stringify({muted:true,playing:false})));
    await page.emulateMedia({reducedMotion:'reduce'});
    const result = await runMonkeyGame(page,index);
    expect(result.checks).toBeGreaterThan(0);
    await info.attach('monkey-result', {body:JSON.stringify(result),contentType:'application/json'});
    if (process.env.E2E_MONKEY_GAMES) console.log('MONKEY_RESULT ' + JSON.stringify(result));
  });
}
