import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('G-12 loads the bundled fonts before the first screen and shares them between skins', () => {
  const head = readFileSync('index.html', 'utf8').split('</head>')[0];
  expect(head).toContain('fonts/fonts.css');
  const fontSheet = readFileSync('public/fonts/fonts.css', 'utf8');
  for (const [, relative] of fontSheet.matchAll(/url\('\.\/(.+?\.woff2)'\)/g)) {
    expect(readFileSync(`public/fonts/${relative}`).subarray(0, 4).toString()).toBe('wOF2');
  }
  const styles = readFileSync('src/ui/App.css', 'utf8');
  for (const role of ['title', 'subtitle', 'body', 'number']) expect(styles).toContain(`var(--font-${role})`);
});
