import type { Page } from './fixtures';

declare global {
  interface Window {
    presentedLogForTest?: string[];
  }
}

export async function observeLog(page:Page) {
  await page.addInitScript(() => {
    if (window.presentedLogForTest) return;
    const entries:string[] = [];
    window.presentedLogForTest = entries;
    const observed = new WeakSet<Element>();
    const observer = new MutationObserver(() => {
      const fresh = [...document.querySelectorAll('.log-toasts:not([hidden]) li:not([hidden])')].filter(el=>!observed.has(el)).reverse();
      for (const row of fresh) {
        observed.add(row);
        entries.push(row.textContent ?? '');
      }
    });
    observer.observe(document,{subtree:true,childList:true});
  });
}

export async function logCount(page:Page, match:string|RegExp, exact=true) {
  const entries = await page.evaluate(() => window.presentedLogForTest ?? []);
  return entries.filter(text => typeof match === 'string'
    ? (exact ? text === match : text.includes(match)) : match.test(text)).length;
}
