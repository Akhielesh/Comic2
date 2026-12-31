import {
  AdditiveBlending,
  AlwaysStencilFunc,
  BackSide,
  Color,
  CustomBlending,
  DoubleSide,
  FrontSide,
  GreaterDepth,
  InvertStencilOp,
  KeepStencilOp,
  Matrix4,
  NormalBlending,
  NotEqualStencilFunc,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  Vector4,
  ZeroStencilOp,
  type IUniform
} from 'three';

// The stage's own materials. three.js lights the solid look; everything else is drawn by the small programs
// here: the hologram's luminous faces and lines, the x-ray's see-through shells, the blueprint's paper faces
// and outlines, the floor, the backdrop behind each look, and the hatched face of a cut-away. Every colour
// arrives as a value resolved from the theme (stageColors.ts); none is written here.

/** Values every material of the stage reads: one object each, so setting it once reaches them all. */
export interface StageUniforms {
  uTime: IUniform<number>;
  /** The cut-away plane on screen axes: a point is kept while dot(xyz, point) + w is not negative. */
  uClip: IUniform<Vector4>;
  /** The hologram's scan along `uScanAxis`: where the beam is, its thickness, and the design's two ends. */
  uScan: IUniform<Vector4>;
  /** The way the beam sweeps, on screen axes: along the design's longest side. */
  uScanAxis: IUniform<Vector3>;
  /** Above this height nothing is drawn yet: the hologram builds up from the floor when it first appears. */
  uRise: IUniform<number>;
  /** Depth fade: where it starts, where it ends, and how strong it is. */
  uFog: IUniform<Vector3>;
  /** The canvas in device pixels. */
  uViewport: IUniform<Vector2>;
  uInk: IUniform<Color>;
  uPaper: IUniform<Color>;
}

export const stageUniforms = (): StageUniforms => ({
  uTime: { value: 0 },
  uClip: { value: new Vector4(0, 0, 0, 1) },
  uScan: { value: new Vector4(-1e9, 1, 0, 1) },
  uScanAxis: { value: new Vector3(0, 1, 0) },
  uRise: { value: 1e9 },
  uFog: { value: new Vector3(0, 1, 0) },
  uViewport: { value: new Vector2(1, 1) },
  uInk: { value: new Color() },
  uPaper: { value: new Color() }
});

/** What one part's materials read: set by the engine for the look, the pick, a verdict colour and so on. */
export interface PartUniforms {
  /** Faces. */
  uColor: IUniform<Color>;
  /** Extra light on the faces: a pick, a hover, a part that just changed. */
  uBoost: IUniform<number>;
  /** How much of the part shows: 1, less while it arrives or when it is filtered out. */
  uAlpha: IUniform<number>;
  /** 0 to 1: the part gives off light. */
  uGlow: IUniform<number>;
  /** Blueprint: how much of `uColor` shows through the paper. */
  uFill: IUniform<number>;
  uLineColor: IUniform<Color>;
  uLineAlpha: IUniform<number>;
  /** Hologram: the hidden lines, drawn faint. */
  uUnderAlpha: IUniform<number>;
  /** The construction lines of smooth shapes. */
  uGuideAlpha: IUniform<number>;
}

export const partUniforms = (): PartUniforms => ({
  uColor: { value: new Color() },
  uBoost: { value: 0 },
  uAlpha: { value: 1 },
  uGlow: { value: 0 },
  uFill: { value: 0 },
  uLineColor: { value: new Color() },
  uLineAlpha: { value: 1 },
  uUnderAlpha: { value: 0 },
  uGuideAlpha: { value: 0 }
});

const CLIP = `
uniform vec4 uClip;
void cutAway(vec3 world) {
  if (dot(world, uClip.xyz) + uClip.w < 0.0) discard;
}`;

/** three.js maps tones and encodes colour here when it draws straight to the screen, and not into a buffer. */
const FINISH = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

const FACE_VERTEX = `
uniform float uHull;
uniform vec2 uViewport;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  #ifdef USE_INSTANCING
    mat4 m = modelMatrix * instanceMatrix;
  #else
    mat4 m = modelMatrix;
  #endif
  vec4 world = m * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mv = viewMatrix * world;
  vView = -mv.xyz;
  // Copies are only ever turned, moved or mirrored, never stretched, so the same matrix turns a normal.
  vNormal = mat3(viewMatrix) * (mat3(m) * normal);
  gl_Position = projectionMatrix * mv;
  if (uHull > 0.0) {
    // The outline: the surface pushed out along its normal by a fixed number of pixels.
    vec2 dir = vNormal.xy;
    float len = length(dir);
    if (len > 1e-5) gl_Position.xy += (dir / len) * uHull * 2.0 / uViewport * gl_Position.w;
  }
}`;

const FACE_HEAD = `
uniform vec3 uColor;
uniform float uBoost;
uniform float uAlpha;
uniform float uGlow;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vView;
${CLIP}
vec3 facing() {
  vec3 n = normalize(vNormal);
  return gl_FrontFacing ? n : -n;
}
vec3 toEye() {
  return isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vView);
}
/** A soft light from the upper left of the view, 0 to 1: enough to read the form. */
float keyLight(vec3 n) {
  return clamp(0.5 + 0.5 * dot(n, normalize(vec3(-0.5, 0.7, 0.5))), 0.0, 1.0);
}`;

const HOLO_FRAGMENT = `
${FACE_HEAD}
uniform float uTime;
uniform vec4 uScan;
uniform vec3 uScanAxis;
uniform float uRise;
uniform vec3 uFog;
void main() {
  cutAway(vWorld);
  if (vWorld.y > uRise) discard;
  vec3 n = facing();
  float rim = pow(1.0 - clamp(dot(n, toEye()), 0.0, 1.0), 2.4);
  float key = keyLight(n);
  float at = dot(vWorld, uScanAxis);
  float span = max(uScan.w - uScan.z, 1e-3);
  // Fine slices of light that drift along the object, as from a projector, and one bright beam that sweeps it.
  float raster = 0.9 + 0.1 * sin((at - uScan.z) / span * 420.0 - uTime * 2.4);
  float beam = exp(-pow((at - uScan.x) / uScan.y, 2.0));
  float edge = exp(-pow((vWorld.y - uRise) / (uScan.y * 0.5), 2.0));
  float fog = 1.0 - uFog.z * smoothstep(uFog.x, uFog.y, length(vView));
  float light = (0.035 + 0.2 * key * key + rim * 0.55 + beam * 0.7 + edge * 1.1 + uBoost) * raster * fog;
  light += uGlow * (1.5 + 0.2 * sin(uTime * 3.0));
  gl_FragColor = vec4(uColor * light * uAlpha, 1.0);
  ${FINISH}
}`;

const XRAY_FRAGMENT = `
${FACE_HEAD}
void main() {
  cutAway(vWorld);
  float rim = pow(1.0 - clamp(dot(facing(), toEye()), 0.0, 1.0), 1.6);
  float a = (0.03 + rim * 0.34 + uBoost + uGlow * 0.5) * uAlpha;
  gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
  ${FINISH}
}`;

const PAPER_FRAGMENT = `
${FACE_HEAD}
uniform vec3 uInk;
uniform vec3 uPaper;
uniform float uFill;
void main() {
  cutAway(vWorld);
  // Paper, toned a little where a face turns from the light, so curved bodies read without any colour.
  vec3 col = mix(uPaper, uInk, 0.09 * (1.0 - keyLight(facing())));
  col = mix(col, uColor, clamp(uFill + uBoost, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  ${FINISH}
}`;

const HULL_FRAGMENT = `
uniform vec3 uLineColor;
uniform float uLineAlpha;
varying vec3 vWorld;
${CLIP}
void main() {
  cutAway(vWorld);
  gl_FragColor = vec4(uLineColor, uLineAlpha);
  ${FINISH}
}`;

const BLANK_FRAGMENT = `
uniform float uRise;
varying vec3 vWorld;
${CLIP}
void main() {
  cutAway(vWorld);
  // What is not drawn yet hides nothing.
  if (vWorld.y > uRise) discard;
  gl_FragColor = vec4(0.0);
}`;

export type FaceLook = 'holo' | 'xray' | 'paper';

const NO_HULL: IUniform<number> = { value: 0 };
const hullUniforms = (stage: StageUniforms, px: IUniform<number> = NO_HULL) => ({ uHull: px, uViewport: stage.uViewport, uClip: stage.uClip });

/** A part's faces in one of the drawn looks. */
export const faceMaterial = (look: FaceLook, stage: StageUniforms, part: PartUniforms): ShaderMaterial => {
  const uniforms = { ...hullUniforms(stage), uColor: part.uColor, uBoost: part.uBoost, uAlpha: part.uAlpha, uGlow: part.uGlow };
  // Faces sit a hair behind their own lines, so a line on a face is never half hidden by it.
  const behind = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  if (look === 'holo') {
    return new ShaderMaterial({
      uniforms: { ...uniforms, uTime: stage.uTime, uScan: stage.uScan, uScanAxis: stage.uScanAxis, uRise: stage.uRise, uFog: stage.uFog },
      vertexShader: FACE_VERTEX,
      fragmentShader: HOLO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: FrontSide,
      ...behind
    });
  }
  if (look === 'xray') {
    // No depth test: every shell shows through every other. The outline alone is cut by what is in front.
    return new ShaderMaterial({ uniforms, vertexShader: FACE_VERTEX, fragmentShader: XRAY_FRAGMENT, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending, side: DoubleSide });
  }
  return new ShaderMaterial({
    uniforms: { ...uniforms, uInk: stage.uInk, uPaper: stage.uPaper, uFill: part.uFill },
    vertexShader: FACE_VERTEX,
    fragmentShader: PAPER_FRAGMENT,
    side: FrontSide,
    ...behind
  });
};

/** The outline of a part: its back faces pushed out by `px` device pixels, so smooth bodies get a drawn edge too. */
export const hullMaterial = (stage: StageUniforms, part: PartUniforms, px: IUniform<number>, solid: boolean): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { ...hullUniforms(stage, px), uLineColor: part.uLineColor, uLineAlpha: part.uLineAlpha },
    vertexShader: FACE_VERTEX,
    fragmentShader: HULL_FRAGMENT,
    side: BackSide,
    transparent: !solid,
    depthWrite: solid
  });

/**
 * Depth only, laid down first. In the hologram a part then hides what is behind it and the light stays
 * readable; in the x-ray it leaves only the rim of each outline.
 */
export const depthMaterial = (stage: StageUniforms): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { ...hullUniforms(stage), uRise: stage.uRise },
    vertexShader: FACE_VERTEX,
    fragmentShader: BLANK_FRAGMENT,
    colorWrite: false,
    side: FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });

/**
 * Marks where the cut-away plane is inside a part: every surface on the kept side flips a bit, so the bit ends
 * up set exactly where the plane cuts through solid.
 */
export const stencilMaterial = (stage: StageUniforms): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { ...hullUniforms(stage), uRise: { value: 1e9 } },
    vertexShader: FACE_VERTEX,
    fragmentShader: BLANK_FRAGMENT,
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
    stencilWrite: true,
    stencilFunc: AlwaysStencilFunc,
    stencilFail: InvertStencilOp,
    stencilZFail: InvertStencilOp,
    stencilZPass: InvertStencilOp
  });

const LINE_VERTEX = `
attribute mat4 aInstance;
varying vec3 vWorld;
varying float vFar;
void main() {
  vec4 world = modelMatrix * aInstance * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mv = viewMatrix * world;
  vFar = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const LINE_FRAGMENT = `
uniform vec3 uLineColor;
uniform float uLineAlpha;
uniform float uGain;
uniform float uBeam;
uniform vec4 uScan;
uniform vec3 uScanAxis;
uniform float uRise;
uniform vec3 uFog;
varying vec3 vWorld;
varying float vFar;
${CLIP}
void main() {
  cutAway(vWorld);
  if (vWorld.y > uRise) discard;
  float beam = uBeam * exp(-pow((dot(vWorld, uScanAxis) - uScan.x) / uScan.y, 2.0));
  float fog = 1.0 - uFog.z * smoothstep(uFog.x, uFog.y, vFar);
  gl_FragColor = vec4(uLineColor * (uGain + beam * 1.6), min(1.0, uLineAlpha * (1.0 + beam)) * fog);
  ${FINISH}
}`;

export type LineLook = 'light' | 'ink' | 'through' | 'under';

/**
 * A part's lines. `light`: the hologram's glowing lines. `ink`: drawn lines hidden by what is in front.
 * `through`: drawn lines seen through everything (x-ray). `under`: only the lines hidden by something, faint.
 * `alpha` is the part's value that sets how strong they are.
 */
export const lineMaterial = (look: LineLook, stage: StageUniforms, part: PartUniforms, alpha: IUniform<number>): ShaderMaterial => {
  const glowing = look === 'light' || look === 'under';
  return new ShaderMaterial({
    uniforms: {
      uLineColor: part.uLineColor,
      uLineAlpha: alpha,
      uGain: { value: look === 'light' ? 1.1 : 1 },
      uBeam: { value: look === 'light' ? 1 : 0 },
      uScan: stage.uScan,
      uScanAxis: stage.uScanAxis,
      uRise: glowing ? stage.uRise : { value: 1e9 },
      uFog: glowing ? stage.uFog : { value: new Vector3(0, 1, 0) },
      uClip: stage.uClip
    },
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: look !== 'through',
    ...(look === 'under' ? { depthFunc: GreaterDepth } : {}),
    blending: glowing ? AdditiveBlending : NormalBlending
  });
};

const WORLD_VERTEX = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FLOOR_FRAGMENT = `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uGain;
uniform float uCell;
uniform float uRadius;
uniform float uRings;
uniform float uTime;
uniform vec2 uCenter;
varying vec3 vWorld;
float gridLines(vec2 g) {
  vec2 w = max(fwidth(g), 1e-6);
  vec2 a = abs(fract(g - 0.5) - 0.5) / w;
  // A line thinner than a pixel fades out instead of shimmering.
  return (1.0 - min(min(a.x, a.y), 1.0)) * clamp(1.6 - max(w.x, w.y) * 2.4, 0.0, 1.0);
}
float ringLine(float r, float at, float w) {
  return 1.0 - smoothstep(0.0, w * 1.5, abs(r - at));
}
void main() {
  vec2 p = vWorld.xz - uCenter;
  float r = length(p);
  float fall = exp(-pow(r / (uRadius * 2.8), 2.0));
  float v = (gridLines(p / uCell) * 0.16 + gridLines(p / (uCell * 5.0)) * 0.5) * fall;
  if (uRings > 0.5) {
    // The projector's dial under the object: two rings, a mark every 5 degrees, a ping that spreads out.
    float w = max(fwidth(r), 1e-6);
    float r1 = uRadius * 1.2;
    v += ringLine(r, r1, w) * 0.7 + ringLine(r, uRadius * 1.36, w) * 0.25;
    float deg = degrees(atan(p.y, p.x)) + uTime * 2.0;
    float dw = degrees(max(w, 1e-6) / max(r, 1e-4));
    float five = abs(fract(deg / 5.0 - 0.5) - 0.5) * 5.0;
    float thirty = abs(fract(deg / 30.0 - 0.5) - 0.5) * 30.0;
    float inBand = step(r1, r);
    v += (1.0 - smoothstep(0.0, dw * 1.4, five)) * inBand * (1.0 - step(r1 + uRadius * 0.03, r)) * 0.55;
    v += (1.0 - smoothstep(0.0, dw * 1.4, thirty)) * inBand * (1.0 - step(r1 + uRadius * 0.07, r)) * 0.9;
    float ping = fract(uTime * 0.16);
    v += (1.0 - smoothstep(0.0, uRadius * 0.025, abs(r - uRadius * (0.3 + ping * 2.6)))) * (1.0 - ping) * 0.3;
    v += exp(-pow(r / (uRadius * 0.95), 2.0)) * 0.05;
  }
  gl_FragColor = vec4(uColor * uGain, v * uAlpha);
  ${FINISH}
}`;

/** The floor: a grid that fades with distance and, for the hologram, the projector's dial. */
export const floorMaterial = (stage: StageUniforms): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color() },
      uAlpha: { value: 1 },
      uGain: { value: 1 },
      uCell: { value: 10 },
      uRadius: { value: 100 },
      uRings: { value: 0 },
      uTime: stage.uTime,
      uCenter: { value: new Vector2() }
    },
    vertexShader: WORLD_VERTEX,
    fragmentShader: FLOOR_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide
  });

const BACKDROP_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const BACKDROP_FRAGMENT = `
uniform int uLook;
uniform vec3 uBase;
uniform vec3 uLight;
uniform vec3 uInk;
uniform mat4 uUnproject;
uniform mat4 uCamera;
uniform float uTime;
uniform float uDark;
uniform vec4 uSheet;
varying vec2 vUv;
float grain(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
float sheetLines(vec2 px, float cell) {
  // How far, in pixels, from the nearest ruled line.
  vec2 a = abs(fract(px / cell - 0.5) - 0.5) * cell;
  return 1.0 - smoothstep(0.35, 1.1, min(a.x, a.y));
}
void main() {
  float corner = length((vUv - 0.5) * vec2(1.0, 0.85)) * 1.5;
  vec3 col = uBase;
  if (uLook == 0) {
    // Hologram: a dark room with a band of light where the floor meets the dark.
    vec4 view = uUnproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 dir = normalize((uCamera * vec4(view.xyz / view.w, 0.0)).xyz);
    float horizon = exp(-pow(dir.y * 6.5, 2.0));
    float floorSide = smoothstep(0.02, -0.55, dir.y);
    col += uLight * (horizon * 0.085 + floorSide * 0.012);
    col *= mix(1.0, 0.62, smoothstep(0.45, 1.15, corner));
    col += (grain(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.012;
  } else if (uLook == 1) {
    // Solid: a studio sweep. On a light page it deepens towards the corners; on a dark one the middle is lit.
    float edge = smoothstep(0.2, 1.2, corner);
    col = mix(col, uInk, uDark > 0.5 ? 0.13 * (1.0 - edge) : 0.07 + 0.13 * edge);
  } else if (uLook == 2) {
    // X-ray: a light table.
    float edge = smoothstep(0.25, 1.15, corner);
    col = mix(col, uInk, uDark > 0.5 ? 0.09 * (1.0 - edge) : 0.05 + 0.07 * edge);
  } else {
    // Blueprint: drawing paper with a ruled grid that keeps to the model's scale.
    vec2 px = gl_FragCoord.xy - uSheet.xy;
    float lines = sheetLines(px, uSheet.z) * 0.05 + sheetLines(px, uSheet.z * 5.0) * 0.075;
    col = mix(col, uInk, lines * uSheet.w);
    col = mix(col, uInk, 0.035 * smoothstep(0.55, 1.2, corner));
    col += (grain(floor(gl_FragCoord.xy)) - 0.5) * 0.014;
  }
  gl_FragColor = vec4(col, 1.0);
  ${FINISH}
}`;

/** What is behind the model: one full-screen picture per look. */
export const backdropMaterial = (stage: StageUniforms): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: {
      uLook: { value: 0 },
      uBase: { value: new Color() },
      uLight: { value: new Color() },
      uInk: stage.uInk,
      uUnproject: { value: new Matrix4() },
      uCamera: { value: new Matrix4() },
      uTime: stage.uTime,
      /** 1 on a dark page. */
      uDark: { value: 0 },
      /** Blueprint: where the grid starts in pixels (x, y), its cell in pixels, and how strong it is. */
      uSheet: { value: new Vector4(0, 0, 20, 1) }
    },
    vertexShader: BACKDROP_VERTEX,
    fragmentShader: BACKDROP_FRAGMENT,
    depthTest: false,
    depthWrite: false
  });

const CAP_FRAGMENT = `
uniform vec3 uColor;
uniform vec3 uLineColor;
uniform float uAlpha;
uniform float uGain;
uniform vec3 uAcross;
uniform float uPitch;
varying vec3 vWorld;
void main() {
  // Section hatching: slanted lines across the cut face, as on a technical drawing.
  float s = dot(vWorld, uAcross) / uPitch;
  float w = max(fwidth(s), 1e-6);
  float line = 1.0 - smoothstep(0.1 - w, 0.1 + w, abs(fract(s) - 0.5));
  gl_FragColor = vec4(mix(uColor, uLineColor, line) * uGain, uAlpha);
  ${FINISH}
}`;

/**
 * The cut face of one part: drawn on the cut-away plane only where that part's bit is set, and clearing the
 * bit as it goes so the next part starts clean. `lit` adds its light to the picture (hologram).
 */
export const capMaterial = (lit: boolean, seeThrough: boolean): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color() },
      uLineColor: { value: new Color() },
      uAlpha: { value: 1 },
      uGain: { value: 1 },
      uAcross: { value: new Vector3(1, 0, 0) },
      uPitch: { value: 4 }
    },
    vertexShader: WORLD_VERTEX,
    fragmentShader: CAP_FRAGMENT,
    side: DoubleSide,
    // Kept among the solid things so it is drawn straight after its own part's marks.
    transparent: false,
    blending: lit ? AdditiveBlending : seeThrough ? CustomBlending : NormalBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthWrite: !seeThrough,
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: NotEqualStencilFunc,
    stencilFail: KeepStencilOp,
    stencilZFail: ZeroStencilOp,
    stencilZPass: ZeroStencilOp
  });
