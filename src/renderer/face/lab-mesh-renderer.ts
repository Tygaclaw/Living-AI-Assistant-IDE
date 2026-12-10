import { PORTRAIT } from '../../shared/face-halftone';
import type { MeshAsset } from '../../shared/face-mesh';
import { PHOTO_BOXES, type IrisMotion, type PhotoPatch } from '../../shared/face-photo-state';

export type PhotoAtlas = { image: HTMLImageElement; eyePlate: HTMLImageElement; columns: number };
const PATCH_LIMIT = 10;

const MESH_VERTEX = `#version 300 es
layout(location=0) in vec2 destination;
layout(location=1) in vec2 source;
uniform vec4 bounds;
out vec2 photoUv;
void main() {
  photoUv = (source - bounds.xy) / bounds.zw;
  gl_Position = vec4((destination - bounds.xy) / bounds.zw * 2.0 - 1.0, 0, 1);
}`;
const MESH_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D photo;
uniform sampler2D photoAtlas;
uniform sampler2D eyePlate;
uniform vec3 irisShift[2]; // image UV offset and amount before lids cover it
uniform vec2 atlasGrid;
uniform vec2 sourceGrid;
uniform int patchCount;
uniform vec4 patches[${PATCH_LIMIT}]; // layer A, layer B, texture mix, amount
uniform vec4 boxes[${PATCH_LIMIT}]; // center and radii, in neutral image UV
in vec2 photoUv;
out vec4 fragColor;
float textureDelta(float layer) {
  if (layer == 0.0) return 0.0;
  vec2 tile = vec2(mod(layer - 1.0, atlasGrid.x), floor((layer - 1.0) / atlasGrid.x));
  vec2 inset = 0.5 / sourceGrid;
  vec2 uv = (tile + clamp(photoUv, inset, 1.0 - inset)) / atlasGrid;
  return (texture(photoAtlas, uv).r * 255.0 - 128.0) / (0.49 * 255.0);
}
void main() {
  // A photo patch is sampled only after its landmarks have been moved to the
  // same intermediate mesh. Feather before the fixed-dot pass, not over dots.
  vec2 raw = texture(photo, photoUv).rg;
  float tone = dot(raw, vec2(65280.0, 255.0)) / 65535.0;
  const float eyeDivision = 0.51;
  vec3 iris = photoUv.x < eyeDivision ? irisShift[0] : irisShift[1];
  if (bool(iris.z)) {
    vec2 here = texture(eyePlate, photoUv).rg;
    float moved = texture(eyePlate, photoUv - iris.xy).r;
    // Remove the original iris and place exactly one copy back into the same
    // photographed eye opening. Lashes and skin are outside the aperture.
    tone += iris.z * here.g * (here.r - moved) / 0.58;
  }
  for (int i = 0; i < ${PATCH_LIMIT}; ++i) {
    if (i >= patchCount) break;
    vec4 box = boxes[i];
    float mask = 1.0 - smoothstep(0.52, 1.0, length((photoUv - box.xy) / box.zw));
    vec4 pose = patches[i];
    tone += mask * pose.w * mix(textureDelta(pose.x), textureDelta(pose.y), pose.z);
  }
  float value = round(clamp(tone, 0.0, 1.0) * 65535.0);
  vec2 encoded = vec2(floor(value / 256.0), mod(value, 256.0)) / 255.0;
  fragColor = vec4(encoded, 0, 1);
}`;
const DOT_VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0, 1);
}`;
const DOT_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D cells;
uniform float pitch;
uniform float spriteHeight;
out vec4 fragColor;
void main() {
  // The mesh pass stores the image's first row in the framebuffer's first row.
  vec2 position = vec2(gl_FragCoord.x, spriteHeight - gl_FragCoord.y);
  vec2 cell = floor(position / pitch);
  vec2 raw = texelFetch(cells, ivec2(cell), 0).rg;
  float tone = dot(raw, vec2(65280.0, 255.0)) / 65535.0;
  vec2 offset = position - (cell + 0.5) * pitch;
  float radius = pitch * 0.50 * pow(tone, 0.28);
  float alpha = pow(tone, 0.57) * clamp(radius + 0.5 - length(offset), 0.0, 1.0);
  fragColor = vec4(vec3(238, 242, 240) / 255.0 * alpha, alpha);
}`;

const { columns, rows, pitch } = PORTRAIT;
const ONE_TONE_LEVEL = 256;

/** Image warp first; the second pass re-samples that image at unmoving dot centers. */
export class LabMeshRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly warp: WebGLProgram;
  private readonly dots: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly position: WebGLBuffer;
  private readonly photo: WebGLTexture;
  private readonly cells: WebGLTexture;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly count: number;
  private readonly canvas: HTMLCanvasElement;
  private readonly bounds: MeshAsset['bounds'];
  private readonly atlas: WebGLTexture;
  private readonly patchLocations: { count: WebGLUniformLocation | null; patches: WebGLUniformLocation | null; boxes: WebGLUniformLocation | null; iris: WebGLUniformLocation | null };
  private readonly irisValues = new Float32Array(6);
  private readonly patchValues = new Float32Array(PATCH_LIMIT * 4);
  private readonly patchBoxes = new Float32Array(PATCH_LIMIT * 4);
  private pixelPitch: number = pitch;
  private neutral: Uint8Array | null = null;

  constructor(canvas: HTMLCanvasElement, field: Float32Array, mesh: MeshAsset, atlas?: PhotoAtlas) {
    this.canvas = canvas;
    this.bounds = mesh.bounds;
    canvas.width = columns * pitch;
    canvas.height = rows * pitch;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true, depth: false, stencil: false });
    if (!gl) throw new Error('This display does not have WebGL 2 available. The still portrait is still available.');
    this.gl = gl;
    gl.disable(gl.DITHER);
    this.warp = this.program(MESH_VERTEX, MESH_FRAGMENT);
    this.dots = this.program(DOT_VERTEX, DOT_FRAGMENT);
    const vao = gl.createVertexArray(), src = gl.createBuffer(), dst = gl.createBuffer(), indices = gl.createBuffer();
    const photo = gl.createTexture(), cells = gl.createTexture(), framebuffer = gl.createFramebuffer(), atlasTexture = gl.createTexture(), eyePlate = gl.createTexture();
    if (!vao || !src || !dst || !indices || !photo || !cells || !framebuffer || !atlasTexture || !eyePlate) throw new Error('Could not allocate rig geometry.');
    this.atlas = atlasTexture;
    this.vao = vao;
    this.position = dst;
    this.photo = photo;
    this.cells = cells;
    this.framebuffer = framebuffer;
    const elements = Uint16Array.from(mesh.triangles.flat());
    this.count = elements.length;
    const initial = Float32Array.from(mesh.vertices.flat());
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, dst);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bufferData(gl.ARRAY_BUFFER, initial.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, src);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.bufferData(gl.ARRAY_BUFFER, initial, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, elements, gl.STATIC_DRAW);

    const bytes = new Uint8Array(field.length * 2);
    for (let i = 0; i < field.length; i++) {
      const value = Math.round(field[i] * 65535);
      bytes[i * 2] = Math.floor(value / ONE_TONE_LEVEL);
      bytes[i * 2 + 1] = value % ONE_TONE_LEVEL;
    }
    gl.bindTexture(gl.TEXTURE_2D, photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, columns, rows, 0, gl.RG, gl.UNSIGNED_BYTE, bytes);
    this.setTextureFilters(gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, cells);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, columns, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.setTextureFilters(gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cells, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('The graphics device could not create the portrait surface.');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (atlas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.image);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
    this.setTextureFilters(gl.LINEAR);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, eyePlate);
    if (atlas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.eyePlate);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 0, 0, 255]));
    this.setTextureFilters(gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);

    const [left, top, right, bottom] = mesh.bounds;
    gl.useProgram(this.warp);
    gl.uniform4f(gl.getUniformLocation(this.warp, 'bounds'), left, top, right - left, bottom - top);
    gl.uniform1i(gl.getUniformLocation(this.warp, 'photo'), 0);
    gl.uniform1i(gl.getUniformLocation(this.warp, 'photoAtlas'), 1);
    gl.uniform2f(gl.getUniformLocation(this.warp, 'atlasGrid'), atlas?.columns ?? 1, atlas ? atlas.image.naturalHeight / rows : 1);
    gl.uniform2f(gl.getUniformLocation(this.warp, 'sourceGrid'), columns, rows);
    gl.uniform1i(gl.getUniformLocation(this.warp, 'eyePlate'), 2);
    this.patchLocations = { count: gl.getUniformLocation(this.warp, 'patchCount'), patches: gl.getUniformLocation(this.warp, 'patches[0]'),
      boxes: gl.getUniformLocation(this.warp, 'boxes[0]'), iris: gl.getUniformLocation(this.warp, 'irisShift[0]') };
    gl.useProgram(this.dots);
    gl.uniform1i(gl.getUniformLocation(this.dots, 'cells'), 0);
    gl.uniform1f(gl.getUniformLocation(this.dots, 'pitch'), pitch);
    gl.uniform1f(gl.getUniformLocation(this.dots, 'spriteHeight'), canvas.height);
    this.render(initial);
    this.neutral = this.readCells();
  }

  private setTextureFilters(filter: number) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private program(vertex: string, fragment: string) {
    const gl = this.gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Could not allocate a rig shader.');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Could not compile a rig shader.');
      return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, vertex), fs = compile(gl.FRAGMENT_SHADER, fragment);
    const program = gl.createProgram();
    if (!program) throw new Error('Could not allocate the rig render program.');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Could not link the rig program.');
    return program;
  }

  quality(detail: 'native' | 'light') {
    const next = detail === 'light' ? pitch / 2 : pitch;
    if (next === this.pixelPitch) return;
    this.pixelPitch = next;
    this.canvas.width = columns * next;
    this.canvas.height = rows * next;
    const gl = this.gl;
    gl.useProgram(this.dots);
    gl.uniform1f(gl.getUniformLocation(this.dots, 'pitch'), next);
    gl.uniform1f(gl.getUniformLocation(this.dots, 'spriteHeight'), this.canvas.height);
  }

  render(positions: Float32Array, patches: readonly PhotoPatch[] = [], eyes: readonly IrisMotion[] = []) {
    const gl = this.gl;
    const [left, top, right, bottom] = this.bounds;
    this.irisValues.fill(0);
    for (const [i, motion] of [eyes[0], eyes[1]].entries()) {
      if (!motion) continue;
      const [dx, dy, amount] = motion;
      this.irisValues.set([dx / (right - left), dy / (bottom - top), amount], i * 3);
    }
    const patchCount = Math.min(PATCH_LIMIT, patches.length);
    for (let i = 0; i < patchCount; i++) {
      const { region, a, b, t, strength } = patches[i];
      const [x, y, rx, ry] = PHOTO_BOXES[region];
      this.patchValues.set([a?.layer ?? 0, b?.layer ?? 0, t, strength], i * 4);
      this.patchBoxes.set([(x - left) / (right - left), (y - top) / (bottom - top), rx / (right - left), ry / (bottom - top)], i * 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, columns, rows);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.warp);
    gl.uniform1i(this.patchLocations.count, patchCount);
    gl.uniform4fv(this.patchLocations.patches, this.patchValues);
    gl.uniform4fv(this.patchLocations.boxes, this.patchBoxes);
    gl.uniform3fv(this.patchLocations.iris, this.irisValues);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.position);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, columns * this.pixelPitch, rows * this.pixelPitch);
    gl.useProgram(this.dots);
    gl.bindTexture(gl.TEXTURE_2D, this.cells);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private readCells() {
    const gl = this.gl;
    const data = new Uint8Array(columns * rows * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.readPixels(0, 0, columns, rows, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return data;
  }

  diagnostics() {
    const data = this.readCells();
    let uncoveredCells = 0, changedCells = 0;
    const baseline = this.neutral ?? data;
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) uncoveredCells++;
      const now = data[i] * 256 + data[i + 1];
      const then = baseline[i] * 256 + baseline[i + 1];
      if (Math.abs(now - then) >= ONE_TONE_LEVEL) changedCells++;
    }
    return { uncoveredCells, changedCells };
  }
}
