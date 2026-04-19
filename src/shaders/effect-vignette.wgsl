@group(0) @binding(0) var frameTex : texture_2d<f32>;
@group(0) @binding(1) var<uniform> uniforms : vec4f;
@group(0) @binding(2) var<uniform> frameInfo : vec4f;

fn sampleSource(uv: vec2f) -> vec4f {
  let sampleUv = vec2f(
    select(uv.x, 1.0 - uv.x, uniforms.y > 0.5),
    select(uv.y, 1.0 - uv.y, uniforms.z > 0.5)
  );
  let dims = vec2f(textureDimensions(frameTex));
  let pixelCoord = vec2i(sampleUv * (dims - vec2f(1.0, 1.0)));
  return textureLoad(frameTex, pixelCoord, 0);
}

@fragment
fn main(@location(0) uv : vec2f) -> @location(0) vec4f {
  let clampedUv = vec2f(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0));
  let source = sampleSource(clampedUv);

  if (clampedUv.x >= uniforms.x) {
    return source;
  }

  let center = vec2f(0.5, 0.5);
  let dist = distance(clampedUv, center);
  let radius = max(0.2, frameInfo.z);
  let power = max(0.5, frameInfo.w);
  let vignette = pow(clamp(1.0 - dist / radius, 0.0, 1.0), power);

  return vec4f(source.rgb * vignette, source.a);
}
