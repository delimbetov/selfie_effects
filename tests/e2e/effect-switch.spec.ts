import { expect, test } from '@playwright/test';

type FrameCapture = {
  width: number;
  height: number;
  pixels: number[];
};

type EffectId = 'split-invert' | 'rgb-shift' | 'pixelate' | 'posterize' | 'vignette' | 'cinematic-stack' | 'glitch-stack';

const EFFECTS: EffectId[] = [
  'split-invert',
  'rgb-shift',
  'pixelate',
  'posterize',
  'vignette',
  'cinematic-stack',
  'glitch-stack'
];

test('switching effects changes rendered output', async ({ page }) => {
  await page.goto('/?source=pattern');
  await page.waitForTimeout(800);

  const captures = await page.evaluate(async (effects) => {
    const host = (window as Window & {
      __selfieDiagnostics?: {
        setEffect?: (effect: EffectId) => void;
        captureFrameImageData?: (size?: number) => Promise<FrameCapture>;
      };
    }).__selfieDiagnostics;

    if (!host?.setEffect || !host.captureFrameImageData) {
      throw new Error('Diagnostics hook unavailable.');
    }

    const out: Record<string, FrameCapture> = {};

    for (const effect of effects) {
      host.setEffect(effect as EffectId);
      await new Promise((resolve) => window.setTimeout(resolve, 60));
      out[effect] = await host.captureFrameImageData(224);
    }

    return out;
  }, EFFECTS);

  const baseline = captures['split-invert'];

  for (const effect of EFFECTS.slice(1)) {
    const current = captures[effect];
    expect(current.width).toBe(baseline.width);
    expect(current.height).toBe(baseline.height);

    let differenceTotal = 0;
    const step = 16;

    for (let i = 0; i < baseline.pixels.length; i += step) {
      differenceTotal += Math.abs(baseline.pixels[i] - current.pixels[i]);
      differenceTotal += Math.abs(baseline.pixels[i + 1] - current.pixels[i + 1]);
      differenceTotal += Math.abs(baseline.pixels[i + 2] - current.pixels[i + 2]);
    }

    expect(differenceTotal, `Expected ${effect} output to differ from split-invert`).toBeGreaterThan(12000);
  }
});
