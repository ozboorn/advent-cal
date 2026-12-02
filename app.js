import * as THREE from 'three';
import { RoomEnvironment } from './vendor/addons/RoomEnvironment.js';
import { TOKENS, buildToken } from './tokens.js';
import { RES as GHOST_RES, traceOutline } from './outline.js';

const BOOK_URL = 'https://i.cal.com/alina/quick-chat';
const YEAR = 2026, MONTH = 11; // December, 0-based
const STORE = 'advent-of-time-2026';
const TAU = Math.PI * 2;
const params = new URLSearchParams(location.search);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);

// ---------------------------------------------------------------- dates
function nyToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}
const now = nyToday();
let todayDay = now.y === YEAR && now.m === 12 ? now.d : null;
if (params.has('day')) todayDay = Math.max(1, Math.min(31, Number(params.get('day')) || 1));
let unlocked;
if (params.has('preview')) unlocked = 24;
else if (todayDay != null) unlocked = Math.min(todayDay, 24);
else unlocked = now.y > YEAR ? 24 : 0;

const dateOf = (d) => new Date(YEAR, MONTH, d);
const wk = (d) => dateOf(d).toLocaleDateString('en-US', { weekday: 'short' });
const ord = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
const pad = (n) => String(n).padStart(2, '0');
// quick chats are weekdays only, so weekend pieces link to the month instead of a dead day
const isWeekend = (d) => [0, 6].includes(dateOf(d).getDay());
const bookLink = (d) => `${BOOK_URL}?overlayCalendar=true&month=${YEAR}-12${isWeekend(d) ? '' : `&date=${YEAR}-12-${pad(d)}`}`;
const bookLabel = (d) => (isWeekend(d) ? 'Book a quick chat' : `Book a chat on ${wk(d)} ${ord(d)}`);
const ARROW = '<svg class="i" viewBox="0 0 24 24"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg>';
const CHECK = '<svg class="i" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';
const LOCK = '<svg class="i" viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const GIFT = '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>';
const SPEAKER = '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/>';
const SOUND_ON = `<svg class="i" viewBox="0 0 24 24">${SPEAKER}<path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>`;
const SOUND_OFF = `<svg class="i" viewBox="0 0 24 24">${SPEAKER}<line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></svg>`;

// ---------------------------------------------------------------- state
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && Array.isArray(s.opened)) return { opened: new Set(s.opened), collected: new Set(s.collected || []), muted: !!s.muted };
  } catch { /* fresh start */ }
  return { opened: new Set(), collected: new Set(), muted: false };
}
const state = load();
const save = () => localStorage.setItem(STORE, JSON.stringify({ opened: [...state.opened], collected: [...state.collected], muted: state.muted }));
if (params.has('reset')) { state.opened.clear(); state.collected.clear(); save(); }

// ---------------------------------------------------------------- sound
const SFX = {
  open: 'sfx/door-open.mp4', close: 'sfx/door-close.mp4', collect: 'sfx/collect.mp4', // synthesised: tools/synth-sfx.py
  twinkle: 'sfx/star-twinkle.mp4', snap: 'sfx/magnet-snap.mp4', nope: 'sfx/nope-wobble.mp4',
  ding: 'sfx/reward-ding.mp4', clink: 'sfx/ice-clink.mp4', tap: 'sfx/tap-wood.mp4',
};
const audio = {};
for (const [k, src] of Object.entries(SFX)) { const a = new Audio(src); a.preload = 'auto'; audio[k] = a; }
function play(name, vol = 0.5, rate = 1) {
  if (state.muted || !audio[name]) return;
  const a = audio[name].cloneNode();
  a.volume = vol; a.playbackRate = rate; a.preservesPitch = false;
  a.play().catch(() => {});
}
const sndBtn = $('#snd');
const paintSound = () => { sndBtn.innerHTML = state.muted ? SOUND_OFF : SOUND_ON; sndBtn.setAttribute('aria-pressed', String(!state.muted)); sndBtn.title = state.muted ? 'Sound off' : 'Sound on'; };
sndBtn.addEventListener('click', () => { state.muted = !state.muted; save(); paintSound(); play('tap', 0.4); });
paintSound();

// ---------------------------------------------------------------- three
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.autoClear = false;
// The canvas covers the whole page, not the screen, so it scrolls with the content. A fixed
// canvas only catches up once a frame, so on phones the pieces drifted off their slots mid-swipe.
let VW = 0, VH = 0, CW = 0, CH = 0;
const content = $('.wrap');
function resize() {
  VW = document.documentElement.clientWidth; VH = window.innerHeight;
  const h = Math.max(VH, Math.ceil(content.getBoundingClientRect().bottom + scrollY));
  if (VW === CW && h === CH) return;
  CW = VW; CH = h;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2, 8000 / CH)); // stay under GPU size limits
  renderer.setSize(CW, CH);
}
resize();
addEventListener('resize', resize);
new ResizeObserver(resize).observe(content);

// a dark photo studio with a few soft boxes: gives silver its contrast
function studio() {
  const s = new THREE.Scene();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 24), new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
  walls.material.color.setScalar(0.11);
  s.add(walls);
  const panel = (w, h, pos, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.material.color.setScalar(k);
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(9, 4, [0, 8, 2], 4.0); // overhead box
  panel(2.2, 10, [-7.5, 1, 3], 3.0); // key strip, left
  panel(1.6, 10, [7.5, 0.5, -1.5], 2.2); // strip, right
  panel(12, 1.4, [0, -2.5, 8], 1.1); // low bounce card
  panel(6, 3, [3, 3.5, -8], 1.8); // back rim
  panel(14, 7, [0, 1.5, 9.5], 0.75); // big soft front fill behind the camera
  panel(3, 5, [4.5, 2, 7], 1.6); // front-right box
  panel(3, 3, [-5, -3, -6], 0.6);
  return s;
}
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(params.has('room') ? new RoomEnvironment(renderer) : studio(), 0.03).texture;
const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(-2.5, 3.5, 4); scene.add(key);
const rim = new THREE.DirectionalLight(0xe4ecff, 1.3); rim.position.set(3, 1.5, -3); scene.add(rim);
const holder = new THREE.Group(); scene.add(holder);
const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
const LOOK = new THREE.Vector3(0, 0, 0);

// glitter: per-cell flake normals + twinkling glints, on a polished silver base
const glitter = { uTime: { value: 0 }, uGlitter: { value: 40 }, uSpark: { value: 1 } };
const silver = new THREE.MeshPhysicalMaterial({
  color: 0xd9dde3, metalness: 1, roughness: 0.16, clearcoat: 0.35, clearcoatRoughness: 0.05,
  envMapIntensity: 1.0, side: THREE.DoubleSide,
});
silver.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, glitter);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = transformed;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vObjPos;
uniform float uTime; uniform float uGlitter; uniform float uSpark;
uniform mat3 normalMatrix;
float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 gCell = floor(mat3(0.80, -0.36, 0.48, 0.52, 0.80, -0.30, -0.28, 0.48, 0.83) * vObjPos * uGlitter);
float gH = gHash(gCell);
float gFlake = step(0.8, gH);
vec3 gRnd = normalize(vec3(gHash(gCell + 11.3), gHash(gCell + 27.1), gHash(gCell + 53.7)) * 2.0 - 1.0);
normal = normalize(normal + normalize(normalMatrix * gRnd) * 0.16 * gFlake);`)
    .replace('#include <opaque_fragment>', `
vec3 gV = normalize(vViewPosition);
vec3 gR = reflect(-gV, normal);
float gTw = 0.5 + 0.5 * sin(uTime * (1.1 + gH * 4.0) + gH * 80.0);
vec3 gFN = normalize(normal + normalize(normalMatrix * gRnd) * 0.9);
vec3 gR2 = reflect(-gV, gFN);
float gS = pow(max(dot(gR2, normalize(vec3(-0.45, 0.55, 0.7))), 0.0), 90.0) * gTw;
gS += pow(max(dot(gR2, normalize(vec3(0.55, 0.3, 0.78))), 0.0), 120.0) * (1.0 - gTw) * 0.8;
gS *= step(0.88, gH);
outgoingLight += vec3(1.0, 0.97, 0.93) * gS * 3.2 * uSpark;
#include <opaque_fragment>`);
};

// star-shaped glints that flash across the surface
const sparkU = { uTime: glitter.uTime, uSize: { value: 20 }, uBurst: { value: 0 } };
const sparkMat = new THREE.ShaderMaterial({
  uniforms: sparkU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    attribute float aPhase; attribute float aSpeed;
    uniform float uTime; uniform float uSize; uniform float uBurst;
    varying float vI;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      float facing = dot(n, normalize(-mv.xyz));
      float s = sin(uTime * aSpeed + aPhase);
      float flash = pow(max(s, 0.0), 28.0);
      float burst = uBurst * (0.55 + 0.45 * sin(aPhase * 3.0 + uTime * 9.0));
      vI = max(flash, burst) * smoothstep(0.0, 0.3, facing);
      gl_PointSize = uSize * (0.3 + 0.7 * vI);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying float vI;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float d = length(p);
      float rays = max(0.0, 1.0 - abs(p.x) * 10.0) * max(0.0, 1.0 - abs(p.y))
                 + max(0.0, 1.0 - abs(p.y) * 10.0) * max(0.0, 1.0 - abs(p.x));
      float core = exp(-d * d * 22.0);
      float v = (rays * 0.85 + core) * vI;
      if (v < 0.004) discard;
      gl_FragColor = vec4(vec3(1.0, 0.98, 0.94) * v, v);
    }`,
});

function sparkPoints(geo, n) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const P = g.attributes.position.array, N = g.attributes.normal.array;
  const tris = P.length / 9, cum = new Float32Array(tris);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let total = 0;
  for (let i = 0; i < tris; i++) {
    a.fromArray(P, i * 9); b.fromArray(P, i * 9 + 3); c.fromArray(P, i * 9 + 6);
    total += b.sub(a).cross(c.sub(a)).length() * 0.5; cum[i] = total;
  }
  const pos = [], nor = [], ph = [], sp = [];
  const p = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const r = Math.random() * total;
    let lo = 0, hi = tris - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    let u = Math.random(), v = Math.random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, o = lo * 9;
    p.set(P[o] * w + P[o + 3] * u + P[o + 6] * v, P[o + 1] * w + P[o + 4] * u + P[o + 7] * v, P[o + 2] * w + P[o + 5] * u + P[o + 8] * v);
    nn.set(N[o] * w + N[o + 3] * u + N[o + 6] * v, N[o + 1] * w + N[o + 4] * u + N[o + 7] * v, N[o + 2] * w + N[o + 5] * u + N[o + 8] * v).normalize();
    p.addScaledVector(nn, 0.012);
    pos.push(p.x, p.y, p.z); nor.push(nn.x, nn.y, nn.z);
    ph.push(Math.random() * TAU); sp.push(0.5 + Math.random() * 1.6);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
  out.setAttribute('aSpeed', new THREE.Float32BufferAttribute(sp, 1));
  return new THREE.Points(out, sparkMat);
}

const tokenCache = new Map();
function getToken(day) {
  let tok = tokenCache.get(day);
  if (tok) return tok;
  const built = buildToken(TOKENS[day - 1].key);
  const group = new THREE.Group(), spin = new THREE.Group();
  group.add(spin);
  spin.add(new THREE.Mesh(built.main, silver), sparkPoints(built.main, built.moving.length ? 12 : 18));
  const movers = built.moving.map((m) => {
    const pivot = new THREE.Group();
    pivot.position.copy(m.pivot);
    pivot.add(new THREE.Mesh(m.geo, silver), sparkPoints(m.geo, 6));
    spin.add(pivot);
    return { pivot, axis: m.axis, fn: m.fn };
  });
  tok = { group, spin, movers };
  tokenCache.set(day, tok);
  return tok;
}

// ---------------------------------------------------------------- views
// Every place a piece shows up (door cubby, detail stage, tray slot, the flight between)
// is a "view": one shared canvas renders each into its element's rect with a scissor.
const views = new Set();
let clockT = 0;
function addView(el, day, o = {}) {
  const v = {
    el, day, kind: o.kind || 'cubby', angle: o.angle ?? (day * 1.7) % TAU, speed: o.speed ?? 0.5,
    appear: o.appear ?? 1, appearAt: o.appearAt ?? 0, appearDur: o.appearDur ?? 0.8,
    burst: o.burst ?? 0, dist: o.dist ?? 4.9, hidden: false, vel: 0, dragging: false,
  };
  views.add(v);
  return v;
}
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function drawToken(day, rect, { angle, appear = 1, burst = 0, dist = 4.9, t, tilt = 0 }) {
  if (rect.width < 2 || rect.height < 2) return;
  // skip pieces more than a screen away (the margin covers a fast fling between frames)
  if (rect.bottom < -VH || rect.top > 2 * VH || rect.right < 0 || rect.left > VW) return;
  const tok = getToken(day);
  const a = easeOut(clamp(appear, 0, 1));
  if (a <= 0.001) return;
  holder.add(tok.group);
  tok.spin.rotation.y = angle;
  tok.group.rotation.x = tilt;
  tok.group.scale.setScalar(0.45 + 0.55 * a);
  tok.group.position.y = (1 - a) * -0.5 + Math.sin(t * 1.3 + day) * 0.035;
  for (const m of tok.movers) m.pivot.quaternion.setFromAxisAngle(m.axis, m.fn(t + day * 0.37));
  camera.aspect = rect.width / rect.height;
  camera.position.set(0, 0.55, dist);
  camera.lookAt(LOOK);
  camera.updateProjectionMatrix();
  const pxPerUnit = rect.height / (2 * dist * Math.tan(THREE.MathUtils.degToRad(14)));
  glitter.uGlitter.value = clamp(pxPerUnit / 1.7, 26, 80);
  glitter.uSpark.value = 0.6 + 0.4 * a;
  sparkU.uSize.value = rect.height * renderer.getPixelRatio() * 0.09;
  sparkU.uBurst.value = burst;
  const x = rect.left + scrollX, y = CH - (rect.bottom + scrollY); // page coordinates
  renderer.setViewport(x, y, rect.width, rect.height);
  renderer.setScissor(x, y, rect.width, rect.height);
  renderer.render(scene, camera);
  holder.remove(tok.group);
}

let flight = null;
const clockObj = new THREE.Clock();
function frame() {
  // animations run on wall-clock time so they finish on schedule even at low frame rates
  const raw = Math.min(clockObj.getDelta(), 0.25);
  clockT += raw;
  const dt = Math.min(raw, 0.06);
  const t = clockT;
  glitter.uTime.value = t;
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  const spinMul = reduceMotion ? 0.3 : 1;
  for (const v of views) {
    if (v.hidden || !v.el.isConnected) continue;
    if (v.appear < 1 && t >= v.appearAt) v.appear = Math.min(1, (t - v.appearAt) / v.appearDur);
    if (v.dragging) { /* angle set by pointer */ }
    else {
      v.vel += (v.speed - v.vel) * Math.min(1, dt * 1.6);
      v.angle += v.vel * dt * spinMul;
    }
    v.burst = Math.max(0, v.burst - raw * 0.9);
    drawToken(v.day, v.el.getBoundingClientRect(), { angle: v.angle, appear: v.appear, burst: v.burst, dist: v.dist, t });
  }
  if (flight) stepFlight(t);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- calendar grid
const grid = $('#grid');
const cells = {};
const cubbyViews = {};
const lead = dateOf(1).getDay(); // Tuesday -> 2
for (let i = 0; i < lead; i++) grid.appendChild(Object.assign(document.createElement('div'), { className: 'cell' }));
for (let d = 1; d <= 31; d++) {
  if (d > 24) {
    const c = document.createElement('div');
    c.className = 'cell plain'; c.textContent = d;
    grid.appendChild(c);
    continue;
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'cell door-cell';
  b.dataset.day = d;
  b.innerHTML = `<div class="cubby"></div><div class="door"><div class="door-front"><span class="n">${d}</span><span class="got">${CHECK}</span></div><div class="door-back"></div></div>`;
  b.addEventListener('click', () => openDoor(d));
  // trace the outline before a hover can crack the door open on an empty cubby
  b.addEventListener('pointerenter', () => { if (state.collected.has(d)) ensureGhost(d); });
  grid.appendChild(b);
  cells[d] = b;
}
// A collected door closes again. Reopening it ("peeking") shows a faint outline of
// the piece that was inside; it shuts again when anything else is selected.
let peek = null;
// straight on reads best for most; these show their shape better turned three-quarters
const GHOST_TURNED = new Set(['deskCalendar', 'snail', 'gift']);
const ghostAngle = (d) => (GHOST_TURNED.has(TOKENS[d - 1].key) ? 0.6 : 0);
function ensureGhost(d) {
  const cub = cells[d].querySelector('.cubby');
  if (cub.querySelector('.ghost')) return;
  const path = traceOutline(renderer, getToken(d), { angle: ghostAngle(d) });
  cub.insertAdjacentHTML('beforeend', `<svg class="ghost" viewBox="0 0 ${GHOST_RES} ${GHOST_RES}" aria-hidden="true"><path d="${path}"/></svg>`);
}
function paintCell(d) {
  const c = cells[d];
  const open = state.opened.has(d), got = state.collected.has(d), can = d <= unlocked;
  c.classList.toggle('is-open', (open && !got) || peek === d);
  c.classList.toggle('is-collected', got);
  c.classList.toggle('can-open', can);
  c.classList.toggle('is-locked', !can);
  c.classList.toggle('is-today', d === todayDay);
  c.setAttribute('aria-label', `December ${d}${d === todayDay ? ', today' : ''}${got ? ', collected' : open ? ', open' : can ? ', ready to open' : ', locked'}`);
}
for (let d = 1; d <= 24; d++) {
  paintCell(d);
  if (state.opened.has(d) && !state.collected.has(d)) cubbyViews[d] = addView(cells[d].querySelector('.cubby'), d, { kind: 'cubby', speed: 0.45, dist: 5.2 });
}
requestAnimationFrame(() => requestAnimationFrame(() => grid.classList.remove('no-anim')));

// ---------------------------------------------------------------- tray
const slotsEl = $('#slots');
const slots = {};
const trayViews = {};
for (let d = 1; d <= 24; d++) {
  const s = document.createElement('button');
  s.type = 'button';
  s.className = 'slot';
  s.innerHTML = `<span class="sn">${pad(d)}</span><span class="tag">${pad(d)}</span>`;
  s.setAttribute('aria-label', `Slot ${d}: ${TOKENS[d - 1].name}`);
  s.addEventListener('click', () => { if (state.collected.has(d)) { play('tap', 0.35); showPiece(d); } });
  slotsEl.appendChild(s);
  slots[d] = s;
  if (state.collected.has(d)) fillSlot(d, false);
}
function fillSlot(d, burst) {
  slots[d].classList.add('is-filled');
  slots[d].title = TOKENS[d - 1].name;
  trayViews[d] = addView(slots[d], d, { kind: 'tray', speed: 0.4, dist: 5.0, burst: burst ? 1.2 : 0 });
}
function paintCount() {
  const n = state.collected.size;
  $('#count').innerHTML = `<b>${n}</b> of 24 collected`;
  $('#barFill').style.width = `${(n / 24) * 100}%`;
  $('#tray').classList.toggle('is-complete', n === 24);
}
paintCount();

// ---------------------------------------------------------------- detail panel
const stage = $('#stage');
const featured = addView(stage, 1, { kind: 'stage', speed: 0.55, dist: 5.0 });
featured.hidden = true;
let selected = null;

function setSelected(d) {
  if (peek && peek !== d) { const p = peek; peek = null; paintCell(p); }
  for (const k in cells) cells[k].classList.toggle('is-selected', Number(k) === d);
  for (const k in slots) slots[k].classList.toggle('is-selected', Number(k) === d);
  selected = d;
}
function swap(el) { el.classList.remove('fade-swap'); void el.offsetWidth; el.classList.add('fade-swap'); }

function head(d, chip) {
  $('#dHead').innerHTML = d ? `${wk(d)} <span>${ord(d)}</span>` : 'Today';
  $('#dChip').textContent = chip;
}

function showPiece(d, { reveal = false } = {}) {
  const def = TOKENS[d - 1];
  const got = state.collected.has(d);
  setSelected(d);
  head(d, `Piece ${pad(d)} of 24`);
  $('#dName').textContent = def.name;
  $('#dLine').textContent = def.line;
  const acts = $('#dActions');
  acts.innerHTML = '';
  if (got) {
    acts.insertAdjacentHTML('beforeend', `<div class="owned">${CHECK}In your collection</div>`);
  } else {
    const btn = Object.assign(document.createElement('button'), { className: 'btn btn-primary', type: 'button', textContent: 'Collect piece' });
    btn.addEventListener('click', () => collect(d));
    acts.appendChild(btn);
  }
  acts.insertAdjacentHTML('beforeend', `<a class="btn btn-slot" href="${bookLink(d)}" target="_blank" rel="noopener"><span class="dot"></span>${bookLabel(d)}${ARROW}</a>`);
  swap($('#dBody'));
  stage.classList.add('has-piece');
  const changed = featured.day !== d || featured.hidden;
  featured.day = d;
  featured.hidden = false;
  if (changed) {
    featured.appear = 0;
    featured.appearAt = clockT + (reveal ? 0.42 : 0.02);
    featured.appearDur = reveal ? 0.9 : 0.55;
    featured.angle = -0.6;
    featured.vel = reveal ? 2.4 : 1.2;
    if (reveal) featured.burst = 1.1;
  }
}

function nextHint() {
  for (let d = 1; d <= unlocked; d++) if (!state.opened.has(d)) return { kind: 'waiting', d };
  for (let d = 1; d <= unlocked; d++) if (state.opened.has(d) && !state.collected.has(d)) return { kind: 'uncollected', d };
  if (unlocked < 24) return { kind: 'tomorrow', d: unlocked + 1 };
  return { kind: 'done' };
}

function showIdle(justCollected) {
  setSelected(null);
  featured.hidden = true;
  stage.classList.remove('has-piece');
  const h = nextHint();
  const ring = $('#stageRing');
  const acts = $('#dActions');
  acts.innerHTML = '';
  head(null, `${state.collected.size} of 24`);
  if (todayDay) $('#dHead').innerHTML = `${wk(todayDay)} <span>${ord(todayDay)}</span>`;
  const name = $('#dName'), line = $('#dLine');
  if (h.kind === 'waiting') {
    ring.innerHTML = `<span style="font-size:22px;color:#737373;font-weight:600">${h.d}</span>`;
    name.textContent = justCollected ? `${TOKENS[justCollected - 1].name}, collected.` : (h.d === todayDay ? 'Today’s door is ready.' : `Door ${h.d} is waiting.`);
    line.textContent = justCollected ? `Door ${h.d} is still waiting for you.` : 'Open it to reveal a silver piece.';
    const b = Object.assign(document.createElement('button'), { className: 'btn btn-primary', type: 'button', textContent: `Open door ${h.d}` });
    b.addEventListener('click', () => openDoor(h.d));
    acts.appendChild(b);
  } else if (h.kind === 'uncollected') {
    ring.innerHTML = GIFT;
    name.textContent = `${TOKENS[h.d - 1].name} is still out.`;
    line.textContent = `Door ${h.d} is open. Collect it before it gets dusty.`;
    const b = Object.assign(document.createElement('button'), { className: 'btn btn-primary', type: 'button', textContent: `Show door ${h.d}` });
    b.addEventListener('click', () => showPiece(h.d));
    acts.appendChild(b);
  } else if (h.kind === 'tomorrow') {
    ring.innerHTML = LOCK;
    name.textContent = justCollected ? `${TOKENS[justCollected - 1].name}, collected.` : 'You’re all caught up.';
    line.textContent = `Door ${h.d} opens ${wk(h.d)}, Dec ${h.d}. See you then.`;
  } else {
    ring.innerHTML = CHECK;
    name.textContent = 'The full set.';
    line.textContent = 'All 24 pieces collected. That calls for a quick chat.';
  }
  acts.insertAdjacentHTML('beforeend', `<a class="btn btn-slot" href="${BOOK_URL}?overlayCalendar=true" target="_blank" rel="noopener"><span class="dot"></span>Book a quick chat${ARROW}</a>`);
  swap($('#dBody'));
}

function showLocked(d) {
  setSelected(null);
  featured.hidden = true;
  stage.classList.remove('has-piece');
  $('#stageRing').innerHTML = LOCK;
  head(d, `Door ${pad(d)}`);
  const days = todayDay ? d - todayDay : null;
  $('#dName').textContent = `Door ${d} is still shut.`;
  $('#dLine').textContent = `Opens ${wk(d)}, Dec ${d}${days && days > 0 ? ` · ${days} day${days === 1 ? '' : 's'} to go` : ''}. Can’t wait? ${isWeekend(d) ? 'Book a quick chat.' : 'Book a chat that day.'}`;
  $('#dActions').innerHTML = `<a class="btn btn-slot" href="${bookLink(d)}" target="_blank" rel="noopener"><span class="dot"></span>${bookLabel(d)}${ARROW}</a>`;
  swap($('#dBody'));
}

// ---------------------------------------------------------------- actions
function openDoor(d) {
  if (flight) return;
  if (d > unlocked) {
    const c = cells[d];
    c.classList.remove('nudge'); void c.offsetWidth; c.classList.add('nudge');
    play('nope', 0.3);
    showLocked(d);
    return;
  }
  if (state.collected.has(d)) {
    if (peek === d) { play('close', 0.3); showIdle(); return; } // second click shuts it
    ensureGhost(d);
    play('open', 0.36);
    showPiece(d);
    peek = d;
    paintCell(d);
    return;
  }
  if (state.opened.has(d)) { play('tap', 0.35); showPiece(d); return; }
  state.opened.add(d);
  save();
  paintCell(d);
  play('open', 0.45);
  setTimeout(() => play('twinkle', 0.4), 420);
  cubbyViews[d] = addView(cells[d].querySelector('.cubby'), d, { kind: 'cubby', speed: 0.45, dist: 5.2, appear: 0, appearAt: clockT + 0.3, appearDur: 0.9, burst: 0 });
  setTimeout(() => { if (cubbyViews[d]) cubbyViews[d].burst = 1; }, 450);
  showPiece(d, { reveal: true });
  if (innerWidth < 760) setTimeout(() => $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' }), 700);
}

function collect(d) {
  if (flight || state.collected.has(d)) return;
  const slot = slots[d];
  const sr = slot.getBoundingClientRect();
  if (sr.top < 40 || sr.bottom > VH - 20) slot.scrollIntoView({ behavior: 'smooth', block: 'center' });
  flight = { day: d, start: clockT, dur: reduceMotion ? 0.5 : 1.15, angle: featured.angle, from: stage.getBoundingClientRect() };
  featured.hidden = true;
  $('#stageRing').innerHTML = '';
  stage.classList.remove('has-piece');
  $('#dActions').querySelectorAll('button').forEach((b) => (b.disabled = true));
  if (cubbyViews[d]) { views.delete(cubbyViews[d]); delete cubbyViews[d]; }
  state.collected.add(d);
  cells[d].classList.add('is-collected');
  ensureGhost(d);
  setTimeout(() => paintCell(d), 320); // the door swings shut over the empty cubby
  play('collect', 0.36);
}

function stepFlight(t) {
  const f = flight;
  const p = clamp((t - f.start) / f.dur, 0, 1);
  const e = easeInOut(p);
  const B = slots[f.day].getBoundingClientRect();
  // start from wherever the stage is now (it may scroll with the page)
  const A = stage.getBoundingClientRect();
  const lerp = (a, b) => a + (b - a) * e;
  const w = lerp(A.width, B.width), h = lerp(A.height, B.height);
  const cx = lerp(A.left + A.width / 2, B.left + B.width / 2);
  const cy = lerp(A.top + A.height / 2, B.top + B.height / 2) - Math.sin(Math.PI * e) * Math.min(120, VH * 0.12);
  const rect = { left: cx - w / 2, top: cy - h / 2, width: w, height: h, right: cx + w / 2, bottom: cy + h / 2 };
  drawToken(f.day, rect, { angle: f.angle + e * TAU * 1.5, appear: 1, burst: 0.25 * Math.sin(Math.PI * p), dist: 5.0, t });
  if (p >= 1) {
    flight = null;
    save();
    fillSlot(f.day, true);
    paintCell(f.day);
    paintCount();
    play('snap', 0.55);
    if (state.collected.size === 24) setTimeout(() => { play('clink', 0.6); play('ding', 0.35); }, 250);
    showIdle(f.day);
  }
}

$('#reset').addEventListener('click', () => {
  state.opened.clear(); state.collected.clear(); save();
  const u = new URL(location.href); u.searchParams.delete('reset');
  location.href = u.toString();
});

// drag to spin the featured piece
let lastX = 0, lastT = 0;
stage.addEventListener('pointerdown', (e) => {
  if (featured.hidden) return;
  featured.dragging = true; lastX = e.clientX; lastT = performance.now();
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  if (!featured.dragging) return;
  const dx = e.clientX - lastX, nowT = performance.now();
  featured.angle += dx * 0.012;
  featured.vel = (dx * 0.012) / Math.max(0.008, (nowT - lastT) / 1000);
  lastX = e.clientX; lastT = nowT;
});
const endDrag = () => { featured.dragging = false; featured.vel = clamp(featured.vel, -8, 8); };
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

// ---------------------------------------------------------------- start
const pending = [...state.opened].filter((d) => !state.collected.has(d)).sort((a, b) => b - a);
if (pending.length) showPiece(pending[0]);
else showIdle();

// contact sheet for checking every model: ?sheet
if (params.has('sheet')) {
  for (const v of views) v.hidden = true; // the page's own pieces would draw over the sheet
  document.documentElement.style.overflow = 'hidden'; scrollTo(0, 0);
  const sh = document.createElement('div');
  sh.className = 'sheet';
  document.body.appendChild(sh);
  if (params.get('cols')) sh.style.gridTemplateColumns = `repeat(${params.get('cols')}, 1fr)`;
  const only = params.get('only') ? params.get('only').split(',').map(Number) : null;
  TOKENS.forEach((tk, i) => {
    if (only && !only.includes(i + 1)) return;
    const c = document.createElement('div');
    c.innerHTML = `<span>${pad(i + 1)} ${tk.name}</span>`;
    sh.appendChild(c);
    if (params.has('ghosts')) { // &ghosts: the traced door outlines instead of the models
      const path = traceOutline(renderer, getToken(i + 1), { angle: params.has('angle') ? Number(params.get('angle')) : ghostAngle(i + 1) });
      c.insertAdjacentHTML('beforeend', `<svg class="ghost" viewBox="0 0 ${GHOST_RES} ${GHOST_RES}"><path d="${path}"/></svg>`);
      return;
    }
    addView(c, i + 1, { kind: 'sheet', speed: params.has('still') ? 0 : 0.4, angle: Number(params.get('angle') || 0.5), dist: 4.8 });
  });
}

// warm the cache for pieces on screen first, the rest when idle
const warm = [...Object.keys(cubbyViews), ...Object.keys(trayViews)].map(Number);
warm.forEach(getToken);
let wi = 1;
const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 60));
(function warmRest(dl) {
  while (wi <= 24 && dl.timeRemaining() > 4) getToken(wi++);
  if (wi <= 24) idle(warmRest);
})({ timeRemaining: () => 0 });
requestAnimationFrame(frame);

if (params.has('debug')) window.__advent = { renderer, views, scene, getToken, THREE };
