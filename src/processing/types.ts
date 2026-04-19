export type FrameSourceMode = 'external' | 'texture';

export type FrameResolution = {
  width: number;
  height: number;
};

export type FrameSourceBinding = {
  mode: FrameSourceMode;
  resolution: FrameResolution;
  externalTexture?: GPUExternalTexture;
  textureView?: GPUTextureView;
};

export interface FrameSource {
  readonly mode: FrameSourceMode;
  init(device: GPUDevice): Promise<void>;
  update(): void;
  getBinding(device: GPUDevice): FrameSourceBinding;
  getResolution(): FrameResolution;
  dispose(): Promise<void>;
}
