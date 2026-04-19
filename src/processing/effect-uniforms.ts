export const INVERT_SPLIT_DEFAULT = 0.5;

export function clampSplit(value: number): number {
  if (!Number.isFinite(value)) {
    return INVERT_SPLIT_DEFAULT;
  }

  return Math.min(1, Math.max(0, value));
}

export function shouldInvertAtUv(uvX: number, split = INVERT_SPLIT_DEFAULT): boolean {
  return uvX < clampSplit(split);
}
