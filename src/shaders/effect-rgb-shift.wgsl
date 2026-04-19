@group(0) @binding(0) var frameTex : texture_2d<f32>;
@group(0) @binding(1) var<uniform> uniforms : vec4f;
@group(0) @binding(2) var<uniform> frameInfo : vec4f;

fn orientedUv(uv: vec2f) -> vec2f {
  return vec2f(
    select(uv.x, 1.0 - uv.x, uniforms.y > 0.5),
    select(uv.y, 1.0 - uv.y, uniforms.z > 0.5)
  );
}

fn sampleAt(uv: vec2f) -> vec4f {
  let clamped = vec2f(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0));
  let o = orientedUv(clamped);
  let dims = vec2f(textureDimensions(frameTex));
  let pixelCoord = vec2i(o * (dims - vec2f(1.0, 1.0)));
  return textureLoad(frameTex, pixelCoord, 0);
}

@fragment
fn main(@location(0) uv : vec2f) -> @location(0) vec4f {
  let clampedUv = vec2f(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0));
  let base = sampleAt(clampedUv);

  if (clampedUv.x >= uniforms.x) {
    return base;
  }

  let px = max(1.0, frameInfo.z) / max(1.0, frameInfo.x);
  let py = max(1.0, frameInfo.z) / max(1.0, frameInfo.y);
  let drift = vec2f(cos(uniforms.w * 2.1) * px, sin(uniforms.w * 1.7) * py);

  let r = sampleAt(clampedUv + drift).r;
  let g = sampleAt(clampedUv).g;
  let b = sampleAt(clampedUv - drift).b;

  return vec4f(r, g, b, base.a);
}
