import { expect, test } from '@playwright/test';

type FrameCapture = {
  width: number;
  height: number;
  pixels: number[];
};

test('image source mode renders and exposes deterministic invert behavior with fps updates', async ({ page }) => {
  await page.goto('/?source=image');

  const canvas = page.getByTestId('output-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('status')).toHaveText('Image source mode');

  await page.waitForTimeout(700);

  const fpsText = await page.getByTestId('fps-value').textContent();
  const fps = Number.parseFloat(fpsText ?? '0');
  expect(Number.isFinite(fps)).toBeTruthy();
  expect(fps).toBeGreaterThan(1);

  const captures = await page.evaluate(async () => {
    const host = (window as Window & {
      __selfieDiagnostics?: {
        captureFrameImageData?: (size?: number) => Promise<FrameCapture>;
        setInvertSplit?: (split: number) => void;
      };
    }).__selfieDiagnostics;

    if (!host?.captureFrameImageData || !host.setInvertSplit) {
      throw new Error('Diagnostics hook unavailable.');
    }

    host.setInvertSplit(0);
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    const noInvert = await host.captureFrameImageData(192);

    host.setInvertSplit(1);
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    const fullInvert = await host.captureFrameImageData(192);

    return { noInvert, fullInvert };
  });

  expect(captures.noInvert.width).toBe(captures.fullInvert.width);
  expect(captures.noInvert.height).toBe(captures.fullInvert.height);

  const sampleCount = 200;
  const totalPixels = captures.noInvert.width * captures.noInvert.height;
  const step = Math.max(1, Math.floor(totalPixels / sampleCount));

  let channelDeviationTotal = 0;
  let sampledChannels = 0;

  for (let pixelIndex = 0; pixelIndex < totalPixels; pixelIndex += step) {
    const base = pixelIndex * 4;

    for (let channel = 0; channel < 3; channel += 1) {
      const a = captures.noInvert.pixels[base + channel];
      const b = captures.fullInvert.pixels[base + channel];
      channelDeviationTotal += Math.abs(255 - (a + b));
      sampledChannels += 1;
    }
  }

  const averageDeviation = sampledChannels > 0 ? channelDeviationTotal / sampledChannels : 255;
  expect(averageDeviation).toBeLessThan(3);
});
