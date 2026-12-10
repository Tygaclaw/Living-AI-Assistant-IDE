#version 300 es
// Stages 2b, 3 and 4: cell-scale sharpen, extra eye/lip detail, tone curve,
// fade-in brightness, light sweep, then low-pass over time so changes ripple.
precision highp float;

uniform sampler2D u_raw;       // averaged cells from reduce pass
uniform sampler2D u_prev;      // last frame's smoothed cells
uniform vec2 u_grid;           // columns, rows
uniform vec4 u_tone;           // black point, white point, gamma, contrast
uniform vec3 u_detail;         // local sharpen, eye detail boost, region softness
uniform vec4 u_boxes[4];       // detail boxes in normalised crop coords (x, y, w, h)
uniform int u_boxCount;
uniform float u_brightness;    // fade-in level 0..1
uniform vec3 u_scan;           // band position, band width, strength (0 = no sweep)
uniform float u_alpha;         // share of the change taken this frame (1 = no smoothing)

out vec4 outColor;

float cellAt(ivec2 p) {
  ivec2 limit = ivec2(u_grid) - 1;
  return texelFetch(u_raw, clamp(p, ivec2(0), limit), 0).r;
}

float detailWeight(vec2 uv) {
  float weight = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= u_boxCount) break;
    vec4 box = u_boxes[i];
    vec2 halfSize = max(box.zw * 0.5, vec2(1e-4));
    vec2 d2 = abs(uv - (box.xy + box.zw * 0.5)) / halfSize;
    float d = max(d2.x, d2.y);
    weight = max(weight, 1.0 - smoothstep(1.0, 1.0 + max(u_detail.z, 0.0), d));
  }
  return weight;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float blur = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      blur += cellAt(p + ivec2(dx, dy));
    }
  }
  blur /= 9.0;
  float centre = cellAt(p);
  vec2 uv = (vec2(p) + 0.5) / u_grid;
  float amount = u_detail.x + u_detail.y * detailWeight(uv);
  float v = centre + (centre - blur) * amount;

  float span = max(1e-4, u_tone.y - u_tone.x);
  v = clamp((v - u_tone.x) / span, 0.0, 1.0);
  v = clamp((v - 0.5) * u_tone.w + 0.5, 0.0, 1.0);
  v = pow(v, u_tone.z) * u_brightness;

  if (u_scan.z > 0.0) {
    float along = (uv.x + uv.y) * 0.5;
    float dist = (along - u_scan.x) / max(1e-3, u_scan.y);
    // The sweep lifts what is already lit, so empty black stays empty.
    v += u_scan.z * exp(-dist * dist) * smoothstep(0.02, 0.25, v);
  }

  float previous = texelFetch(u_prev, p, 0).r;
  outColor = vec4(mix(previous, v, u_alpha), 0.0, 0.0, 1.0);
}
