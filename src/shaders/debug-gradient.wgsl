@fragment
fn main(@location(0) uv : vec2f) -> @location(0) vec4f {
  let clampedUv = vec2f(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0));
  let c = vec3f(clampedUv.x, clampedUv.y, 1.0 - clampedUv.x);
  return vec4f(c, 1.0);
}
