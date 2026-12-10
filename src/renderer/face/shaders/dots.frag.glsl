#version 300 es
// Stage 7: draw each cell as a small rounded square of off-white on a
// transparent background. This is the only place dots are drawn.
precision highp float;

uniform sampler2D u_dots;      // dot brightness per cell
uniform float u_pitch;         // device pixels per cell
uniform float u_canvasHeight;
uniform float u_fill;          // share of the cell the dot covers
uniform float u_roundness;     // 0 square .. 1 round
uniform vec3 u_color;          // off-white

out vec4 outColor;

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, u_canvasHeight - gl_FragCoord.y);
  vec2 cellPos = pixel / u_pitch;
  ivec2 cell = ivec2(floor(cellPos));
  float b = texelFetch(u_dots, cell, 0).r;
  vec2 local = fract(cellPos) - 0.5;
  float halfSize = u_fill * 0.5;
  float radius = u_roundness * halfSize;
  vec2 q = abs(local) - vec2(halfSize - radius);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  float cover = clamp(0.5 - d * u_pitch, 0.0, 1.0);
  float a = cover * b;
  outColor = vec4(u_color * a, a);
}
