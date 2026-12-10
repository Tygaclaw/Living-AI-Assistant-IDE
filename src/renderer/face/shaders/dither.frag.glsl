#version 300 es
// Stages 5 and 6: ordered Bayer dither fixed to the face grid, to a few
// brightness levels, with a very slow smooth shimmer added to the threshold.
precision highp float;

uniform sampler2D u_cells;     // smoothed cell brightness
uniform sampler2D u_bayer;     // Bayer index texture (index / 255 in red)
uniform int u_bayerSize;
uniform float u_levels;        // number of levels including off
uniform float u_midCurve;      // brightness curve for in-between levels
uniform vec3 u_shimmer;        // amount, scale in cells, time phase

out vec4 outColor;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float valueNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float value = clamp(texelFetch(u_cells, p, 0).r, 0.0, 1.0);
  float n = float(u_bayerSize);
  float index = floor(texelFetch(u_bayer, p % u_bayerSize, 0).r * 255.0 + 0.5);
  float threshold = (index + 0.5) / (n * n);
  if (u_shimmer.x > 0.0) {
    threshold += (valueNoise(vec3(vec2(p) / max(u_shimmer.y, 1.0), u_shimmer.z)) - 0.5) * 2.0 * u_shimmer.x;
  }
  threshold = clamp(threshold, 0.001, 0.999);

  float steps = max(1.0, u_levels - 1.0);
  float scaled = value * steps;
  float base = floor(scaled);
  float level = min(steps, base + step(threshold, scaled - base) * step(1e-6, scaled - base)) / steps;
  float brightness = level > 0.0 ? pow(level, u_midCurve) : 0.0;
  outColor = vec4(brightness, 0.0, 0.0, 1.0);
}
