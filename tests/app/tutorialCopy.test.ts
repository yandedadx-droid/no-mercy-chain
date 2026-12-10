import { expect, it } from 'vitest';
import source from '../../docs/tutorial/TUTORIAL.md?raw';
import { tutorialEn, tutorialZh } from '../../src/i18n/tutorial';

it('G-13 renders each of the ten tutorial titles and instructions verbatim in both languages', () => {
  const rows = source.split('\n').filter(line => /^\| \d+ \|/.test(line));
  expect(rows).toHaveLength(10);
  for (const row of rows) {
    const [, number, titles, zhText, enText] = row.split('|').map(cell => cell.trim());
    const [zhTitle, enTitle] = titles.split(' / ');
    for (const [dictionary, title, body] of [[tutorialZh, zhTitle, zhText], [tutorialEn, enTitle, enText]] as const) {
      expect(Object.entries(dictionary)).toContainEqual([`tutorial.title.${number}`, title]);
      expect(Object.entries(dictionary)).toContainEqual([`tutorial.body.${number}`, body]);
    }
  }
});
