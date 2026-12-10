#version 300 es
// Stage 1 + 2a: build the picture (move the character's own pixels with the
// rig pose) and average it down to one value per dot cell.
// Grid row 0 is the top of the face and is stored at framebuffer row 0.
// The warp mirrors src/shared/face-warp.ts exactly.
precision highp float;

uniform sampler2D u_picture;   // picture, uv (0,0) = top-left pixel
uniform vec2 u_pictureSize;    // pixels
uniform vec4 u_crop;           // crop in picture pixels: x, y, width, height
uniform vec2 u_grid;           // columns, rows
uniform int u_taps;            // samples per cell along each side (max 8)

uniform vec4 u_eyeL;           // cx, cy, hw, hh (pixels)
uniform vec4 u_eyeR;
uniform vec4 u_brows;
uniform vec4 u_mouth;
uniform float u_chinY;
uniform vec4 u_shape;          // lidSkin, gazeShiftX, gazeShiftY, mouthDrop
uniform vec2 u_shape2;         // smileLift, browLift
uniform vec2 u_shape3;         // lashBand, mouthShade
uniform vec4 u_pose1;          // lidL, lidR, gazeX, gazeY
uniform vec4 u_pose2;          // browL, browR, browInner, mouthOpen
uniform float u_smile;
uniform vec4 u_head;           // pivot x, pivot y, roll (radians), scale
uniform vec2 u_headShift;      // dx, dy (picture pixels)

out vec4 outColor;

const int MAX_TAPS = 8;

vec2 warpBrows(vec2 p) {
  vec4 b = u_brows;
  float dx = (p.x - b.x) / b.z;
  float dy = (p.y - b.y) / (b.w * 1.6);
  if (abs(dx) >= 1.1 || abs(dy) >= 1.0) return p;
  float vertical = 1.0 - smoothstep(0.35, 1.0, abs(dy));
  float side = dx < 0.0 ? u_pose2.x : u_pose2.y;
  float ax = abs(dx);
  float sideWeight = smoothstep(0.1, 0.3, ax) * (1.0 - smoothstep(0.95, 1.1, ax));
  float t = (ax - 0.25) / 0.15;
  float innerWeight = exp(-t * t);
  float lift = (side * sideWeight + u_pose2.z * innerWeight) * u_shape2.y * b.w * vertical;
  return vec2(p.x, p.y + lift);
}

vec2 warpEye(vec2 p, vec4 e, float closure) {
  float dx = (p.x - e.x) / e.z;
  if (abs(dx) >= 1.0) return p;
  float profile = sqrt(1.0 - dx * dx);
  float yT = e.y - e.w;
  float yB = e.y + e.w;
  float top0 = yT - e.w * u_shape.x;
  float travel = closure >= 0.0 ? closure * (yB - yT) : closure * e.w * 0.6;
  float pos = yT + travel * profile;
  float sy = p.y;
  float lashBand = e.w * u_shape3.x;
  if (closure > 0.0) {
    float shift = pos - yT;
    float lidTop = yT - lashBand;
    if (p.y >= lidTop && p.y < lidTop + shift) sy = yB + e.w * 0.6 + (p.y - lidTop) * 0.5;
    else if (p.y >= lidTop + shift && p.y <= pos) sy = p.y - shift;
    else if (p.y > pos && p.y <= yB) sy = yT + (p.y - pos) * (yB - yT) / max(0.5, yB - pos);
  } else if (p.y >= top0 && p.y <= yB) {
    if (p.y <= pos) sy = top0 + (p.y - top0) * (yT - top0) / max(0.5, pos - top0);
    else sy = yT + (p.y - pos) * (yB - yT) / max(0.5, yB - pos);
  }  float sx = p.x;
  float dy = (sy - e.y) / e.w;
  float w = (1.0 - smoothstep(0.55, 0.95, abs(dx))) * (1.0 - smoothstep(0.6, 1.0, abs(dy)));
  if (sy > yT && w > 0.0) {
    sx -= u_pose1.z * u_shape.y * e.z * w;
    sy -= u_pose1.w * u_shape.z * e.w * w;
  }
  return vec2(sx, sy);
}

vec2 warpMouth(vec2 p) {
  vec4 m = u_mouth;
  float open = u_pose2.w;
  vec2 s = p;
  float dx = (p.x - m.x) / (m.z * 1.15);
  if (abs(dx) < 1.0 && open > 0.0) {
    float profile = 1.0 - dx * dx;
    float gap = open * u_shape.w * m.w * profile;
    if (p.y >= m.y && p.y <= m.y + gap) {
      s.y = m.y + (p.y - m.y) * 0.12;
    } else if (p.y > m.y + gap && p.y < u_chinY + m.w) {
      float fall = 1.0 - smoothstep(m.y + gap, u_chinY + m.w, p.y);
      s.y = p.y - gap * fall;
    } else if (p.y < m.y && p.y > m.y - m.w * 1.2) {
      s.y = p.y + gap * 0.18 * smoothstep(m.y - m.w * 1.2, m.y, p.y);
    }
  }
  if (u_smile != 0.0) {
    for (int i = 0; i < 2; i++) {
      float side = i == 0 ? -1.0 : 1.0;
      float cornerX = m.x + side * m.z * 0.9;
      float r = m.z * 0.45;
      vec2 d = vec2(p.x - cornerX, p.y - m.y);
      float weight = exp(-dot(d, d) / (r * r) * 1.5);
      s.y += u_smile * u_shape2.x * m.w * weight;
      s.x -= side * u_smile * u_shape2.x * m.w * 0.6 * weight;
    }
  }
  return s;
}

float mouthShade(vec2 p) {
  vec4 m = u_mouth;
  float dx = (p.x - m.x) / (m.z * 1.15);
  float open = u_pose2.w;
  if (abs(dx) >= 1.0 || open <= 0.0) return 0.0;
  float gap = open * u_shape.w * m.w * (1.0 - dx * dx);
  if (p.y < m.y || p.y > m.y + gap) return 0.0;
  float depth = min(1.0, min(p.y - m.y, m.y + gap - p.y) / max(1.0, gap * 0.25));
  return u_shape3.y * depth * smoothstep(0.75, 0.3, abs(dx));
}

vec2 headSource(vec2 p) {
  float a = -u_head.z;
  vec2 u = (p - u_head.xy - u_headShift) / u_head.w;
  return u_head.xy + vec2(u.x * cos(a) - u.y * sin(a), u.x * sin(a) + u.y * cos(a));
}

vec2 warpSource(vec2 p) {
  p = headSource(p);
  p = warpBrows(p);
  p = warpEye(p, u_eyeL, u_pose1.x);
  p = warpEye(p, u_eyeR, u_pose1.y);
  return warpMouth(p);
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  float total = 0.0;
  float taps = float(u_taps);
  for (int ty = 0; ty < MAX_TAPS; ty++) {
    if (ty >= u_taps) break;
    for (int tx = 0; tx < MAX_TAPS; tx++) {
      if (tx >= u_taps) break;
      vec2 inCell = (vec2(float(tx), float(ty)) + 0.5) / taps;
      vec2 pixel = u_crop.xy + (cell + inCell) / u_grid * u_crop.zw;
      vec2 source = warpSource(pixel);
      vec4 c = texture(u_picture, source / u_pictureSize);
      total += dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) * c.a * (1.0 - mouthShade(pixel));
    }
  }
  outColor = vec4(total / (taps * taps), 0.0, 0.0, 1.0);
}
