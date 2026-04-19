import { describe, expect, it } from 'vitest';

import { clampSplit, shouldInvertAtUv } from '../../src/processing/effect-uniforms';

describe('effect uniform helpers', () => {
  it('clamps split into [0, 1]', () => {
    expect(clampSplit(-1)).toBe(0);
    expect(clampSplit(0.25)).toBe(0.25);
    expect(clampSplit(3)).toBe(1);
  });

  it('falls back for non-finite split', () => {
    expect(clampSplit(Number.NaN)).toBe(0.5);
    expect(clampSplit(Number.POSITIVE_INFINITY)).toBe(0.5);
  });

  it('inverts only on left side of split', () => {
    expect(shouldInvertAtUv(0.49, 0.5)).toBe(true);
    expect(shouldInvertAtUv(0.5, 0.5)).toBe(false);
    expect(shouldInvertAtUv(0.8, 0.5)).toBe(false);
  });
});
