import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, openMenu, test } from './fixtures';

for (const finished of [true, false]) {
  const button = finished ? '导出对局日志' : '导出当前日志';
  test('G-17 ' + button + '下载的 JSON 可由 CLI 回放', async ({page}, testInfo) => {
    await openMenu(page, '/?seed=7&speed=instant' + (finished ? '&autoplay=1' : ''));
    await page.getByRole('button', {name: '开始对局'}).click();
    if (!finished) await page.getByRole('button', {name: '暂停', exact: true}).click();
    const trigger = page.getByRole('button', {name: button});
    await expect(trigger).toBeVisible({timeout: 30_000});
    const downloading = page.waitForEvent('download');
    await trigger.click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^nomercy-7-\d{4}-.*\.json$/);
    const path = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(path);
    const log = JSON.parse(await readFile(path, 'utf8'));
    expect(log.status).toBe(finished ? 'finished' : 'unfinished');
    expect(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/replay.ts', path], {encoding: 'utf8'}).trim())
      .toBe(finished ? '一致' : '一致（未结束）');
  });
}
