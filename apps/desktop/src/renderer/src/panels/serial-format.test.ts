import { describe, expect, it } from 'vitest';
import { garbleText, stampLines } from './serial-format';

describe('serial-format', () => {
  it('garbles deterministically and keeps newlines', () => {
    const a = garbleText('hello\nworld', 1);
    expect(a).toBe(garbleText('hello\nworld', 1));
    expect(a).not.toContain('hello');
    expect(a.split('\n')).toHaveLength(2);
  });

  it('stamps each new line once, across chunks', () => {
    const state = { atLineStart: true };
    expect(stampLines('ab', 1.5e9, state)).toBe('[1.500] ab');
    expect(stampLines('c\nd', 2e9, state)).toBe('c\n[2.000] d');
  });
});
