import { clampSplit, INVERT_SPLIT_DEFAULT } from './effect-uniforms';
import type { FrameSource, FrameSourceBinding } from './types';
import fullscreenVertexShader from '../shaders/fullscreen-vertex.wgsl?raw';
import splitInvertShader from '../shaders/effect-split-invert.wgsl?raw';
import rgbShiftShader from '../shaders/effect-rgb-shift.wgsl?raw';
import pixelateShader from '../shaders/effect-pixelate.wgsl?raw';
import posterizeShader from '../shaders/effect-posterize.wgsl?raw';
import vignetteShader from '../shaders/effect-vignette.wgsl?raw';
import debugGradientShader from '../shaders/debug-gradient.wgsl?raw';

type BaseEffectId = 'split-invert' | 'rgb-shift' | 'pixelate' | 'posterize' | 'vignette';

export type EffectId = BaseEffectId | 'cinematic-stack' | 'glitch-stack';

export const EFFECT_OPTIONS: Array<{ id: EffectId; label: string }> = [
  { id: 'split-invert', label: 'Split Invert' },
  { id: 'rgb-shift', label: 'RGB Shift' },
  { id: 'pixelate', label: 'Pixelate' },
  { id: 'posterize', label: 'Posterize' },
  { id: 'vignette', label: 'Vignette' },
  { id: 'cinematic-stack', label: 'Cinematic Stack' },
  { id: 'glitch-stack', label: 'Glitch Stack' }
];

type ProcessorOptions = {
  invertSplit?: number;
  sourceFlipX?: boolean;
  sourceFlipY?: boolean;
  effect?: EffectId;
};

type DiagnosticsFrame = {
  width: number;
  height: number;
  pixels: number[];
};

export class GpuEffectsProcessor {
  private readonly device: GPUDevice;
  private readonly context: GPUCanvasContext;
  private readonly format: GPUTextureFormat;
  private readonly source: FrameSource;

  private readonly uniformBuffer: GPUBuffer;
  private readonly frameInfoBuffer: GPUBuffer;
  private readonly effectPipelines: Record<BaseEffectId, GPURenderPipeline>;
  private readonly debugPipeline: GPURenderPipeline;

  private invertSplit = INVERT_SPLIT_DEFAULT;
  private sourceFlipX = false;
  private sourceFlipY = false;
  private debugGradientEnabled = false;
  private selectedEffect: EffectId = 'split-invert';
  private effectScratchA: GPUTexture | null = null;
  private effectScratchB: GPUTexture | null = null;
  private effectScratchWidth = 0;
  private effectScratchHeight = 0;

  public constructor(
    device: GPUDevice,
    context: GPUCanvasContext,
    format: GPUTextureFormat,
    source: FrameSource,
    options: ProcessorOptions = {}
  ) {
    this.device = device;
    this.context = context;
    this.format = format;
    this.source = source;

    this.uniformBuffer = device.createBuffer({
      label: 'effect-uniforms',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    this.frameInfoBuffer = device.createBuffer({
      label: 'frame-info',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    const vertexModule = device.createShaderModule({
      label: 'fullscreen-vertex',
      code: fullscreenVertexShader
    });

    const createEffectPipeline = (label: string, shaderCode: string): GPURenderPipeline => {
      const fragmentModule = device.createShaderModule({
        label,
        code: shaderCode
      });

      return device.createRenderPipeline({
        label: `effects-pipeline-${label}`,
        layout: 'auto',
        vertex: {
          module: vertexModule,
          entryPoint: 'main'
        },
        fragment: {
          module: fragmentModule,
          entryPoint: 'main',
          targets: [{ format }]
        },
        primitive: {
          topology: 'triangle-list'
        }
      });
    };

    this.effectPipelines = {
      'split-invert': createEffectPipeline('split-invert', splitInvertShader),
      'rgb-shift': createEffectPipeline('rgb-shift', rgbShiftShader),
      pixelate: createEffectPipeline('pixelate', pixelateShader),
      posterize: createEffectPipeline('posterize', posterizeShader),
      vignette: createEffectPipeline('vignette', vignetteShader)
    };

    const debugFragmentModule = device.createShaderModule({
      label: 'effect-fragment-debug-gradient',
      code: debugGradientShader
    });

    this.debugPipeline = device.createRenderPipeline({
      label: 'effects-pipeline-debug',
      layout: 'auto',
      vertex: {
        module: vertexModule,
        entryPoint: 'main'
      },
      fragment: {
        module: debugFragmentModule,
        entryPoint: 'main',
        targets: [{ format }]
      },
      primitive: {
        topology: 'triangle-list'
      }
    });

    this.setInvertSplit(options.invertSplit ?? INVERT_SPLIT_DEFAULT);
    this.setSourceTransform(options.sourceFlipX ?? false, options.sourceFlipY ?? false);
    this.setEffect(options.effect ?? 'split-invert');
  }

  public setInvertSplit(split: number): void {
    this.invertSplit = clampSplit(split);
  }

  public setSourceTransform(flipX: boolean, flipY: boolean): void {
    this.sourceFlipX = flipX;
    this.sourceFlipY = flipY;
  }

  public setDebugGradientEnabled(enabled: boolean): void {
    this.debugGradientEnabled = enabled;
  }

  public setEffect(effect: EffectId): void {
    this.selectedEffect = effect;
  }

  public render(): void {
    this.source.update();
    const binding = this.source.getBinding(this.device);
    const view = this.context.getCurrentTexture().createView();
    this.renderToView(binding, view, performance.now() / 1000);
  }

  public async captureFrameImageData(size = 512): Promise<DiagnosticsFrame> {
    this.source.update();
    const binding = this.source.getBinding(this.device);

    const width = Math.max(1, Math.floor(size));
    const sourceResolution = binding.resolution;
    const aspect = sourceResolution.width / sourceResolution.height;
    const height = Math.max(1, Math.floor(width / Math.max(0.1, aspect)));

    const targetTexture = this.device.createTexture({
      label: 'capture-target',
      size: { width, height, depthOrArrayLayers: 1 },
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });

    this.renderToView(binding, targetTexture.createView(), performance.now() / 1000);

    const bytesPerPixel = 4;
    const unpaddedBytesPerRow = width * bytesPerPixel;
    const paddedBytesPerRow = Math.ceil(unpaddedBytesPerRow / 256) * 256;
    const outputBuffer = this.device.createBuffer({
      size: paddedBytesPerRow * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const copyEncoder = this.device.createCommandEncoder({ label: 'capture-copy-encoder' });
    copyEncoder.copyTextureToBuffer(
      {
        texture: targetTexture
      },
      {
        buffer: outputBuffer,
        bytesPerRow: paddedBytesPerRow,
        rowsPerImage: height
      },
      {
        width,
        height,
        depthOrArrayLayers: 1
      }
    );
    this.device.queue.submit([copyEncoder.finish()]);

    await outputBuffer.mapAsync(GPUMapMode.READ);
    const mapped = new Uint8Array(outputBuffer.getMappedRange());
    const tight = new Uint8Array(unpaddedBytesPerRow * height);

    for (let row = 0; row < height; row += 1) {
      const sourceStart = row * paddedBytesPerRow;
      const destStart = row * unpaddedBytesPerRow;
      tight.set(mapped.subarray(sourceStart, sourceStart + unpaddedBytesPerRow), destStart);
    }

    const pixels = Array.from(tight);
    outputBuffer.unmap();
    outputBuffer.destroy();
    targetTexture.destroy();

    return { width, height, pixels };
  }

  public dispose(): void {
    if (this.effectScratchA) {
      this.effectScratchA.destroy();
      this.effectScratchA = null;
    }
    if (this.effectScratchB) {
      this.effectScratchB.destroy();
      this.effectScratchB = null;
    }
    this.uniformBuffer.destroy();
    this.frameInfoBuffer.destroy();
  }

  private writeUniforms(timeSeconds: number, flipX: boolean, flipY: boolean): void {
    this.device.queue.writeBuffer(
      this.uniformBuffer,
      0,
      new Float32Array([this.invertSplit, flipX ? 1 : 0, flipY ? 1 : 0, timeSeconds])
    );
  }

  private writeFrameInfo(binding: FrameSourceBinding, effect: BaseEffectId): void {
    const [param1, param2] = this.getEffectParams(effect);
    this.device.queue.writeBuffer(
      this.frameInfoBuffer,
      0,
      new Float32Array([binding.resolution.width, binding.resolution.height, param1, param2])
    );
  }

  private getEffectParams(effect: BaseEffectId): [number, number] {
    switch (effect) {
      case 'rgb-shift':
        return [4.5, 0.0];
      case 'pixelate':
        return [44.0, 0.0];
      case 'posterize':
        return [3.0, 0.0];
      case 'vignette':
        return [0.72, 3.8];
      case 'split-invert':
      default:
        return [0.0, 0.0];
    }
  }

  private getEffectPasses(effect: EffectId): BaseEffectId[] {
    switch (effect) {
      case 'cinematic-stack':
        return ['posterize', 'vignette'];
      case 'glitch-stack':
        return ['rgb-shift', 'pixelate'];
      default:
        return [effect];
    }
  }

  private ensureScratchTextures(width: number, height: number): void {
    if (
      this.effectScratchA &&
      this.effectScratchB &&
      this.effectScratchWidth === width &&
      this.effectScratchHeight === height
    ) {
      return;
    }

    if (this.effectScratchA) {
      this.effectScratchA.destroy();
      this.effectScratchA = null;
    }
    if (this.effectScratchB) {
      this.effectScratchB.destroy();
      this.effectScratchB = null;
    }

    this.effectScratchA = this.device.createTexture({
      label: 'effect-scratch-a',
      size: { width, height, depthOrArrayLayers: 1 },
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
    this.effectScratchB = this.device.createTexture({
      label: 'effect-scratch-b',
      size: { width, height, depthOrArrayLayers: 1 },
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });

    this.effectScratchWidth = width;
    this.effectScratchHeight = height;
  }

  private renderEffectPass(
    encoder: GPUCommandEncoder,
    inputView: GPUTextureView,
    targetView: GPUTextureView,
    effect: BaseEffectId
  ): void {
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: targetView,
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store'
        }
      ]
    });

    const pipeline = this.effectPipelines[effect];
    const bindGroup = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: inputView },
        { binding: 1, resource: { buffer: this.uniformBuffer } },
        { binding: 2, resource: { buffer: this.frameInfoBuffer } }
      ]
    });

    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3, 1, 0, 0);
    pass.end();
  }

  private renderToView(binding: FrameSourceBinding, targetView: GPUTextureView, timeSeconds: number): void {
    const encoder = this.device.createCommandEncoder({ label: 'effects-render-encoder' });

    if (this.debugGradientEnabled) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: targetView,
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store'
          }
        ]
      });
      pass.setPipeline(this.debugPipeline);
      pass.draw(3, 1, 0, 0);
      pass.end();
      this.device.queue.submit([encoder.finish()]);
      return;
    }

    if (!binding.textureView) {
      throw new Error('Missing texture view binding.');
    }

    const passes = this.getEffectPasses(this.selectedEffect);
    this.ensureScratchTextures(binding.resolution.width, binding.resolution.height);

    if (!this.effectScratchA || !this.effectScratchB) {
      throw new Error('Scratch textures are unavailable.');
    }

    let inputView = binding.textureView;

    for (let index = 0; index < passes.length; index += 1) {
      const effect = passes[index];
      const firstPass = index === 0;
      this.writeUniforms(timeSeconds, firstPass ? this.sourceFlipX : false, firstPass ? this.sourceFlipY : false);
      this.writeFrameInfo(binding, effect);
      const isLast = index === passes.length - 1;
      const target =
        isLast
          ? targetView
          : (index % 2 === 0 ? this.effectScratchA.createView() : this.effectScratchB.createView());
      this.renderEffectPass(encoder, inputView, target, effect);
      if (!isLast) {
        inputView = target;
      }
    }

    this.device.queue.submit([encoder.finish()]);
  }
}
