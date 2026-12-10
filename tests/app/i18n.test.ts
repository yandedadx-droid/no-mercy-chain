import { describe, expect, it } from 'vitest';
import engineKeys from '../../docs/i18n/ENGINE-KEYS.md?raw';
import { detectLocale, translate, dictionaries } from '../../src/i18n';
import { translateTableShellText } from '../../src/i18n/TableShellLanguage';

describe('G-13 start-screen languages', () => {
  it('prefers a saved choice, then the browser language including zh regional variants', () => {
    expect(detectLocale('en', 'zh-CN')).toBe('en');
    expect(detectLocale(null, 'zh-Hant-TW')).toBe('zh');
    expect(detectLocale('broken', 'de-DE')).toBe('en');
  });

  it('interpolates names and result positions', () => {
    expect(translate('en', 'shell.cpu', {number:3})).toBe('Robot 3');
    expect(translate('zh', 'shell.place', {place:2})).toBe('第 2 位出局');
    expect(translateTableShellText('胜者 · 电脑 1、你')).toBe('Winner · Robot 1, You');
    expect(translateTableShellText('胜者 · ')).toBe('Winner · ');
    expect(translateTableShellText('电脑 2、电脑 3')).toBe('Robot 2, Robot 3');
    expect(translateTableShellText('第 1 位出局')).toBe('Elimination order: 1');
    expect(translateTableShellText('已复制')).toBe('Copied');
    expect(translateTableShellText('当前颜色')).toBe('当前颜色');
  });

  it('has matching keys and named placeholders in both languages', () => {
    const zh = dictionaries.zh;
    const en = dictionaries.en;
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    const fields = (template: string) => Array.from(template.matchAll(/\{(\w+)\}/g), match => match[1]).sort();
    for (const key of Object.keys(zh) as (keyof typeof zh)[]) {
      expect(zh[key].trim(), key).not.toBe('');
      expect(en[key].trim(), key).not.toBe('');
      expect(fields(en[key]), key).toEqual(fields(zh[key]));
    }
  });
});

it('T-028 supplies translations for every message key listed in ENGINE-KEYS', () => {
  const keys = engineKeys.split('\n').filter(row => row.startsWith('| `'))
    .flatMap(row => Array.from(row.split('|')[1].matchAll(/`([\w.]+)`/g), match => match[1]));
  expect(keys).toContain('event.betVoided');
  expect(keys).toContain('preview.respond.lastStand');
  for (const locale of ['zh', 'en'] as const) {
    expect(keys.filter(key => !Object.hasOwn(dictionaries[locale], key)), locale).toEqual([]);
  }
});
