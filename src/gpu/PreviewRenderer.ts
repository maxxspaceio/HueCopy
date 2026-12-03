import { DEFAULT_ADJUSTMENTS } from "../lib/api";
import type { Adjustments } from "../lib/api";
import {
  CLARITY_BLUR_RATIO,
  GRAIN_AMPLITUDE,
  GRAIN_GRID,
} from "./contract";

const VERTEX_SOURCE = `#version 300 es
in vec2 a_position;
out vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
precision highp sampler3D;

const float GRAIN_GRID = ${GRAIN_GRID.toFixed(1)};
const float GRAIN_AMPLITUDE = ${GRAIN_AMPLITUDE.toFixed(3)};

in vec2 v_uv;
uniform sampler2D u_image;
uniform sampler3D u_lut;
uniform float u_strength;
uniform float u_split;
uniform vec4 u_adj0; // exposure, contrast, highlights, shadows
uniform vec4 u_adj1; // temperature, tint, vibrance, saturation
uniform vec3 u_hsl[8];
uniform float u_hsl_on;
uniform float u_clarity;
uniform vec2 u_tap;
uniform vec3 u_wheels[3];
uniform float u_wheels_on;
uniform float u_tone;
uniform vec4 u_curve_master;
uniform float u_curve_master_end;
uniform vec4 u_curve_r;
uniform float u_curve_r_end;
uniform vec4 u_curve_g;
uniform float u_curve_g_end;
uniform vec4 u_curve_b;
uniform float u_curve_b_end;
uniform float u_curves_on;
uniform float u_grain;
uniform float u_skin;

out vec4 out_color;

vec3 srgb_to_linear(vec3 v) {
  v = clamp(v, 0.0, 1.0);
  return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v));
}

vec3 linear_to_srgb(vec3 v) {
  v = clamp(v, 0.0, 1.0);
  return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), v));
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 rgb_to_hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 hsv_to_rgb(vec3 c) {
  vec3 rgb = clamp(abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return c.z * mix(vec3(1.0), rgb, c.y);
}

vec3 apply_hsl(vec3 c) {
  vec3 hsv = rgb_to_hsv(c);
  if (hsv.y <= 1e-6) {
    return c;
  }
  float hue = 0.0;
  float sat = 0.0;
  float lum = 0.0;
  for (int i = 0; i < 8; i++) {
    float center = float(i) / 8.0;
    float distance = abs(hsv.x - center);
    distance = min(distance, 1.0 - distance);
    float weight = max(1.0 - distance * 8.0, 0.0);
    hue += weight * u_hsl[i].x;
    sat += weight * u_hsl[i].y;
    lum += weight * u_hsl[i].z;
  }
  hsv.x += hue * (30.0 / 360.0);
  hsv.y = clamp(hsv.y * (1.0 + sat), 0.0, 1.0);
  hsv.z = clamp(hsv.z * (1.0 + lum * 0.75), 0.0, 1.0);
  return hsv_to_rgb(hsv);
}

vec3 wheel_offset(vec2 position) {
  float radius = min(length(position), 1.0);
  if (radius <= 1e-4) {
    return vec3(0.0);
  }
  float hue = atan(position.y, position.x) / 6.28318530718;
  if (hue < 0.0) {
    hue += 1.0;
  }
  vec3 wheel = hsv_to_rgb(vec3(hue, 1.0, 1.0));
  return (wheel - luma(wheel)) * radius;
}

vec3 apply_wheels(vec3 c) {
  float l = luma(c);
  float shadow = (1.0 - l) * (1.0 - l);
  float mid = 1.0 - (2.0 * l - 1.0) * (2.0 * l - 1.0);
  float highlight = l * l;
  vec3 lift = wheel_offset(u_wheels[0].xy);
  vec3 gamma = wheel_offset(u_wheels[1].xy);
  vec3 gain = wheel_offset(u_wheels[2].xy);
  float luma_shift = u_wheels[0].z * 0.20 * shadow
    + u_wheels[1].z * 0.20 * mid
    + u_wheels[2].z * 0.20 * highlight;
  c += lift * 0.30 * shadow;
  c *= vec3(1.0) + gamma * 0.55 * mid;
  c *= vec3(1.0) + gain * 0.45 * highlight;
  return clamp(c + vec3(luma_shift), 0.0, 1.0);
}

vec3 apply_tone(vec3 c) {
  vec3 x = clamp(c, 0.0, 1.0);
  vec3 soft = x * x * (3.0 - 2.0 * x);
  return clamp(x + (soft - x) * u_tone, 0.0, 1.0);
}

float interp5(vec4 points, float endpoint, float value) {
  float curve[5] = float[5](points.x, points.y, points.z, points.w, endpoint);
  float slopes[4];
  float tangents[5];
  for (int i = 0; i < 4; i++) slopes[i] = curve[i + 1] - curve[i];
  tangents[0] = slopes[0];
  tangents[4] = slopes[3];
  for (int i = 1; i < 4; i++) {
    float before = slopes[i - 1];
    float after = slopes[i];
    if (before * after <= 0.0) {
      tangents[i] = 0.0;
    } else {
      tangents[i] = 2.0 * before * after / (before + after);
    }
  }
  float position = clamp(value, 0.0, 1.0) * 4.0;
  int segment = min(int(floor(position)), 3);
  float t = position - float(segment);
  float t2 = t * t;
  float t3 = t2 * t;
  return (2.0 * t3 - 3.0 * t2 + 1.0) * curve[segment]
    + (t3 - 2.0 * t2 + t) * tangents[segment]
    + (-2.0 * t3 + 3.0 * t2) * curve[segment + 1]
    + (t3 - t2) * tangents[segment + 1];
}

vec3 apply_curves(vec3 c) {
  vec3 master = clamp(vec3(
    interp5(u_curve_master, u_curve_master_end, c.r),
    interp5(u_curve_master, u_curve_master_end, c.g),
    interp5(u_curve_master, u_curve_master_end, c.b)
  ), 0.0, 1.0);
  return clamp(vec3(
    interp5(u_curve_r, u_curve_r_end, master.r),
    interp5(u_curve_g, u_curve_g_end, master.g),
    interp5(u_curve_b, u_curve_b_end, master.b)
  ), 0.0, 1.0);
}

float smoothstep_range(float edge0, float edge1, float value) {
  float t = clamp((value - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

float skin_weight(vec3 c) {
  vec3 hsv = rgb_to_hsv(clamp(c, 0.0, 1.0));
  float distance = abs(hsv.x - 0.07);
  distance = min(distance, 1.0 - distance);
  float hue_weight = max(1.0 - distance / 0.07, 0.0);
  return hue_weight
    * smoothstep_range(0.15, 0.45, hsv.y)
    * smoothstep_range(0.12, 0.35, hsv.z);
}

float grain_cell_noise(vec2 cell) {
  uint hash = uint(cell.x) * 374761393u
    + uint(cell.y) * 668265263u
    + 0x9E3779B9u;
  hash = (hash ^ (hash >> 13u)) * 1274126177u;
  hash ^= hash >> 16u;
  return float(hash & 0xFFFFu) / 65535.0 - 0.5;
}

vec3 apply_grain(vec3 c, vec2 uv) {
  if (u_grain <= 1e-4) {
    return c;
  }
  vec2 cell = floor(uv * GRAIN_GRID);
  float l = luma(c);
  float mask = 1.0 - pow(2.0 * l - 1.0, 2.0);
  float delta = grain_cell_noise(cell) * u_grain * GRAIN_AMPLITUDE * mask;
  return clamp(c + vec3(delta), 0.0, 1.0);
}

// Pipeline order (pipeline-contract.json): clarity exposure temperature tint highlights shadows contrast wheels tone curves hsl vibrance saturation lut grain
vec3 adjust(vec3 source) {
  vec3 c = clamp(source, 0.0, 1.0);

  if (abs(u_adj0.x) > 1e-4) {
    c = linear_to_srgb(srgb_to_linear(c) * pow(2.0, u_adj0.x));
  }
  if (abs(u_adj1.x) > 1e-4) {
    c.r *= 1.0 + 0.15 * u_adj1.x;
    c.b *= 1.0 - 0.15 * u_adj1.x;
  }
  if (abs(u_adj1.y) > 1e-4) {
    c.g *= 1.0 - 0.12 * u_adj1.y;
  }
  if (abs(u_adj0.w) > 1e-4 || abs(u_adj0.z) > 1e-4) {
    float l = luma(c);
    float shadow_mask = (1.0 - l) * (1.0 - l);
    float highlight_mask = l * l;
    c *= (1.0 + 0.6 * u_adj0.w * shadow_mask) * (1.0 - 0.6 * u_adj0.z * highlight_mask);
  }
  if (abs(u_adj0.y) > 1e-4) {
    c = (c - 0.5) * (1.0 + 0.6 * u_adj0.y) + 0.5;
  }
  if (u_wheels_on > 0.5) {
    c = apply_wheels(c);
  }
  if (abs(u_tone) > 1e-4) {
    c = apply_tone(c);
  }
  if (u_curves_on > 0.5) {
    c = apply_curves(c);
  }
  if (u_hsl_on > 0.5) {
    c = apply_hsl(c);
  }

  float l = luma(c);
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  if (abs(u_adj1.z) > 1e-4) {
    c = l + (c - l) * max(1.0 + u_adj1.z * (1.0 - chroma) * 1.2, 0.0);
  }
  if (abs(u_adj1.w) > 1e-4) {
    c = l + (c - l) * max(1.0 + u_adj1.w, 0.0);
  }
  return clamp(c, 0.0, 1.0);
}

void main() {
  // Keep the untouched pixel for the comparison side of the split view.
  vec3 original = texture(u_image, v_uv).rgb;
  vec3 source = original;

  if (abs(u_clarity) > 1e-4) {
    vec3 blurred = vec3(0.0);
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        blurred += texture(u_image, v_uv + vec2(float(dx), float(dy)) * u_tap).rgb;
      }
    }
    blurred /= 9.0;
    float l = luma(source);
    float lb = luma(blurred);
    float mask = 1.0 - pow(2.0 * clamp(l, 0.0, 1.0) - 1.0, 2.0);
    source = clamp(source + u_clarity * (l - lb) * mask, 0.0, 1.0);
  }

  vec3 base = adjust(source);
  vec3 graded = texture(u_lut, clamp(base, 0.0, 1.0)).rgb;
  float protection = 1.0 - u_skin * skin_weight(base);
  float effective = clamp(u_strength, 0.0, 1.0) * clamp(protection, 0.0, 1.0);
  vec3 result = apply_grain(mix(base, graded, effective), v_uv);

  if (u_split >= 0.0) {
    result = v_uv.x < u_split ? original : result;
  }

  out_color = vec4(result, 1.0);
}`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("无法创建 WebGL 着色器");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "unknown shader error";
    gl.deleteShader(shader);
    throw new Error(`WebGL 着色器编译失败: ${log}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
  const program = gl.createProgram();
  if (!program) throw new Error("无法创建 WebGL 程序");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "unknown link error";
    gl.deleteProgram(program);
    throw new Error(`WebGL 程序链接失败: ${log}`);
  }
  return program;
}

function requiredUniform(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
): WebGLUniformLocation {
  const location = gl.getUniformLocation(program, name);
  if (!location) throw new Error(`WebGL uniform 不存在: ${name}`);
  return location;
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("无法加载预览图"));
    image.src = source;
  });
}

function identityLut(size: number): Uint8Array {
  const data = new Uint8Array(size * size * size * 4);
  let index = 0;
  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        data[index] = Math.round((r / (size - 1)) * 255);
        data[index + 1] = Math.round((g / (size - 1)) * 255);
        data[index + 2] = Math.round((b / (size - 1)) * 255);
        data[index + 3] = 255;
        index += 4;
      }
    }
  }
  return data;
}

export class PreviewRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly imageTexture: WebGLTexture;
  private readonly lutTexture: WebGLTexture;
  private readonly uStrength: WebGLUniformLocation;
  private readonly uSplit: WebGLUniformLocation;
  private readonly uAdj0: WebGLUniformLocation;
  private readonly uAdj1: WebGLUniformLocation;
  private readonly uHsl: WebGLUniformLocation;
  private readonly uHslOn: WebGLUniformLocation;
  private readonly uClarity: WebGLUniformLocation;
  private readonly uTap: WebGLUniformLocation;
  private readonly uWheels: WebGLUniformLocation;
  private readonly uWheelsOn: WebGLUniformLocation;
  private readonly uTone: WebGLUniformLocation;
  private readonly curveUniforms: Array<{
    points: WebGLUniformLocation;
    end: WebGLUniformLocation;
  }>;
  private readonly uCurvesOn: WebGLUniformLocation;
  private readonly uGrain: WebGLUniformLocation;
  private readonly uSkin: WebGLUniformLocation;

  private imageLoaded = false;
  private imageToken = 0;
  private disposed = false;
  private frameHandle = 0;
  private strength = 0.75;
  private split = -1;
  private adjustments: Adjustments = { ...DEFAULT_ADJUSTMENTS };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("当前环境不支持 WebGL2");
    this.gl = gl;

    this.program = createProgram(gl);
    this.uStrength = requiredUniform(gl, this.program, "u_strength");
    this.uSplit = requiredUniform(gl, this.program, "u_split");
    this.uAdj0 = requiredUniform(gl, this.program, "u_adj0");
    this.uAdj1 = requiredUniform(gl, this.program, "u_adj1");
    this.uHsl = requiredUniform(gl, this.program, "u_hsl[0]");
    this.uHslOn = requiredUniform(gl, this.program, "u_hsl_on");
    this.uClarity = requiredUniform(gl, this.program, "u_clarity");
    this.uTap = requiredUniform(gl, this.program, "u_tap");
    this.uWheels = requiredUniform(gl, this.program, "u_wheels[0]");
    this.uWheelsOn = requiredUniform(gl, this.program, "u_wheels_on");
    this.uTone = requiredUniform(gl, this.program, "u_tone");
    this.curveUniforms = ["master", "r", "g", "b"].map((channel) => ({
      points: requiredUniform(gl, this.program, `u_curve_${channel}`),
      end: requiredUniform(gl, this.program, `u_curve_${channel}_end`),
    }));
    this.uCurvesOn = requiredUniform(gl, this.program, "u_curves_on");
    this.uGrain = requiredUniform(gl, this.program, "u_grain");
    this.uSkin = requiredUniform(gl, this.program, "u_skin");

    gl.useProgram(this.program);
    gl.uniform1i(requiredUniform(gl, this.program, "u_image"), 0);
    gl.uniform1i(requiredUniform(gl, this.program, "u_lut"), 1);

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !buffer) throw new Error("无法创建 WebGL 顶点缓冲");
    this.vao = vao;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(this.program, "a_position");
    if (position < 0) throw new Error("WebGL 顶点属性不存在");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const imageTexture = gl.createTexture();
    if (!imageTexture) throw new Error("无法创建图像纹理");
    this.imageTexture = imageTexture;
    gl.bindTexture(gl.TEXTURE_2D, imageTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([12, 14, 17, 255]),
    );

    const lutTexture = gl.createTexture();
    if (!lutTexture) throw new Error("无法创建 LUT 纹理");
    this.lutTexture = lutTexture;
    gl.bindTexture(gl.TEXTURE_3D, lutTexture);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      2,
      2,
      2,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      identityLut(2),
    );

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0.035, 0.04, 0.05, 1);
  }

  async setImage(source: string): Promise<void> {
    const token = ++this.imageToken;
    const image = await loadImage(source);
    if (this.disposed || token !== this.imageToken) return;

    this.canvas.width = image.naturalWidth;
    this.canvas.height = image.naturalHeight;

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      image,
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

    this.imageLoaded = true;
    this.render();
  }

  setLut(lut: Uint8Array, size: number): void {
    const expected = size * size * size * 3;
    if (lut.length !== expected) {
      throw new Error(`LUT 长度不匹配: 期望 ${expected}, 实际 ${lut.length}`);
    }

    const rgba = new Uint8Array(size * size * size * 4);
    let target = 0;
    for (let source = 0; source < lut.length; source += 3) {
      rgba[target] = lut[source];
      rgba[target + 1] = lut[source + 1];
      rgba[target + 2] = lut[source + 2];
      rgba[target + 3] = 255;
      target += 4;
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_3D, this.lutTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      size,
      size,
      size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    );
    this.requestRender();
  }

  setStrength(strength: number): void {
    this.strength = Math.min(1, Math.max(0, strength));
    this.requestRender();
  }

  setSplit(split: number): void {
    this.split = split;
    this.requestRender();
  }

  setAdjustments(adjustments: Adjustments): void {
    this.adjustments = { ...adjustments };
    this.requestRender();
  }

  requestRender(): void {
    if (this.disposed || this.frameHandle !== 0) return;
    this.frameHandle = requestAnimationFrame(() => {
      this.frameHandle = 0;
      this.render();
    });
  }

  render(): void {
    if (this.disposed) return;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!this.imageLoaded) return;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTexture);
    gl.uniform1f(this.uStrength, this.strength);
    gl.uniform1f(this.uSplit, this.split);
    const adjust = this.adjustments;
    gl.uniform4f(this.uAdj0, adjust.exposure, adjust.contrast, adjust.highlights, adjust.shadows);
    gl.uniform4f(this.uAdj1, adjust.temperature, adjust.tint, adjust.vibrance, adjust.saturation);

    let hslOn = 0;
    const hsl = new Float32Array(24);
    for (let band = 0; band < 8; band += 1) {
      const row = adjust.hsl[band] ?? [0, 0, 0];
      for (let channel = 0; channel < 3; channel += 1) {
        const value = row[channel] ?? 0;
        hsl[band * 3 + channel] = value;
        if (Math.abs(value) > 1e-4) hslOn = 1;
      }
    }
    gl.uniform3fv(this.uHsl, hsl);
    gl.uniform1f(this.uHslOn, hslOn);
    gl.uniform1f(this.uClarity, adjust.clarity);

    let wheelsOn = 0;
    const wheels = new Float32Array(9);
    for (let wheel = 0; wheel < 3; wheel += 1) {
      const values = adjust.wheels?.[wheel] ?? [0, 0, 0];
      for (let axis = 0; axis < 3; axis += 1) {
        const value = values[axis] ?? 0;
        wheels[wheel * 3 + axis] = value;
        if (Math.abs(value) > 1e-4) wheelsOn = 1;
      }
    }
    gl.uniform3fv(this.uWheels, wheels);
    gl.uniform1f(this.uWheelsOn, wheelsOn);
    gl.uniform1f(this.uTone, adjust.tone ?? 0);

    let curvesOn = 0;
    for (let channel = 0; channel < 4; channel += 1) {
      const fallback = [0, 0.25, 0.5, 0.75, 1];
      const curve = adjust.curves?.[channel] ?? fallback;
      const target = this.curveUniforms[channel];
      gl.uniform4f(target.points, curve[0], curve[1], curve[2], curve[3]);
      gl.uniform1f(target.end, curve[4]);
      for (let index = 0; index < 5; index += 1) {
        if (Math.abs((curve[index] ?? fallback[index]) - fallback[index]) > 1e-4) {
          curvesOn = 1;
        }
      }
    }
    gl.uniform1f(this.uCurvesOn, curvesOn);
    gl.uniform1f(this.uGrain, Math.min(1, Math.max(0, adjust.grain ?? 0)));
    gl.uniform1f(
      this.uSkin,
      Math.min(1, Math.max(0, adjust.skinProtection ?? 0)),
    );

    // Same relative blur radius as the Rust LumaBlur box blur.
    const maxDim = Math.max(this.canvas.width, this.canvas.height);
    gl.uniform2f(
      this.uTap,
      (CLARITY_BLUR_RATIO * maxDim) / Math.max(1, this.canvas.width),
      (CLARITY_BLUR_RATIO * maxDim) / Math.max(1, this.canvas.height),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  samplePixels(maxEdge = 180, forceGraded = true): ImageData | null {
    if (!this.imageLoaded || this.disposed) return null;
    const previousSplit = this.split;
    if (forceGraded && previousSplit >= 0) {
      this.split = -1;
      this.render();
    }

    const scale = Math.min(1, maxEdge / Math.max(this.canvas.width, this.canvas.height));
    const width = Math.max(1, Math.round(this.canvas.width * scale));
    const height = Math.max(1, Math.round(this.canvas.height * scale));
    const offscreen = document.createElement("canvas");
    offscreen.width = width;
    offscreen.height = height;
    const context = offscreen.getContext("2d", { willReadFrequently: true });
    let result: ImageData | null = null;
    if (context) {
      context.drawImage(this.canvas, 0, 0, width, height);
      result = context.getImageData(0, 0, width, height);
    }

    if (forceGraded && previousSplit >= 0) {
      this.split = previousSplit;
      this.render();
    }
    return result;
  }

  async toBlob(type = "image/jpeg", quality = 0.92): Promise<Blob | null> {
    if (!this.imageLoaded) return null;
    this.render();
    return new Promise((resolve) => this.canvas.toBlob(resolve, type, quality));
  }

  async benchmark(frames = 120): Promise<number> {
    if (!this.imageLoaded || this.disposed) return 0;
    const originalStrength = this.strength;
    const started = performance.now();
    let frame = 0;

    await new Promise<void>((resolve) => {
      const tick = () => {
        if (this.disposed || frame >= frames) {
          resolve();
          return;
        }
        this.strength = frame % 2 === 0 ? 0.55 : 0.95;
        this.render();
        frame += 1;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    const elapsed = performance.now() - started;
    this.strength = originalStrength;
    this.render();
    if (elapsed <= 0 || frame === 0) return 0;
    return (frame / elapsed) * 1000;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.imageToken += 1;
    if (this.frameHandle !== 0) cancelAnimationFrame(this.frameHandle);
    this.frameHandle = 0;
    const gl = this.gl;
    gl.deleteTexture(this.imageTexture);
    gl.deleteTexture(this.lutTexture);
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
  }
}