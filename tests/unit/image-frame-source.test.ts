import { describe, expect, it, vi } from 'vitest';

import { ImageFrameSource } from '../../src/processing/frame-sources';

describe('ImageFrameSource', () => {
  it('uploads bitmap to GPU texture and binds texture view', async () => {
    Object.assign(globalThis, {
      GPUTextureUsage: {
        TEXTURE_BINDING: 0x04,
        COPY_DST: 0x08,
        RENDER_ATTACHMENT: 0x10
      }
    });

    const textureCreateView = vi.fn(() => ({ label: 'view' }));
    const textureDestroy = vi.fn();
    const createTexture = vi.fn(() => ({
      createView: textureCreateView,
      destroy: textureDestroy
    }));
    const copyExternalImageToTexture = vi.fn();

    const fakeDevice = {
      createTexture,
      queue: {
        copyExternalImageToTexture
      }
    } as unknown as GPUDevice;

    const fakeBitmap = {
      width: 320,
      height: 240,
      close: vi.fn()
    } as unknown as ImageBitmap;

    const source = new ImageFrameSource(fakeBitmap);

    await source.init(fakeDevice);
    const binding = source.getBinding(fakeDevice);

    expect(createTexture).toHaveBeenCalledTimes(1);
    expect(copyExternalImageToTexture).toHaveBeenCalledTimes(1);
    expect(binding.mode).toBe('texture');
    expect(binding.textureView).toEqual({ label: 'view' });

    await source.dispose();

    expect(textureDestroy).toHaveBeenCalledTimes(1);
    expect(fakeBitmap.close).toHaveBeenCalledTimes(1);
  });
});
