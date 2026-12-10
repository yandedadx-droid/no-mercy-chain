import { describe, expect, it } from 'vitest';
import { describeTake, tableCopy, copyForLocale } from '../../src/ui/tableCopy';

describe('T-024 bilingual table copy', () => {
  it('keeps the existing Chinese take interval and receipt API', () => {
    expect(describeTake({min:4, max:22, verdict:'possible'})).toBe('4–22，可能进入斩杀判定');
    expect(tableCopy.receipt(22,2,20)).toBe('实收 22 = 翻 2 + 摸 20');
  });
  it('renders the same amounts, optional lock and calibration in English', () => {
    const {tableCopy: table, decisionCopy, audioCopy} = copyForLocale('en');
    expect(table.protection(6,true)).toContain('first 6 normal turns');
    expect(table.receipt(22,2,20)).toBe('Received 22 = 2 flipped + 20 drawn');
    expect(decisionCopy.transfer('CPU 2',2,6,true)).toBe('→ CPU 2 · New total 2–6 · Locked');
    expect(audioCopy.detected(21.8)).toContain('22 ms');
  });
});
