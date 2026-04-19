import type { FrameResolution, FrameSource, FrameSourceBinding } from './types';

function resolveVideoResolution(video: HTMLVideoElement): FrameResolution {
  const width = Math.max(1, Math.floor(video.videoWidth || 1));
  const height = Math.max(1, Math.floor(video.videoHeight || 1));
  return { width, height };
}

async function waitForVideoFrame(video: HTMLVideoElement, timeoutMs = 4000): Promise<void> {
  const startedAt = performance.now();

  while (performance.now() - startedAt < timeoutMs) {
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) {
      return;
    }

    await new Promise((resolve) => window.setTimeout(resolve, 16));
  }

  throw new Error('Video stream did not produce frames in time.');
}

function attachHiddenVideo(video: HTMLVideoElement): void {
  if (video.isConnected) {
    return;
  }

  video.setAttribute('aria-hidden', 'true');
  video.style.position = 'fixed';
  video.style.left = '-10000px';
  video.style.top = '-10000px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  document.body.append(video);
}

export class CameraFrameSource implements FrameSource {
  public readonly mode = 'texture' as const;

  private readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private resolution: FrameResolution = { width: 1, height: 1 };
  private texture: GPUTexture | null = null;
  private device: GPUDevice | null = null;

  public constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  public async init(device: GPUDevice): Promise<void> {
    this.device = device;
    this.video.autoplay = true;
    this.video.muted = true;
    this.video.playsInline = true;
    attachHiddenVideo(this.video);

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user'
      },
      audio: false
    });

    this.video.srcObject = this.stream;
    await this.video.play();
    await waitForVideoFrame(this.video);
    this.resolution = resolveVideoResolution(this.video);
    this.ensureTexture();
    this.uploadCurrentVideoFrame();
  }

  public update(): void {
    if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      const next = resolveVideoResolution(this.video);
      if (next.width !== this.resolution.width || next.height !== this.resolution.height) {
        this.resolution = next;
        this.ensureTexture();
      }
      this.uploadCurrentVideoFrame();
    }
  }

  public getBinding(device: GPUDevice): FrameSourceBinding {
    if (!this.texture) {
      this.device = device;
      this.ensureTexture();
      this.uploadCurrentVideoFrame();
    }
    if (!this.texture) {
      throw new Error('Camera texture is unavailable.');
    }

    return {
      mode: 'texture',
      resolution: this.getResolution(),
      textureView: this.texture.createView()
    };
  }

  public getResolution(): FrameResolution {
    return this.resolution;
  }

  public async dispose(): Promise<void> {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    this.video.pause();
    this.video.srcObject = null;
    this.video.remove();
    if (this.texture) {
      this.texture.destroy();
      this.texture = null;
    }
    this.device = null;
  }

  private ensureTexture(): void {
    if (!this.device) {
      return;
    }

    if (this.texture) {
      this.texture.destroy();
      this.texture = null;
    }

    this.texture = this.device.createTexture({
      label: 'camera-frame-source-texture',
      size: {
        width: this.resolution.width,
        height: this.resolution.height,
        depthOrArrayLayers: 1
      },
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
  }

  private uploadCurrentVideoFrame(): void {
    if (!this.device || !this.texture) {
      return;
    }

    this.device.queue.copyExternalImageToTexture(
      { source: this.video },
      { texture: this.texture },
      {
        width: this.resolution.width,
        height: this.resolution.height
      }
    );
  }
}

export class ImageFrameSource implements FrameSource {
  public readonly mode = 'texture' as const;

  private readonly imageBitmap: ImageBitmap;
  private texture: GPUTexture | null = null;

  public constructor(imageBitmap: ImageBitmap) {
    this.imageBitmap = imageBitmap;
  }

  public async init(device: GPUDevice): Promise<void> {
    this.texture = device.createTexture({
      label: 'image-frame-source-texture',
      size: {
        width: this.imageBitmap.width,
        height: this.imageBitmap.height,
        depthOrArrayLayers: 1
      },
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });

    device.queue.copyExternalImageToTexture(
      { source: this.imageBitmap },
      { texture: this.texture },
      {
        width: this.imageBitmap.width,
        height: this.imageBitmap.height
      }
    );
  }

  public update(): void {
    return;
  }

  public getBinding(device: GPUDevice): FrameSourceBinding {
    if (!this.texture) {
      throw new Error('Image texture is unavailable.');
    }

    return {
      mode: 'texture',
      resolution: this.getResolution(),
      textureView: this.texture.createView()
    };
  }

  public getResolution(): FrameResolution {
    return {
      width: Math.max(1, this.imageBitmap.width),
      height: Math.max(1, this.imageBitmap.height)
    };
  }

  public async dispose(): Promise<void> {
    if (this.texture) {
      this.texture.destroy();
      this.texture = null;
    }
    this.imageBitmap.close();
  }
}

export class PatternFrameSource implements FrameSource {
  public readonly mode = 'texture' as const;
  private texture: GPUTexture | null = null;
  private readonly resolution: FrameResolution;

  public constructor(width = 640, height = 480) {
    this.resolution = {
      width: Math.max(1, Math.floor(width)),
      height: Math.max(1, Math.floor(height))
    };
  }

  public async init(device: GPUDevice): Promise<void> {
    this.texture = device.createTexture({
      label: 'pattern-frame-source-texture',
      size: {
        width: this.resolution.width,
        height: this.resolution.height,
        depthOrArrayLayers: 1
      },
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });

    const pixels = new Uint8Array(this.resolution.width * this.resolution.height * 4);
    for (let y = 0; y < this.resolution.height; y += 1) {
      for (let x = 0; x < this.resolution.width; x += 1) {
        const i = (y * this.resolution.width + x) * 4;
        pixels[i] = Math.floor((x / this.resolution.width) * 255);
        pixels[i + 1] = Math.floor((y / this.resolution.height) * 255);
        pixels[i + 2] = ((x >> 5) ^ (y >> 5)) & 1 ? 255 : 24;
        pixels[i + 3] = 255;
      }
    }

    device.queue.writeTexture(
      { texture: this.texture },
      pixels,
      { bytesPerRow: this.resolution.width * 4 },
      {
        width: this.resolution.width,
        height: this.resolution.height,
        depthOrArrayLayers: 1
      }
    );
  }

  public update(): void {
    return;
  }

  public getBinding(_device: GPUDevice): FrameSourceBinding {
    if (!this.texture) {
      throw new Error('Pattern texture is unavailable.');
    }

    return {
      mode: 'texture',
      resolution: this.getResolution(),
      textureView: this.texture.createView()
    };
  }

  public getResolution(): FrameResolution {
    return this.resolution;
  }

  public async dispose(): Promise<void> {
    if (this.texture) {
      this.texture.destroy();
      this.texture = null;
    }
  }
}
