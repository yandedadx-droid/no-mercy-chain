import { expect, it } from 'vitest';
import source from '../../docs/tutorial/TUTORIAL.md?raw';
import { tutorialEn, tutorialZh, tutorialCardLabels } from '../../src/i18n/tutorial';
import { tutorialChapters } from '../../src/ui/tutorial/chapters';

function rows() {
  return source.split('\n').filter(line => /^\| \d+ \|/.test(line)).map(line => {
    const [, number, label, titleZh, titleEn, bodyZh, bodyEn] = line.split('|').map(cell => cell.trim());
    return {number, label, titleZh, titleEn, bodyZh: bodyZh.split('<br>'), bodyEn: bodyEn.split('<br>')};
  });
}

it('T-034 gives every chapter, card tile and label a zh and en string', () => {
  expect(rows()).toHaveLength(15);
  expect(tutorialChapters).toHaveLength(15);
  for (const row of rows()) {
    const n = Number(row.number);
    expect(tutorialZh[`tutorial.chapter.${n}.label` as keyof typeof tutorialZh]).toBe(row.label);
    expect(tutorialEn[`tutorial.chapter.${n}.label` as keyof typeof tutorialEn]).toBe(row.label);
    expect(tutorialZh[`tutorial.chapter.${n}.title` as keyof typeof tutorialZh]).toBe(row.titleZh);
    expect(tutorialEn[`tutorial.chapter.${n}.title` as keyof typeof tutorialEn]).toBe(row.titleEn);
    expect(row.bodyZh.map((_, index) => tutorialZh[`tutorial.chapter.${n}.line.${index + 1}` as keyof typeof tutorialZh])).toEqual(row.bodyZh);
    expect(row.bodyEn.map((_, index) => tutorialEn[`tutorial.chapter.${n}.line.${index + 1}` as keyof typeof tutorialEn])).toEqual(row.bodyEn);
  }
  for (const chapter of tutorialChapters) {
    expect(chapter.lines.length, `chapter ${chapter.id} body`).toBeGreaterThanOrEqual(2);
    expect(chapter.lines.length, `chapter ${chapter.id} body`).toBeLessThanOrEqual(4);
    expect(chapter.cards.length, `chapter ${chapter.id} cards`).toBeGreaterThan(0);
    expect(chapter.cards.every(card => card.lines.length >= 2 && card.lines.length <= 4), `chapter ${chapter.id} card rules`).toBe(true);
    const keys = [chapter.labelKey, chapter.titleKey, ...chapter.lines.map(line => line.key),
      ...chapter.cards.flatMap(card => card.lines.map(line => line.textKey)),
      ...(chapter.stampKey ? [chapter.stampKey] : [])];
    for (const key of keys) {
      expect(tutorialZh[key].trim(), key).not.toBe('');
      expect(tutorialEn[key].trim(), key).not.toBe('');
    }
  }
  expect(tutorialChapters.filter(chapter => chapter.practice).map(chapter => chapter.id)).toEqual([3, 4, 6, 15]);
  for (const label of Object.values(tutorialCardLabels)) {
    expect(label.zh.trim()).not.toBe('');
    expect(label.en.trim()).not.toBe('');
  }
});

it('T-034 chapters 03, 04, 11 and 12 state R-31 and R-32 in both languages', () => {
  expect(tutorialZh['tutorial.chapter.3.line.2']).toMatch(/任意颜色.*叠.*R-31/);
  expect(tutorialEn['tutorial.chapter.3.line.2']).toMatch(/any colour.*stack.*R-31/i);

  expect(tutorialZh['tutorial.chapter.4.line.3']).toContain('红反');
  expect(tutorialZh['tutorial.chapter.4.line.3']).toContain('绿 +2');
  expect(tutorialZh['tutorial.chapter.4.line.3']).toContain('R-31');
  expect(tutorialEn['tutorial.chapter.4.line.3']).toMatch(/red Counter/i);
  expect(tutorialEn['tutorial.chapter.4.line.3']).toMatch(/green \+2/);
  expect(tutorialEn['tutorial.chapter.4.line.3']).toContain('R-31');

  for (const n of [11, 12] as const) {
    expect(tutorialZh[`tutorial.chapter.${n}.line.2`]).toContain('不能带牌');
    expect(tutorialZh[`tutorial.chapter.${n}.line.2`]).toContain('单独打出');
    expect(tutorialZh[`tutorial.chapter.${n}.line.2`]).toContain('R-32');
    expect(tutorialEn[`tutorial.chapter.${n}.line.2`]).toMatch(/never carry a card/i);
    expect(tutorialEn[`tutorial.chapter.${n}.line.2`]).toMatch(/play it alone/i);
    expect(tutorialEn[`tutorial.chapter.${n}.line.2`]).toContain('R-32');
  }
});

it('T-034 does not teach the retired 天眼定罪 tactic and keeps 天眼定罪 out of the tutorial copy', () => {
  expect(source).not.toContain('天眼定罪');
  for (const dictionary of [tutorialZh, tutorialEn]) {
    expect(Object.values(dictionary).join('\n')).not.toContain('天眼定罪');
  }
});
