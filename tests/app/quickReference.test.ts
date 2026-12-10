import { existsSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ReferencePage } from '../../src/ui/QuickReference';
import source from '../../docs/rules/QUICKREF.md?raw';

it('G-13 renders the nine QUICKREF pages verbatim, dropping only review lines and Markdown syntax', () => {
  const sections = source.split(/^## /m).slice(1);
  expect(sections).toHaveLength(9);
  sections.forEach((section,index) => {
    const html = renderToStaticMarkup(createElement(ReferencePage, {index}));
    const text = html.replace(/<[^>]+>/g,'').replaceAll('&quot;','"');
    const expected = section.replace(/^> 依据：.*$|^\|[-|]+$|^\d+\. |^- /gm,'').replace(/\*\*|\|/g,'');
    expect(text.replace(/\s/g,'')).toBe(expected.replace(/\s/g,''));
    if (index === 6) {
      const rows = html.split('<tbody>')[1].split('</tbody>')[0].match(/<tr>.*?<\/tr>/g)!;
      expect(rows).toHaveLength(12);
      for (const row of rows) {
        const sources = Array.from(row.matchAll(/<img src="([^"]+)"/g), m => m[1]);
        expect(sources.length).toBeGreaterThan(0);
        for (const path of sources) expect(existsSync('public'+path)).toBe(true);
      }
    }
  });
});

it('G-13 renders all nine English pages verbatim, with card faces and active rules', async () => {
  const {default: english} = await import('../../docs/rules/QUICKREF.en.md?raw');
  const sections = english.split(/^## /m).slice(1);
  expect(sections).toHaveLength(9);
  sections.forEach((section, index) => {
    const html = renderToStaticMarkup(createElement(ReferencePage, {index, locale:'en'}));
    const text = html.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'").replaceAll('&amp;', '&').replaceAll('&quot;', '"');
    const expected = section.replace(/^> Basis:.*$|^\|[-|]+$|^\d+\. |^- /gm, '').replace(/\*\*|\|/g, '');
    expect(text.replace(/\s/g, '')).toBe(expected.replace(/\s/g, ''));
    if (index === 6) expect(html.match(/<span class="ref-faces"><img/g)).toHaveLength(12);
    if (index === 8) expect(html).toMatch(/<tr data-enabled="true"><th scope="row">First-Round Protection/);
  });
});
