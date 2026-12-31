/** The Gallery's sample of a 3D page built in chat (WebsiteCard): a lighthouse island whose evening the person turns into night. */
export const SAMPLE_SCENE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Last Light at Gannet Rock</title>
<meta name="description" content="A small lighthouse island at dusk. Drag to look around and let the night in.">
<style>
:root { --ink: #0c2029; --paper: #f7ead2; --lamp: #ffc98a; --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { overflow: hidden; background: linear-gradient(#27515f, #c98f62 58%, #1b3f49 58.2%, #0c2029); color: var(--paper); font: 1rem/1.5 var(--serif); }
canvas { position: fixed; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: grab; }
canvas:active { cursor: grabbing; }
canvas:focus-visible { outline: 2px solid var(--lamp); outline-offset: -6px; }
header { position: fixed; top: clamp(1.25rem, 4vw, 3rem); left: clamp(1.25rem, 4vw, 3.5rem); right: 1.25rem; pointer-events: none; filter: drop-shadow(0 1px 9px rgb(12 32 41 / .55)); }
body::before { content: ""; position: fixed; inset: 0; z-index: 1; pointer-events: none; background: radial-gradient(90% 80% at 0 0, rgb(12 32 41 / .42), transparent 62%), radial-gradient(120% 110% at 50% 45%, transparent 62%, rgb(6 18 24 / .4)); }
header, form { z-index: 2; }
h1 { margin: 0; max-width: 11ch; font-size: clamp(2rem, 5.2vw, 4rem); font-weight: 400; line-height: 1; letter-spacing: -.02em; }
header p { margin: .9rem 0 0; }
form { position: fixed; left: 50%; bottom: max(1.25rem, env(safe-area-inset-bottom)); transform: translateX(-50%); display: flex; align-items: center; gap: 1rem; width: min(27rem, calc(100% - 2.5rem)); padding: .35rem 1.25rem; border-radius: 99px; background: rgb(12 32 41 / .62); }
output { min-width: 5ch; font-variant-numeric: tabular-nums; text-align: right; }
input { flex: 1; min-width: 0; height: 44px; margin: 0; background: none; accent-color: var(--lamp); cursor: pointer; }
input:focus-visible { outline: 2px solid var(--lamp); outline-offset: 2px; border-radius: 99px; }
#still { position: fixed; left: 50%; top: 72%; transform: translate(-50%, -50%); width: min(30ch, 80%); margin: 0; text-align: center; }
[hidden] { display: none !important; }
</style>
</head>
<body>
<canvas id="view" tabindex="0" aria-label="A lighthouse on a small island, seen from the water. Arrow keys turn the view, plus and minus move closer and away."></canvas>
<header><h1>Last Light at Gannet Rock</h1><p>Drag to look around.<br>Slide to let the night in.</p></header>
<form><label for="hour">Hour</label><input id="hour" type="range" min="0" max="1" step="0.005" value="0.25"><output id="clock" for="hour"></output></form>
<p id="still" hidden>The island needs 3D graphics, and they are switched off in this browser. The evening is calm all the same.</p>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (id) => document.getElementById(id), still = matchMedia('(prefers-reduced-motion: reduce)');
const { sin, cos, PI, hypot, min, max, floor } = Math, step = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
const rand = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(41);

// Three moments of one evening. Every hour between them is a blend.
const HOURS = {
  zenith: ['#1f7195', '#154a63', '#050d14'], pale: ['#eed09a', '#8f9f98', '#0b1c26'], horizon: ['#f3b478', '#a98d7a', '#152a34'],
  glow: ['#ff9648', '#d9673a', '#04080b'], deep: ['#17444b', '#0d2c36', '#030a10']
};
const u = { time: { value: 0 }, night: { value: 0 }, lamp: { value: new THREE.Vector3() }, beam: { value: new THREE.Vector2(1, 0) } };
for (const name in HOURS) u[name] = { value: new THREE.Color() };
u.sun = { value: new THREE.Vector3(-0.62, 0.035, -0.78).normalize() }; u.moon = { value: new THREE.Vector3(-0.17, 0.2, -0.975).normalize() };

// One sky for everything: the dome shows it, the sea mirrors it, the haze fades into it.
const SKY = \`uniform float time, night; uniform vec3 zenith, horizon, pale, glow, deep, sun, moon, lamp; uniform vec2 beam; varying vec3 at;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
vec3 sky(vec3 d) {
  float up = max(d.y, 0.), near = max(dot(d, sun), 0.);
  vec3 c = mix(mix(horizon, pale, smoothstep(0., .13, up)), zenith, smoothstep(.02, .32, up)) + glow * (.4 * pow(near, 7.) * exp(-up * 7.) + .5 * pow(near, 60.) + 2. * pow(near, 1600.));
  c += vec3(.8, .9, 1.) * night * (1.5 * smoothstep(.99975, .99984, dot(d, moon)) * (.75 + .5 * noise(d.xy * 110.)) + .14 * pow(max(dot(d, moon), 0.), 400.));
  float cloud = smoothstep(.5, .82, fbm(vec2(d.x / (up + .16) * 1.1 + time * .006, d.z / (up + .16) * 2.6))) * smoothstep(.015, .16, up);
  return mix(c, mix(zenith * .75, horizon + glow * .5 * near, .28 + .5 * near), cloud * .6);
}\`;
const PLACE = 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const END = '\\n#include <tonemapping_fragment>\\n#include <colorspace_fragment>\\n}';
const shader = (vertex, fragment, more) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: \`\${SKY}\\n\${fragment}\${END}\`, ...more });

/** How far out a point is: 0 in the middle of the island, 1 on its shore. The same sum draws the foam. */
const out = (x, z) => { const a = Math.atan2(z, x / 1.25); return hypot(x / 1.25, z) / (8 + sin(a * 2 + 0.6) + 0.8 * sin(a * 3 - 1.1) + 0.4 * sin(a * 7)); };
const ground = (x, z) => {
  const d = out(x, z), bumps = 0.5 * sin(x * 1.1 + z * 0.4) + 0.4 * sin(z * 1.7 - x * 0.6) + 0.25 * sin(x * 3.1) * cos(z * 2.7);
  let y = 3 * (1 - step(d, 0.42, 1.03)) + bumps * 0.55 * step(d, 0.15, 0.6) - 1.6 * step(d, 0.96, 1.3);
  for (const [px, pz, h, r] of [[-2.2, -1.2, 3.1, 2.4], [3, 0.4, 2.35, 2.2]]) y = lerp(h, y, step(hypot(x - px, z - pz), r * 0.6, r * 1.5));
  return y;
};

function build() {
  const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.1, 900); scene.fog = new THREE.FogExp2(0, 0.0055);
  const mat = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...more });
  const add = (geometry, material, x = 0, y = 0, z = 0, to = scene) => {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = !material.transparent; to.add(m); return m;
  };

  add(new THREE.SphereGeometry(800, 48, 24), shader(PLACE, \`void main() {
    vec3 d = normalize(at), c = sky(d); vec2 g = d.xz / (d.y + .35) * 90.;
    float star = step(.985, hash(floor(g))) * smoothstep(.32, .0, length(fract(g) - .5)) * (.6 + .4 * sin(time * 2. + hash(floor(g) + 3.) * 40.));
    gl_FragColor = vec4(c + star * night * smoothstep(.08, .4, d.y), 1.);\`, { side: THREE.BackSide, depthWrite: false })).castShadow = false;

  add(new THREE.CircleGeometry(700, 96).rotateX(-PI / 2), shader(PLACE, \`void main() {
    vec3 v = at - cameraPosition; float far = length(v); v /= far; vec2 p = at.xz;
    vec2 n = vec2(0.), q = p + 1.6 * noise(p * .22 + time * .1); float k = .55, turn = .7;
    for (int i = 0; i < 11; i++) { vec2 d = vec2(cos(turn), sin(turn)); n += d * cos(dot(q, d) * k + time * sqrt(k * 5.) + turn) * .048; k *= 1.36; turn += 2.4; }
    vec3 up = normalize(vec3(-n.x, 1. + far * .01, -n.y)), r = reflect(v, up); r.y = abs(r.y) + .01;
    float mirror = .03 + .97 * pow(1. - max(dot(-v, up), 0.), 4.);
    vec3 c = mix(deep, sky(normalize(r)), mirror);
    vec3 l = lamp - at; float shine = pow(max(dot(normalize(r), normalize(l)), 0.), 220.);
    c += vec3(1., .72, .4) * shine * (.5 + 1.2 * night);
    c += vec3(1., .82, .58) * pow(abs(dot(normalize(p - lamp.xz), beam)), 220.) * (.04 + .2 * night) * exp(-length(l) * .018) * (.25 + 1.5 * smoothstep(-.12, .2, n.x + n.y));
    q = vec2(p.x / 1.25, p.y); float a = atan(q.y, q.x), d = length(q) / (8. + sin(a * 2. + .6) + .8 * sin(a * 3. - 1.1) + .4 * sin(a * 7.));
    float foam = smoothstep(1.2, 1.0, d + .05 * sin(time * .8 + a * 5.)) * smoothstep(.42, .62, fbm(p * 2.2 + vec2(time * .12, 0.)) + .32 * smoothstep(1.1, 1., d));
    c = mix(c, (horizon * .75 + zenith * .5) * 1.1, foam * .6);
    gl_FragColor = vec4(mix(c, sky(normalize(vec3(v.x, .012, v.z))), smoothstep(90., 520., far)), 1.);\`)).castShadow = false;

  // The island: one sheet of ground, coloured by how steep and how high each face is.
  let land = new THREE.PlaneGeometry(30, 26, 62, 54).rotateX(-PI / 2), p = land.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + (rand() - 0.5) * 0.3, z = p.getZ(i) + (rand() - 0.5) * 0.3; p.setXYZ(i, x, ground(x, z) + (rand() - 0.5) * 0.12, z); }
  land = land.toNonIndexed(); land.computeVertexNormals(); p = land.attributes.position;
  const tint = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, flat = land.attributes.normal.getY(i);
    c.set(y < 0.25 ? '#47524f' : flat > 0.8 && y > 1 ? (rand() > 0.5 ? '#7f9050' : '#93a05c') : flat > 0.68 && y > 0.7 ? '#a39a6c' : '#97928a').multiplyScalar(0.86 + rand() * 0.28);
    for (let k = 0; k < 3; k++) c.toArray(tint, (i + k) * 3);
  }
  land.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  add(land, mat('#fff', { vertexColors: true }));
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5), mat('#5d5f5a'), 46), o = new THREE.Object3D();
  for (let i = 0; i < rocks.count; i++) {
    const a = rand() * PI * 2; let r = 7; while (out(cos(a) * r, sin(a) * r) < 1) r += 0.1;
    r += rand() ** 3 * 5; o.position.set(cos(a) * r, -0.12, sin(a) * r); o.rotation.set(rand() * 6, rand() * 6, 0);
    o.scale.set(0.5 + rand() * 1.4, 0.4 + rand() * 0.9, 0.5 + rand() * 1.4); o.updateMatrix(); rocks.setMatrixAt(i, o.matrix);
  }
  rocks.castShadow = rocks.receiveShadow = true; scene.add(rocks);

  // The tower: cream and brick bands on one gentle curve, a gallery, and the lamp room.
  const tower = new THREE.Group(), wide = (h) => 0.78 + 0.5 * (1 - h / 7.4) ** 1.7; tower.position.set(-2.2, 3, -1.2); scene.add(tower);
  for (let i = 0; i < 5; i++) {
    const curve = Array.from({ length: 7 }, (_, k) => { const h = (i + k / 6) * 1.48; return new THREE.Vector2(wide(h), h); });
    add(new THREE.LatheGeometry(curve, 40), mat(i % 2 ? '#a2412c' : '#efe3cc', { flatShading: false }), 0, 0, 0, tower);
  }
  const iron = mat('#26343a', { roughness: 0.5 }), light = (color, more) => new THREE.MeshBasicMaterial({ color, ...more });
  const glass = light('#ffd79a', { transparent: true, opacity: 0.32 }), lit = light(new THREE.Color('#ffb45e').multiplyScalar(1.8));
  add(new THREE.CylinderGeometry(1.22, 0.86, 0.3, 32), iron, 0, 7.5, 0, tower);
  for (const h of [0.3, 0.56]) add(new THREE.TorusGeometry(1.16, 0.022, 6, 48).rotateX(PI / 2), iron, 0, 7.65 + h, 0, tower);
  for (let i = 0; i < 16; i++) add(new THREE.CylinderGeometry(0.018, 0.018, 0.56), iron, cos(i * PI / 8) * 1.16, 7.93, sin(i * PI / 8) * 1.16, tower);
  add(new THREE.CylinderGeometry(0.62, 0.62, 1.1, 12, 1, true), glass, 0, 8.2, 0, tower);
  for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.03, 0.03, 1.1), iron, cos(i * PI / 3) * 0.63, 8.2, sin(i * PI / 3) * 0.63, tower);
  add(new THREE.SphereGeometry(0.24, 16, 12), light('#fff0c8'), 0, 8.2, 0, tower);
  add(new THREE.ConeGeometry(0.86, 0.7, 24), mat('#a2412c', { flatShading: false }), 0, 9.1, 0, tower);
  add(new THREE.SphereGeometry(0.09), iron, 0, 9.5, 0, tower); add(new THREE.CylinderGeometry(0.014, 0.014, 0.7), iron, 0, 9.8, 0, tower);
  for (const [h, a] of [[1.9, 0.75], [3.8, 0.95], [5.7, 0.75]]) add(new THREE.BoxGeometry(0.24, 0.42, 0.12), lit, sin(a) * wide(h), h, cos(a) * wide(h), tower).rotation.y = a;
  add(new THREE.BoxGeometry(0.62, 1.15, 0.2), mat('#2c4a52'), sin(0.85) * 1.24, 0.6, cos(0.85) * 1.24, tower).rotation.y = 0.85;

  // The keeper's house, two windows lit.
  const house = new THREE.Group(); house.position.set(3, 2.25, 0.4); house.rotation.y = 0.32; scene.add(house);
  const gable = new THREE.Shape([[-0.95, 0], [0.95, 0], [0.95, 1.1], [0, 1.95], [-0.95, 1.1]].map(([x, y]) => new THREE.Vector2(x, y))), slate = mat('#3d4a4e');
  add(new THREE.ExtrudeGeometry(gable, { depth: 2.9, bevelEnabled: false }).translate(0, 0, -1.45).rotateY(PI / 2), mat('#eadfc9'), 0, 0, 0, house);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(3.2, 0.09, 1.42), slate, 0, 1.5, s * 0.55, house).rotation.x = s * 0.73;
  add(new THREE.BoxGeometry(0.36, 0.9, 0.36), mat('#8d4a37'), 0.95, 2.05, 0, house);
  for (const x of [-0.85, 0.85]) add(new THREE.BoxGeometry(0.42, 0.46, 0.06), lit, x, 0.66, 0.95, house);
  add(new THREE.BoxGeometry(0.48, 0.88, 0.08), mat('#a2412c'), 0, 0.44, 0.95, house);
  const hearth = new THREE.PointLight('#ffa24d', 0, 7, 1.6); hearth.position.set(0, 0.9, 2.5); house.add(hearth);

  // A jetty and the boat tied to it.
  const wood = mat('#6b5641'), jetty = new THREE.Group(); jetty.position.set(6.6, 0.55, 5.6); jetty.rotation.y = -0.72; scene.add(jetty);
  for (let i = 0; i < 17; i++) add(new THREE.BoxGeometry(0.26, 0.06, 1.05), wood, i * 0.3, 0, 0, jetty);
  for (let i = 0; i < 10; i++) add(new THREE.CylinderGeometry(0.06, 0.07, 1.7), wood, (i >> 1) * 1.2, -0.45, i % 2 - 0.5, jetty);
  const boat = new THREE.Group(); boat.position.set(9.5, 0.06, 9.9); boat.rotation.y = -0.6; scene.add(boat);
  const hull = new THREE.SphereGeometry(1, 20, 8, 0, PI * 2, PI / 2, PI / 2); hull.scale(1.25, 0.42, 0.5);
  add(hull, mat('#2f5a66', { side: THREE.DoubleSide, flatShading: false }), 0, 0.26, 0, boat);
  for (const x of [-0.45, 0.35]) add(new THREE.BoxGeometry(0.2, 0.05, 0.84), wood, x, 0.18, 0, boat);

  // Pines bent by the wind, gulls, and hills across the water.
  for (const [x, z, s] of [[5.6, -2.2, 1], [6.5, -1.1, 0.75], [4.7, -3.2, 1.2], [0.6, -4.4, 0.95], [-0.7, -5, 0.7], [-6.2, 1.3, 0.8]]) {
    const tree = new THREE.Group(); tree.position.set(x, ground(x, z) - 0.1, z); tree.rotation.z = -0.13; tree.scale.setScalar(s); scene.add(tree);
    add(new THREE.CylinderGeometry(0.07, 0.1, 0.8), wood, 0, 0.4, 0, tree);
    for (let i = 0; i < 4; i++) add(new THREE.ConeGeometry(0.72 - i * 0.15, 0.85, 7), mat(i % 2 ? '#33533f' : '#2b4838'), 0, 0.85 + i * 0.46, 0, tree).rotation.y = i;
  }
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.14, 0, 0, -0.14, 0.6, 0.05, -0.05, 0.6, 0.05, 0.04, 0.6, 0.05, -0.12, 1.15, -0.04, -0.3], 3)); wing.computeVertexNormals();
  const gulls = Array.from({ length: 6 }, (_, i) => {
    const g = new THREE.Group(); g.scale.setScalar(0.7); scene.add(g);
    for (const side of [1, -1]) add(wing, mat('#f3efe6', { side: THREE.DoubleSide }), 0, 0, 0, g).scale.x = side;
    return Object.assign(g, { r: 5 + i * 1.7, h: 9 + (i * 2.3) % 4, a: i * 1.9, v: 0.16 + (i % 3) * 0.03 });
  });
  const hills = [[-330, -360, 210, 30], [20, -600, 300, 46], [330, -300, 190, 26], [420, 60, 150, 20]].map(([x, z, w, h], n) => {
    const s = new THREE.Shape().moveTo(-w, 0);
    for (let t = 0; t < 1; t += 0.025) s.lineTo(lerp(-w, w, t), h * sin(t * PI) ** 1.3 * (0.72 + 0.2 * sin(t * 9 + n * 2) + 0.1 * sin(t * 23 + n)));
    const m = add(new THREE.ShapeGeometry(s.lineTo(w, 0)), light('#000', { fog: false }), x, -0.5, z); m.lookAt(0, 0, 0); m.castShadow = false; return m;
  });

  // The lamp: two cones of lit air, and a glow that always faces us.
  const soft = document.createElement('canvas'), pen = soft.getContext('2d'); soft.width = soft.height = 128;
  const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 10; i++) fade.addColorStop(i / 10, \`rgb(255 255 255 / \${(1 - i / 10) ** 3.2})\`);
  pen.fillStyle = fade; pen.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(soft), halo = (size, y, z, to) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: '#ffc37a', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    s.scale.setScalar(size); s.position.set(0, y, z); to.add(s); return s;
  };
  const glow = halo(7, 8.2, 0, tower), warm = halo(3.2, 0.7, 1.15, house), beams = new THREE.Group(); beams.position.y = 8.2; tower.add(beams);
  const air = shader(\`varying vec3 at, n, eye;
  void main() { at = position; n = normalMatrix * normal; vec4 m = modelViewMatrix * vec4(position, 1.); eye = -m.xyz; gl_Position = projectionMatrix * m; }\`, \`varying vec3 n, eye;
  void main() {
    float lit = pow(abs(dot(normalize(n), normalize(eye))), 1.6) * pow(1. - at.x / 62., 2.2);
    gl_FragColor = vec4(vec3(1., .83, .58) * lit * (.06 + .3 * night), 1.);\`, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const turn of [0, PI]) add(new THREE.CylinderGeometry(0.2, 4.2, 62, 96, 1, true).rotateZ(PI / 2).translate(31, 0, 0), air, 0, 0, 0, beams).rotation.y = turn;
  tower.updateWorldMatrix(true, false); u.lamp.value.set(0, 8.2, 0).applyMatrix4(tower.matrixWorld);

  const day = new THREE.DirectionalLight(), fill = new THREE.HemisphereLight(); scene.add(day, fill);
  day.castShadow = true; day.shadow.mapSize.setScalar(2048); day.shadow.bias = -0.0006; day.shadow.normalBias = 0.03;
  Object.assign(day.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, far: 60 });
  const setHour = (t) => {
    const from = min(floor(t * 2), 1), down = step(t, 0.35, 0.95);
    for (const name in HOURS) u[name].value.set(HOURS[name][from]).lerp(new THREE.Color(HOURS[name][from + 1]), t * 2 - from);
    u.night.value = step(t, 0.25, 0.95); scene.fog.color.copy(u.horizon.value).lerp(u.zenith.value, 0.35);
    // The low sun goes down on the left, and the moon takes over on the right.
    day.color.set('#ffb27a').lerp(new THREE.Color('#a9cbe0'), down); day.intensity = lerp(4.4, 1.2, down) * (1 - 0.7 * sin(down * PI));
    day.position.set(lerp(-24, 17, down), lerp(10, 15, down), lerp(-3, -6, down));
    fill.color.copy(u.zenith.value).lerp(u.horizon.value, 0.45); fill.groundColor.copy(u.deep.value); fill.intensity = lerp(5, 6, t);
    hearth.intensity = lerp(1, 7, t); glow.material.opacity = lerp(0.55, 1, t); warm.material.opacity = lerp(0.12, 0.5, t);
    hills.forEach((h, i) => h.material.color.copy(u.horizon.value).lerp(u.zenith.value, 0.55 + (i % 2) * 0.14));
    const m = 19 * 60 + 40 + Math.round(t * 150), time = \`\${floor(m / 60)}:\${String(m % 60).padStart(2, '0')}\`;
    $('clock').textContent = time; $('hour').setAttribute('aria-valuetext', time);
  };

  const look = new OrbitControls(camera, renderer.domElement); look.target.set(0.8, 3.7, 0);
  Object.assign(look, { enablePan: false, minPolarAngle: 0.9, maxPolarAngle: 1.55, minDistance: 14, maxDistance: 110, enableDamping: !still.matches, autoRotate: !still.matches, autoRotateSpeed: 0.28 });
  look.addEventListener('start', () => { look.autoRotate = false; });
  const size = () => {
    renderer.setPixelRatio(min(devicePixelRatio, 1.75)); renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  };
  size(); camera.position.set(17.5, 3.2, 29.5).multiplyScalar(max(1, 1.22 / camera.aspect)).setY(5);
  addEventListener('resize', () => { size(); if (still.matches) draw(); });

  let clock = 40, last = performance.now();
  const draw = () => {
    const now = performance.now(), dt = min((now - last) / 1000, 0.05); last = now; if (!still.matches) clock += dt;
    u.time.value = clock; beams.rotation.y = clock * 0.42; u.beam.value.set(cos(beams.rotation.y), -sin(beams.rotation.y));
    boat.position.y = 0.06 + sin(clock * 1.1) * 0.05; boat.rotation.x = sin(clock * 0.9) * 0.05; boat.rotation.z = sin(clock * 0.7) * 0.03;
    for (const g of gulls) {
      const t = clock * g.v + g.a, flap = 0.15 + 0.4 * sin(clock * 5 + g.a * 3) * step(sin(clock * 0.5 + g.a), -0.2, 0.4);
      g.position.set(-2 + cos(t) * g.r, g.h + sin(t * 2.3) * 0.7, -1 + sin(t) * g.r); g.rotation.set(0, -t, 0.35);
      g.children[0].rotation.z = flap; g.children[1].rotation.z = -flap;
    }
    look.update(); renderer.render(scene, camera);
  };
  const turn = { ArrowLeft: [-0.09, 1], ArrowRight: [0.09, 1], '+': [0, 0.93], '=': [0, 0.93], '-': [0, 1.075] };
  addEventListener('keydown', (e) => {
    const t = turn[e.key]; if (!t || e.target === $('hour')) return;
    e.preventDefault(); look.autoRotate = false; camera.position.sub(look.target).applyAxisAngle(camera.up, t[0]).multiplyScalar(t[1]).add(look.target);
    if (still.matches) draw();
  });
  $('hour').addEventListener('input', (e) => { setHour(e.target.valueAsNumber); if (still.matches) draw(); });
  setHour($('hour').valueAsNumber);
  if (still.matches) { look.addEventListener('change', () => renderer.render(scene, camera)); draw(); } else renderer.setAnimationLoop(draw);
}

try { build(); } catch {
  $('still').hidden = false; for (const part of document.querySelectorAll('canvas, form, header p')) part.hidden = true;
}
</script>
</body>
</html>`;
