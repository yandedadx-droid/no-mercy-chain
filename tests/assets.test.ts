import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardKeys } from '../src/ui/cardAssets';

describe('card assets', () => {
  it('contains exactly one file for each documented card key', () => {
    const cardDirectory = resolve(process.cwd(), 'public/cards');
    const entries = readdirSync(cardDirectory, { withFileTypes: true });
    const expectedFiles = cardKeys.map((key) => `${key}.jpg`).sort();

    expect(cardKeys.length).toBe(79);
    expect(new Set(cardKeys).size).toBe(cardKeys.length);
    expect(entries.every((entry) => entry.isFile())).toBe(true);
    expect(entries.map((entry) => entry.name).sort()).toEqual(expectedFiles);
  });
});
