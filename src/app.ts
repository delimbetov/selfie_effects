import { CameraFrameSource, ImageFrameSource, PatternFrameSource } from './processing/frame-sources';
import { clampSplit } from './processing/effect-uniforms';
import { EFFECT_OPTIONS, type EffectId, GpuEffectsProcessor } from './processing/gpu-effects-processor';
import type { FrameSource } from './processing/types';

type SelfieDiagnostics = {
  captureFrameImageData: (size?: number) => Promise<{ width: number; height: number; pixels: number[] }>;
  setInvertSplit: (split: number) => void;
  setEffect: (effect: EffectId) => void;
};

declare global {
  interface Window {
    __selfieDiagnostics?: SelfieDiagnostics;
  }
}

function createProceduralSource(width: number, height: number): { canvas: HTMLCanvasElement; bitmap: Promise<ImageBitmap> } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('2D canvas is unavailable for image test source.');
  }

  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#f4684c');
  gradient.addColorStop(0.5, '#f4f4f4');
  gradient.addColorStop(1, '#2d6bcb');

  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.fillStyle = 'rgba(18, 22, 38, 0.65)';
  context.fillRect(width * 0.12, height * 0.18, width * 0.34, height * 0.52);

  context.fillStyle = '#f0d879';
  context.beginPath();
  context.arc(width * 0.72, height * 0.5, height * 0.23, 0, Math.PI * 2);
  context.fill();

  return {
    canvas,
    bitmap: createImageBitmap(canvas)
  };
}

function createAppShell(container: HTMLElement): {
  canvas: HTMLCanvasElement;
  fpsReadout: HTMLSpanElement;
  statusCopy: HTMLParagraphElement;
  debugToggle: HTMLButtonElement;
  effectSelect: HTMLSelectElement;
} {
  container.innerHTML = `
    <main class="app-shell">
      <section class="surface">
        <header class="hud" data-testid="hud">
          <h1>Selfie Effects</h1>
          <p class="meta">WebGPU live filter demo</p>
          <p class="status" data-testid="status">Initializing…</p>
          <label class="effect-picker-label" for="effect-picker">Effect</label>
          <select class="effect-picker" id="effect-picker" data-testid="effect-picker"></select>
          <button class="debug-toggle" data-testid="debug-toggle" type="button">Debug Gradient: Off</button>
          <p class="fps">FPS <span data-testid="fps-value">0.0</span></p>
        </header>
        <canvas class="output" data-testid="output-canvas"></canvas>
      </section>
    </main>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('canvas');
  const fpsReadout = container.querySelector<HTMLSpanElement>('[data-testid="fps-value"]');
  const statusCopy = container.querySelector<HTMLParagraphElement>('[data-testid="status"]');
  const debugToggle = container.querySelector<HTMLButtonElement>('[data-testid="debug-toggle"]');
  const effectSelect = container.querySelector<HTMLSelectElement>('[data-testid="effect-picker"]');

  if (!canvas || !fpsReadout || !statusCopy || !debugToggle || !effectSelect) {
    throw new Error('App shell failed to mount expected nodes.');
  }

  return {
    canvas,
    fpsReadout,
    statusCopy,
    debugToggle,
    effectSelect
  };
}

function setErrorState(container: HTMLElement, message: string): void {
  container.innerHTML = `
    <main class="app-shell">
      <section class="error-panel" data-testid="error-panel">
        <p class="eyebrow">Unavailable</p>
        <h1>Cannot run the selfie effects demo.</h1>
        <p class="error-copy">${message}</p>
      </section>
    </main>
  `;
}

function resolveSourceMode(): 'camera' | 'image' | 'pattern' {
  const searchParams = new URLSearchParams(window.location.search);
  const source = searchParams.get('source');
  if (source === 'image') {
    return 'image';
  }
  if (source === 'pattern') {
    return 'pattern';
  }
  return 'camera';
}

function resizeCanvas(canvas: HTMLCanvasElement): void {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.floor(canvas.clientWidth * pixelRatio));
  const height = Math.max(1, Math.floor(canvas.clientHeight * pixelRatio));

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

export async function initializeSelfieEffectsApp(container: HTMLElement): Promise<void> {
  if (!('gpu' in navigator)) {
    setErrorState(container, 'WebGPU is not available in this browser.');
    return;
  }

  const { canvas, fpsReadout, statusCopy, debugToggle, effectSelect } = createAppShell(container);

  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    setErrorState(container, 'Unable to acquire a WebGPU adapter.');
    return;
  }

  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (event) => {
    const message = event.error?.message ?? 'Unknown WebGPU validation error';
    console.error('Uncaptured WebGPU error:', event.error);
    const current = statusCopy.textContent ?? '';
    if (!current.startsWith('Render error:')) {
      statusCopy.textContent = `GPU error: ${message}`;
    }
  });

  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) {
    setErrorState(container, 'Unable to create a WebGPU canvas context.');
    return;
  }

  const format: GPUTextureFormat = navigator.gpu.getPreferredCanvasFormat();
  let configuredWidth = 0;
  let configuredHeight = 0;

  const configureCanvasIfNeeded = (): void => {
    resizeCanvas(canvas);
    if (canvas.width === configuredWidth && canvas.height === configuredHeight) {
      return;
    }

    configuredWidth = canvas.width;
    configuredHeight = canvas.height;

    context.configure({
      device,
      format,
      alphaMode: 'opaque'
    });
  };

  configureCanvasIfNeeded();

  const sourceMode = resolveSourceMode();
  const hiddenVideo = document.createElement('video');
  const defaultEffect: EffectId = 'split-invert';
  const effectLabelById = new Map(EFFECT_OPTIONS.map((effect) => [effect.id, effect.label]));

  let frameSource: FrameSource;

  if (sourceMode === 'image') {
    const source = createProceduralSource(640, 480);
    const bitmap = await source.bitmap;
    frameSource = new ImageFrameSource(bitmap);
    statusCopy.textContent = 'Image source mode';
  } else if (sourceMode === 'pattern') {
    frameSource = new PatternFrameSource(640, 480);
    statusCopy.textContent = 'Pattern source mode';
  } else {
    frameSource = new CameraFrameSource(hiddenVideo);
    statusCopy.textContent = 'Requesting camera access…';
  }

  try {
    await frameSource.init(device);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : 'Unknown frame source initialization error.';
    setErrorState(container, `Frame source initialization failed: ${reason}`);
    return;
  }

  const processor = new GpuEffectsProcessor(device, context, format, frameSource, {
    invertSplit: 0.5,
    sourceFlipX: sourceMode === 'camera',
    sourceFlipY: sourceMode === 'camera',
    effect: defaultEffect
  });
  let currentEffect: EffectId = defaultEffect;
  const sourceStatusLabel = sourceMode === 'camera' ? 'Camera source active' : sourceMode === 'image' ? 'Image source mode' : 'Pattern source mode';
  const updateStatusWithEffect = (): void => {
    const label = effectLabelById.get(currentEffect) ?? currentEffect;
    statusCopy.textContent = `${sourceStatusLabel} · Effect: ${label}`;
  };

  effectSelect.innerHTML = EFFECT_OPTIONS.map((option) => `<option value=\"${option.id}\">${option.label}</option>`).join('');
  effectSelect.value = defaultEffect;
  effectSelect.addEventListener('change', () => {
    currentEffect = effectSelect.value as EffectId;
    processor.setEffect(currentEffect);
    renderFailed = false;
    updateStatusWithEffect();
  });
  let debugGradientEnabled = false;
  const syncDebugUi = (): void => {
    debugToggle.textContent = `Debug Gradient: ${debugGradientEnabled ? 'On' : 'Off'}`;
  };
  syncDebugUi();
  debugToggle.addEventListener('click', () => {
    debugGradientEnabled = !debugGradientEnabled;
    processor.setDebugGradientEnabled(debugGradientEnabled);
    renderFailed = false;
    updateStatusWithEffect();
    syncDebugUi();
  });

  let currentSplit = 0.5;
  window.__selfieDiagnostics = {
    captureFrameImageData: async (size?: number) => {
      const captureSize = Math.max(1, Math.floor(size ?? 256));
      return processor.captureFrameImageData(captureSize);
    },
    setInvertSplit: (split: number) => {
      currentSplit = clampSplit(split);
      processor.setInvertSplit(currentSplit);
    },
    setEffect: (effect: EffectId) => {
      processor.setEffect(effect);
      effectSelect.value = effect;
    }
  };

  updateStatusWithEffect();

  let animationFrame = 0;
  let lastTime = performance.now();
  let smoothedFps = 0;
  let renderFailed = false;

  const loop = (now: number): void => {
    const deltaMs = Math.max(0.0001, now - lastTime);
    lastTime = now;

    if (!renderFailed) {
      try {
        // Reconfigure only when canvas size changes.
        configureCanvasIfNeeded();
        processor.render();
      } catch (error: unknown) {
        renderFailed = true;
        const message = error instanceof Error ? error.message : String(error);
        statusCopy.textContent = `Render error: ${message}`;
        console.error('Render loop failed:', error);
      }
    }

    const currentFps = 1000 / deltaMs;
    smoothedFps = smoothedFps === 0 ? currentFps : smoothedFps * 0.88 + currentFps * 0.12;
    fpsReadout.textContent = smoothedFps.toFixed(1);

    animationFrame = window.requestAnimationFrame(loop);
  };

  const onResize = (): void => {
    configureCanvasIfNeeded();
  };

  window.addEventListener('resize', onResize);
  animationFrame = window.requestAnimationFrame(loop);

  window.addEventListener('beforeunload', () => {
    window.cancelAnimationFrame(animationFrame);
    window.removeEventListener('resize', onResize);
    void frameSource.dispose();
    processor.dispose();
    delete window.__selfieDiagnostics;
  });
}
