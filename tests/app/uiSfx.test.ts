import { expect, it } from 'vitest';
import { uiSoundFor } from '../../src/ui/audio/uiSfx';

function el(opts: {matches?: string[]; pressed?: 'true' | 'false'; siblings?: number; index?: number}) {
  const self: Record<string, unknown> = {};
  const siblings = Array.from({length: opts.siblings ?? 1}, (_, i) => i === (opts.index ?? 0) ? self : {});
  Object.assign(self, {
    matches: (selector: string) => (opts.matches ?? []).some(m => selector.split(',').map(s => s.trim()).includes(m)),
    hasAttribute: (name: string) => name === 'aria-pressed' && opts.pressed !== undefined,
    getAttribute: (name: string) => name === 'aria-pressed' ? opts.pressed ?? null : null,
    parentElement: {children: siblings, querySelectorAll: () => ({length: opts.pressed ? siblings.length : 0})},
  });
  return self as unknown as Element;
}

it('T-033a picks a sound by the control role', () => {
  expect(uiSoundFor(el({matches: ['.start-menu__launch']})).kind).toBe('start');
  expect(uiSoundFor(el({matches: ['[data-cancel]']})).kind).toBe('back');
  expect(uiSoundFor(el({matches: ['.primary']})).kind).toBe('primary');
  expect(uiSoundFor(el({})).kind).toBe('tap');
  expect(uiSoundFor(el({pressed: 'false', siblings: 2})).kind).toBe('toggleOn');
  expect(uiSoundFor(el({pressed: 'true', siblings: 2})).kind).toBe('toggleOff');
  expect(uiSoundFor(el({pressed: 'false', siblings: 4, index: 2}))).toEqual({kind: 'segment', step: 2});
});
