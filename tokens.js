// 24 silver "game piece" tokens, all about time. Built from three.js primitives,
// merged per part, normalised to the same size. Each token = { main, moving[] }.
import * as THREE from 'three';
import { RoundedBoxGeometry } from './vendor/addons/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from './vendor/addons/BufferGeometryUtils.js';

const { Vector2: V2, Vector3: V3 } = THREE;
const TAU = Math.PI * 2;
const PI = Math.PI;

// ---------- primitive helpers ----------
function xf(g, { p = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) {
  const sc = Array.isArray(s) ? s : [s, s, s];
  const m = new THREE.Matrix4().compose(
    new V3(...p),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'XYZ')),
    new V3(...sc)
  );
  g.applyMatrix4(m);
  return g;
}
const crease = (g, a = 0.6) => toCreasedNormals(g, a);
const cyl = (rt, rb, h, o, seg = 64) => xf(new THREE.CylinderGeometry(rt, rb, h, seg, 1), o);
const sph = (r, o, w = 36, h = 24) => xf(new THREE.SphereGeometry(r, w, h), o);
const tor = (R, r, o, arc = TAU, ts = 96, rs = 18) => xf(new THREE.TorusGeometry(R, r, rs, ts, arc), o);
const rbox = (w, h, d, rad, o) =>
  xf(new RoundedBoxGeometry(w, h, d, Math.min(w, h, d) > 0.12 ? 3 : 2, Math.min(rad, Math.min(w, h, d) / 2 - 1e-4)), o);
const lathe = (pts, o, seg = 72) =>
  xf(new THREE.LatheGeometry(pts.map(([x, y]) => new V2(Math.max(x, 0.0001), y)), seg), o);
// smooth lathe: profile is a spline through control points
function slathe(ctrl, o, n = 48, seg = 72) {
  const c = new THREE.SplineCurve(ctrl.map(([x, y]) => new V2(x, y)));
  return lathe(c.getPoints(n).map((v) => [v.x, v.y]), o, seg);
}
function ext(shape, depth, bevel, o, curveSegments = 40) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments,
  });
  g.translate(0, 0, -depth / 2);
  return xf(crease(g, 0.7), o);
}
// a disc with rounded edges, lathed around Y (use r:[PI/2,0,0] to face +z)
function diskProfile(r, h, b, steps = 6) {
  const pts = [[0, -h / 2]];
  for (let i = 0; i <= steps; i++) {
    const a = -PI / 2 + (i / steps) * (PI / 2);
    pts.push([r - b + b * Math.cos(a), -h / 2 + b + b * Math.sin(a)]);
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (PI / 2);
    pts.push([r - b + b * Math.cos(a), h / 2 - b + b * Math.sin(a)]);
  }
  pts.push([0, h / 2]);
  return pts;
}
const disk = (r, h, b, o, seg = 72) => lathe(diskProfile(r, h, b), o, seg);
const FACE = [PI / 2, 0, 0]; // lathe-up -> faces +z

// variable-radius tube along a curve
function vtube(points, rFn, o, tsegs = 80, rsegs = 20) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new V3(...p)));
  const frames = curve.computeFrenetFrames(tsegs, false);
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= tsegs; i++) {
    const t = i / tsegs, P = curve.getPointAt(t), N = frames.normals[i], B = frames.binormals[i], r = rFn(t);
    for (let j = 0; j <= rsegs; j++) {
      const v = (j / rsegs) * TAU, c = -Math.cos(v), s = Math.sin(v);
      const nx = c * N.x + s * B.x, ny = c * N.y + s * B.y, nz = c * N.z + s * B.z;
      pos.push(P.x + r * nx, P.y + r * ny, P.z + r * nz);
      nor.push(nx, ny, nz);
    }
  }
  for (let j = 1; j <= tsegs; j++)
    for (let i = 1; i <= rsegs; i++) {
      const a = (rsegs + 1) * (j - 1) + (i - 1), b = (rsegs + 1) * j + (i - 1), c = (rsegs + 1) * j + i, d = (rsegs + 1) * (j - 1) + i;
      idx.push(a, b, d, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.ends = [curve.getPointAt(0), curve.getPointAt(1)];
  return xf(g, o);
}

function merge(list) {
  const clean = list.flat().filter(Boolean).map((g) => {
    let h = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(h.attributes)) if (k !== 'position' && k !== 'normal') h.deleteAttribute(k);
    if (!h.attributes.normal) h.computeVertexNormals();
    return h;
  });
  return mergeGeometries(clean, false);
}

// clock-face bits, built facing +z at z (front surface)
function ticks(n, R, z, { w = 0.04, h = 0.12, d = 0.04, major = 0, mw = 0.06, mh = 0.18 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, isMaj = major && i % major === 0;
    const ww = isMaj ? mw : w, hh = isMaj ? mh : h;
    out.push(rbox(ww, hh, d, Math.min(ww, d) * 0.45, { p: [Math.sin(a) * R, Math.cos(a) * R, z], r: [0, 0, -a] }));
  }
  return out;
}
function dots(n, R, z, r = 0.035) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    out.push(sph(r, { p: [Math.sin(a) * R, Math.cos(a) * R, z], s: [1, 1, 0.6] }, 16, 12));
  }
  return out;
}
// hand pointing at angle a (radians, clockwise from 12), length L, from centre (cx,cy)
function hand(L, w, a, z, cx = 0, cy = 0, d = 0.035) {
  const off = L / 2 - w * 0.6;
  return rbox(w, L, d, w * 0.45, { p: [cx + Math.sin(a) * off, cy + Math.cos(a) * off, z], r: [0, 0, -a] });
}
function clockFace(R, z, { cx = 0, cy = 0, tickN = 12, tickMajor = 3, hourA = -1.05, minA = 0.75, scale = 1 } = {}) {
  const s = scale;
  const t = ticks(tickN, R * 0.78, z, { w: 0.05 * s, h: 0.11 * s, d: 0.04 * s, major: tickMajor, mw: 0.07 * s, mh: 0.17 * s });
  t.forEach((g) => g.translate(cx, cy, 0));
  return [
    ...t,
    hand(R * 0.55, 0.075 * s, hourA, z + 0.01 * s, cx, cy, 0.04 * s),
    hand(R * 0.78, 0.055 * s, minA, z + 0.03 * s, cx, cy, 0.04 * s),
    sph(0.07 * s, { p: [cx, cy, z + 0.03 * s], s: [1, 1, 0.6] }, 20, 14),
  ];
}

// gear outline
function gearShape(teeth, rOut, rRoot, hole, spokes = 0) {
  const s = new THREE.Shape();
  const step = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts = [
      [a - step * 0.5, rRoot], [a - step * 0.22, rRoot], [a - step * 0.14, rOut],
      [a + step * 0.14, rOut], [a + step * 0.22, rRoot],
    ];
    pts.forEach(([ang, r], k) => {
      const x = Math.cos(ang) * r, y = Math.sin(ang) * r;
      if (i === 0 && k === 0) s.moveTo(x, y); else s.lineTo(x, y);
    });
  }
  s.closePath();
  const h = new THREE.Path(); h.absarc(0, 0, hole, 0, TAU, true); s.holes.push(h);
  if (spokes) {
    const r1 = hole + 0.12, r2 = rRoot - 0.12, gap = 0.16;
    for (let i = 0; i < spokes; i++) {
      const a0 = (i / spokes) * TAU, a1 = ((i + 1) / spokes) * TAU;
      const p = new THREE.Path();
      const g1 = gap / r1, g2 = gap / r2;
      p.moveTo(Math.cos(a0 + g1) * r1, Math.sin(a0 + g1) * r1);
      p.absarc(0, 0, r2, a0 + g2, a1 - g2, false);
      p.absarc(0, 0, r1, a1 - g1, a0 + g1, true);
      s.holes.push(p);
    }
  }
  return s;
}

// ---------- the pieces ----------
const B = {};

B.hourglass = () => {
  const g = [];
  for (const y of [-1, 1]) {
    g.push(disk(0.8, 0.16, 0.06, { p: [0, y * 1.0, 0] }));
    g.push(disk(0.7, 0.1, 0.035, { p: [0, y * 0.89, 0] }));
  }
  g.push(slathe([[0.52, -0.86], [0.6, -0.68], [0.55, -0.42], [0.32, -0.18], [0.1, -0.04], [0.085, 0], [0.1, 0.04], [0.32, 0.18], [0.55, 0.42], [0.6, 0.68], [0.52, 0.86]], {}, 80));
  for (let i = 0; i < 3; i++) {
    const a = PI / 2 + (i * TAU) / 3, x = Math.cos(a) * 0.7, z = Math.sin(a) * 0.7;
    g.push(cyl(0.055, 0.055, 1.78, { p: [x, 0, z] }, 20));
    for (const y of [-0.45, 0, 0.45]) g.push(sph(y === 0 ? 0.1 : 0.08, { p: [x, y, z] }, 20, 14));
  }
  return { main: merge(g) };
};

B.pocketWatch = () => {
  const g = [
    disk(0.85, 0.32, 0.13, { r: FACE }),
    tor(0.79, 0.075, { p: [0, 0, 0.15] }),
    disk(0.74, 0.06, 0.02, { r: FACE, p: [0, 0, 0.14] }),
    ...clockFace(0.74, 0.19, { hourA: -1.2, minA: 1.9 }),
    cyl(0.07, 0.07, 0.18, { p: [0, 0.92, 0] }, 24),
    cyl(0.13, 0.13, 0.15, { p: [0, 1.06, 0] }, 22),
    sph(0.13, { p: [0, 1.13, 0], s: [1, 0.35, 1] }, 22, 12),
    tor(0.21, 0.05, { p: [0, 1.36, 0] }),
  ];
  // chain
  const curve = new THREE.CatmullRomCurve3([new V3(0.17, 1.5, 0), new V3(0.6, 1.58, 0.04), new V3(0.98, 1.3, 0.06), new V3(1.12, 0.82, 0.02)]);
  const n = 13;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), P = curve.getPointAt(t), T = curve.getTangentAt(t).normalize();
    let up = new V3(0, 0, 1), side = new V3().crossVectors(T, up).normalize();
    up = new V3().crossVectors(side, T).normalize();
    if (i % 2) [up, side] = [side, up];
    const link = tor(0.07, 0.022, {}, TAU, 32, 10);
    link.scale(1.45, 1, 1);
    link.applyMatrix4(new THREE.Matrix4().makeBasis(T, up, side).setPosition(P));
    g.push(link);
  }
  const end = curve.getPointAt(1);
  g.push(cyl(0.035, 0.035, 0.34, { p: [end.x, end.y - 0.08, end.z], r: [0, 0, PI / 2] }, 16));
  g.push(sph(0.05, { p: [end.x - 0.17, end.y - 0.08, end.z] }, 16, 12), sph(0.05, { p: [end.x + 0.17, end.y - 0.08, end.z] }, 16, 12));
  return { main: merge(g) };
};

B.alarmClock = () => {
  const g = [
    disk(0.78, 0.48, 0.15, { r: FACE }),
    tor(0.73, 0.065, { p: [0, 0, 0.23] }),
    disk(0.68, 0.05, 0.02, { r: FACE, p: [0, 0, 0.22] }),
    ...dots(12, 0.55, 0.255, 0.045),
    hand(0.36, 0.08, -0.55, 0.27), hand(0.52, 0.055, 0.95, 0.29),
    sph(0.07, { p: [0, 0, 0.3], s: [1, 1, 0.6] }),
  ];
  for (const sgn of [-1, 1]) {
    const tilt = -sgn * 0.55;
    g.push(slathe([[0.33, -0.02], [0.35, 0], [0.33, 0.08], [0.27, 0.24], [0.14, 0.34], [0.0001, 0.36]], { p: [sgn * 0.5, 0.82, -0.02], r: [0, 0, tilt] }, 32));
    g.push(sph(0.05, { p: [sgn * 0.5 - Math.sin(tilt) * 0.38, 0.82 + Math.cos(tilt) * 0.38, -0.02] }, 16, 12));
    g.push(cyl(0.04, 0.04, 0.28, { p: [sgn * 0.38, 0.68, -0.02], r: [0, 0, tilt] }, 16));
    g.push(cyl(0.05, 0.03, 0.34, { p: [sgn * 0.47, -0.82, 0], r: [0, 0, sgn * 0.5] }, 20));
    g.push(sph(0.075, { p: [sgn * 0.56, -0.98, 0] }, 20, 14));
  }
  g.push(cyl(0.03, 0.03, 0.3, { p: [0, 0.9, -0.02] }, 12), sph(0.075, { p: [0, 1.06, -0.02] }, 20, 14));
  g.push(tor(0.46, 0.045, { p: [0, 0.78, -0.2] }, PI, 64, 14));
  return { main: merge(g) };
};

B.sundial = () => {
  const g = [
    disk(0.66, 0.14, 0.045, { p: [0, -0.95, 0] }),
    slathe([[0.48, -0.88], [0.42, -0.8], [0.26, -0.7], [0.19, -0.48], [0.16, -0.2], [0.22, 0.0], [0.3, 0.14], [0.18, 0.26], [0.16, 0.33], [0.33, 0.4], [0.34, 0.43]], {}, 60),
    disk(0.98, 0.1, 0.035, { p: [0, 0.47, 0] }),
    tor(0.93, 0.03, { p: [0, 0.525, 0], r: [PI / 2, 0, 0] }),
  ];
  for (let i = 0; i <= 12; i++) {
    const a = -PI / 2 + (i * PI) / 12;
    g.push(rbox(0.03, 0.025, 0.42, 0.012, { p: [Math.sin(a) * 0.56, 0.53, Math.cos(a) * 0.56], r: [0, a, 0] }));
    g.push(sph(0.04, { p: [Math.sin(a) * 0.84, 0.535, Math.cos(a) * 0.84] }, 14, 10));
  }
  const s = new THREE.Shape();
  s.moveTo(-0.2, 0); s.lineTo(0.78, 0); s.lineTo(0.78, 0.12);
  s.quadraticCurveTo(0.7, 0.62, 0.58, 0.64); s.lineTo(-0.2, 0.02); s.closePath();
  const hole = new THREE.Path(); hole.absarc(0.52, 0.22, 0.1, 0, TAU, true); s.holes.push(hole);
  g.push(ext(s, 0.06, 0.02, { p: [0, 0.52, 0], r: [0, PI / 2, 0] }));
  return { main: merge(g) };
};

B.stopwatch = () => {
  const g = [
    disk(0.82, 0.36, 0.14, { r: FACE }),
    tor(0.78, 0.075, { p: [0, 0, 0.17] }),
    disk(0.71, 0.05, 0.02, { r: FACE, p: [0, 0, 0.17] }),
    ...ticks(60, 0.62, 0.2, { w: 0.022, h: 0.07, d: 0.03, major: 5, mw: 0.045, mh: 0.15 }),
    tor(0.15, 0.022, { p: [0, -0.3, 0.205] }),
    hand(0.14, 0.035, 2.2, 0.21, 0, -0.3, 0.03),
    cyl(0.08, 0.08, 0.2, { p: [0, 0.92, 0] }, 24),
    cyl(0.16, 0.16, 0.16, { p: [0, 1.06, 0] }, 28),
    sph(0.15, { p: [0, 1.14, 0], s: [1, 0.4, 1] }, 24, 12),
    tor(0.24, 0.055, { p: [0, 1.4, 0], r: [0, PI / 2, 0] }),
  ];
  for (const sgn of [-1, 1]) {
    const a = sgn * 0.75, cx = Math.sin(a), cy = Math.cos(a);
    g.push(cyl(0.06, 0.06, 0.18, { p: [cx * 0.88, cy * 0.88, 0], r: [0, 0, -a] }, 20));
    g.push(cyl(0.1, 0.1, 0.09, { p: [cx * 1.0, cy * 1.0, 0], r: [0, 0, -a] }, 24));
  }
  const handGeo = merge([
    rbox(0.04, 0.72, 0.03, 0.015, { p: [0, 0.22, 0] }),
    sph(0.075, { s: [1, 1, 0.5] }, 20, 12),
  ]);
  return { main: merge(g), moving: [{ geo: handGeo, pivot: [0, 0, 0.235], axis: [0, 0, 1], fn: (t) => -(Math.floor(t * 2) + Math.min(1, ((t * 2) % 1) * 5)) * (TAU / 60) }] };
};

B.wristwatch = () => {
  const g = [];
  const R = 0.8, N = 26;
  for (let i = 0; i < N; i++) {
    const phi = 0.42 + (i / (N - 1)) * (TAU - 0.84);
    const p = [0, Math.sin(phi) * R, Math.cos(phi) * R];
    const wide = i % 2 === 0;
    g.push(rbox(wide ? 0.56 : 0.5, 0.09, 0.15, 0.035, { p, r: [PI / 2 - phi, 0, 0] }));
    if (!wide) g.push(rbox(0.2, 0.11, 0.13, 0.04, { p, r: [PI / 2 - phi, 0, 0] }));
  }
  g.push(
    disk(0.43, 0.24, 0.08, { r: FACE, p: [0, 0, 0.84] }),
    tor(0.4, 0.045, { p: [0, 0, 0.96] }),
    disk(0.37, 0.03, 0.012, { r: FACE, p: [0, 0, 0.95] }),
    ...ticks(12, 0.29, 0.975, { w: 0.03, h: 0.07, d: 0.025, major: 3, mw: 0.045, mh: 0.1 }),
    hand(0.2, 0.045, -0.9, 0.985, 0, 0, 0.02), hand(0.29, 0.032, 1.25, 0.995, 0, 0, 0.02),
    sph(0.04, { p: [0, 0, 1.0], s: [1, 1, 0.5] }, 16, 10),
    cyl(0.055, 0.055, 0.12, { p: [0.47, 0, 0.84], r: [0, 0, PI / 2] }, 20),
  );
  for (const sx of [-1, 1]) for (const sy of [-1, 1])
    g.push(rbox(0.1, 0.2, 0.12, 0.04, { p: [sx * 0.2, sy * 0.4, 0.8], r: [sy * 0.35, 0, 0] }));
  return { main: merge(g) };
};

B.metronome = () => {
  const lean = Math.atan(0.365 / 1.75);
  const g = [
    crease(cyl(0.26, 0.78, 1.75, { p: [0, -0.05, 0], r: [0, PI / 4, 0] }, 4), 0.5),
    rbox(1.3, 0.16, 1.3, 0.05, { p: [0, -0.99, 0] }),
    crease(cyl(0.0001, 0.3, 0.26, { p: [0, 0.95, 0], r: [0, PI / 4, 0] }, 4), 0.5),
    sph(0.06, { p: [0, 1.1, 0] }, 16, 12),
  ];
  const hw = (y) => 0.55 - ((y + 0.925) / 1.75) * 0.365;
  g.push(rbox(0.3, 1.2, 0.03, 0.012, { p: [0, 0.05, hw(0.05) + 0.005], r: [-lean, 0, 0] }));
  for (let i = 0; i < 9; i++) {
    const y = -0.4 + i * 0.12;
    g.push(rbox(i % 2 ? 0.08 : 0.14, 0.022, 0.02, 0.008, { p: [0, y, hw(y) + 0.026], r: [-lean, 0, 0] }));
  }
  const pivotY = -0.52, pz = hw(pivotY) + 0.09;
  g.push(sph(0.07, { p: [0, pivotY, pz - 0.02] }, 18, 12));
  const arm = merge([
    rbox(0.045, 1.25, 0.03, 0.015, { p: [0, 0.6, 0] }),
    rbox(0.22, 0.17, 0.1, 0.04, { p: [0, 0.82, 0.02] }),
    sph(0.04, { p: [0, 1.24, 0] }, 14, 10),
  ]);
  arm.applyMatrix4(new THREE.Matrix4().makeRotationX(-lean));
  const axis = new V3(0, Math.sin(lean), Math.cos(lean));
  return { main: merge(g), moving: [{ geo: arm, pivot: [0, pivotY, pz], axis: axis.toArray(), fn: (t) => 0.3 * Math.sin(t * 2.4) }] };
};

B.grandfather = () => {
  const g = [
    rbox(0.9, 0.22, 0.6, 0.05, { p: [0, -1.27, 0] }),
    rbox(0.8, 0.5, 0.52, 0.04, { p: [0, -0.92, 0] }),
    rbox(0.62, 1.1, 0.44, 0.03, { p: [0, -0.12, 0] }),
    rbox(0.8, 0.74, 0.54, 0.04, { p: [0, 0.8, 0] }),
    rbox(0.86, 0.06, 0.58, 0.025, { p: [0, 0.44, 0] }),
    rbox(0.86, 0.06, 0.58, 0.025, { p: [0, 1.17, 0] }),
  ];
  // window frame on waist
  g.push(rbox(0.42, 0.045, 0.05, 0.02, { p: [0, 0.32, 0.23] }), rbox(0.42, 0.045, 0.05, 0.02, { p: [0, -0.56, 0.23] }));
  g.push(rbox(0.045, 0.9, 0.05, 0.02, { p: [-0.19, -0.12, 0.23] }), rbox(0.045, 0.9, 0.05, 0.02, { p: [0.19, -0.12, 0.23] }));
  // base panel
  g.push(rbox(0.5, 0.28, 0.04, 0.02, { p: [0, -0.92, 0.26] }));
  // face
  g.push(disk(0.3, 0.05, 0.015, { r: FACE, p: [0, 0.8, 0.28] }), tor(0.3, 0.03, { p: [0, 0.8, 0.3] }));
  g.push(...clockFace(0.3, 0.31, { cy: 0.8, scale: 0.45, hourA: 0.35, minA: -1.0 }));
  for (const s of [-1, 1]) g.push(cyl(0.035, 0.035, 0.66, { p: [s * 0.35, 0.8, 0.27] }, 16));
  // arched crown
  const arch = new THREE.Shape(); arch.absarc(0, 0, 0.38, 0, PI, false); arch.closePath();
  g.push(ext(arch, 0.44, 0.025, { p: [0, 1.2, 0] }));
  for (const [x, y] of [[-0.36, 1.27], [0.36, 1.27], [0, 1.66]]) {
    g.push(cyl(0.03, 0.04, 0.08, { p: [x, y - 0.02, 0] }, 12), sph(0.06, { p: [x, y + 0.06, 0] }, 16, 12));
  }
  const pend = merge([
    rbox(0.022, 0.62, 0.02, 0.008, { p: [0, -0.31, 0] }),
    disk(0.11, 0.045, 0.015, { r: FACE, p: [0, -0.64, 0] }),
  ]);
  return { main: merge(g), moving: [{ geo: pend, pivot: [0, 0.26, 0.245], axis: [0, 0, 1], fn: (t) => 0.13 * Math.sin(t * 2.2) }] };
};

B.cuckoo = () => {
  const g = [rbox(1.0, 0.95, 0.42, 0.04, { p: [0, 0.1, 0] })];
  const pitch = 0.6;
  for (const s of [-1, 1]) {
    g.push(rbox(0.8, 0.07, 0.62, 0.03, { p: [s * 0.33, 0.8, 0], r: [0, 0, -s * pitch] }));
  }
  const gable = new THREE.Shape(); gable.moveTo(-0.5, 0); gable.lineTo(0.5, 0); gable.lineTo(0, 0.4); gable.closePath();
  g.push(ext(gable, 0.38, 0.01, { p: [0, 0.57, 0] }));
  const leaf = new THREE.Shape(); leaf.moveTo(0, -0.12); leaf.quadraticCurveTo(0.12, 0, 0, 0.16); leaf.quadraticCurveTo(-0.12, 0, 0, -0.12);
  g.push(ext(leaf, 0.05, 0.015, { p: [0, 1.13, 0] }));
  // bird + door
  g.push(rbox(0.17, 0.21, 0.04, 0.02, { p: [0, 0.75, 0.2] }));
  g.push(sph(0.075, { p: [0, 0.76, 0.27] }, 20, 14), cyl(0.0001, 0.03, 0.08, { p: [0, 0.76, 0.37], r: [PI / 2, 0, 0] }, 12));
  g.push(sph(0.05, { p: [0, 0.8, 0.22], s: [1, 0.7, 1.4] }, 16, 10));
  // face
  g.push(disk(0.3, 0.05, 0.015, { r: FACE, p: [0, 0.12, 0.22] }), tor(0.3, 0.03, { p: [0, 0.12, 0.24] }));
  g.push(...clockFace(0.3, 0.25, { cy: 0.12, scale: 0.45, tickN: 12, hourA: 1.4, minA: -0.4 }));
  // carved corners
  for (const s of [-1, 1]) g.push(sph(0.06, { p: [s * 0.44, -0.33, 0.2] }, 16, 10), sph(0.06, { p: [s * 0.44, 0.52, 0.2] }, 16, 10));
  // weights on chains
  for (const [x, yb] of [[-0.22, -1.22], [0.22, -1.02]]) {
    g.push(cyl(0.012, 0.012, -0.37 - (yb + 0.38), { p: [x, (-0.37 + yb + 0.38) / 2, 0] }, 8));
    g.push(slathe([[0.0001, yb], [0.06, yb + 0.03], [0.085, yb + 0.15], [0.075, yb + 0.29], [0.04, yb + 0.36], [0.0001, yb + 0.38]], {}, 28));
  }
  const pend = merge([
    rbox(0.022, 0.5, 0.02, 0.008, { p: [0, -0.25, 0] }),
    ext(leaf, 0.04, 0.012, { p: [0, -0.58, 0], r: [0, 0, PI], s: 1.15 }),
  ]);
  return { main: merge(g), moving: [{ geo: pend, pivot: [0, -0.36, 0.12], axis: [0, 0, 1], fn: (t) => 0.2 * Math.sin(t * 2.5) }] };
};

B.eggTimer = () => {
  const egg = [];
  const H = 0.7, W = 0.5, cy = 0.33;
  for (let i = 0; i <= 48; i++) {
    const u = -1 + (2 * i) / 48;
    egg.push([W * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.14 * u), cy + u * H]);
  }
  const rAt = (y) => { const u = (y - cy) / H; return W * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.14 * u); };
  const g = [
    lathe(egg, {}, 72),
    slathe([[0.0001, -1], [0.46, -1], [0.47, -0.96], [0.42, -0.92], [0.18, -0.86], [0.13, -0.72], [0.14, -0.56], [0.36, -0.46], [0.48, -0.28], [0.52, -0.12], [0.5, -0.08], [0.44, -0.07], [0.0001, -0.07]], {}, 60),
  ];
  const by = 0.36, rb = rAt(by);
  g.push(tor(rb + 0.005, 0.028, { p: [0, by, 0], r: [PI / 2, 0, 0] }));
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU, y = by + 0.1, r = rAt(y);
    const big = i % 6 === 0;
    g.push(rbox(0.03, big ? 0.13 : 0.07, 0.03, 0.012, { p: [Math.sin(a) * r, y + (big ? 0.03 : 0), Math.cos(a) * r], r: [0, a, 0] }));
  }
  const arrow = new THREE.Shape(); arrow.moveTo(-0.07, 0); arrow.lineTo(0.07, 0); arrow.lineTo(0, 0.1); arrow.closePath();
  g.push(ext(arrow, 0.03, 0.01, { p: [0, -0.2, 0.53] }));
  return { main: merge(g) };
};

B.candle = () => {
  const g = [
    slathe([[0.0001, -1], [0.6, -1], [0.67, -0.95], [0.69, -0.88], [0.6, -0.86], [0.26, -0.84], [0.22, -0.8], [0.24, -0.72], [0.27, -0.69], [0.21, -0.67]], {}, 72),
    tor(0.15, 0.04, { p: [0.8, -0.87, 0] }),
    cyl(0.2, 0.2, 1.3, { p: [0, -0.02, 0] }),
    slathe([[0.2, 0.63], [0.19, 0.665], [0.12, 0.675], [0.05, 0.645], [0.0001, 0.635]], {}, 64),
    cyl(0.014, 0.014, 0.1, { p: [0, 0.7, 0] }, 8),
  ];
  for (const y of [-0.42, -0.17, 0.08, 0.33]) g.push(tor(0.205, 0.014, { p: [0, y, 0], r: [PI / 2, 0, 0] }, TAU, 64, 8));
  for (const [a, y, l] of [[0.7, 0.5, 1], [2.6, 0.44, 1.4], [4.9, 0.53, 0.8], [3.8, 0.56, 0.6]]) {
    g.push(sph(0.05, { p: [Math.sin(a) * 0.2, y, Math.cos(a) * 0.2], s: [1, 2.2 * l, 1] }, 14, 10));
  }
  const flame = slathe([[0.0001, 0], [0.055, 0.04], [0.085, 0.13], [0.065, 0.24], [0.025, 0.33], [0.0001, 0.37]], {}, 32);
  return { main: merge(g), moving: [{ geo: flame, pivot: [0, 0.74, 0], axis: [0, 0, 1], fn: (t) => 0.07 * Math.sin(t * 6.3) + 0.04 * Math.sin(t * 9.7 + 1) }] };
};

B.deskCalendar = () => {
  const g = [];
  const fa = -Math.atan(0.36 / 1.25), ba = Math.atan(0.46 / 1.25);
  const frontM = new THREE.Matrix4().compose(new V3(0, 0.02, 0.18), new THREE.Quaternion().setFromEuler(new THREE.Euler(fa, 0, 0)), new V3(1, 1, 1));
  g.push(rbox(1.56, 1.3, 0.06, 0.03, { p: [0, 0.02, 0.18], r: [fa, 0, 0] }));
  g.push(rbox(1.56, 1.33, 0.06, 0.03, { p: [0, 0.02, -0.23], r: [ba, 0, 0] }));
  const page = [
    rbox(1.4, 0.24, 0.03, 0.03, { p: [0, 0.42, 0.04] }),
    rbox(0.16, 0.05, 0.02, 0.02, { p: [-0.45, 0.42, 0.065] }),
    rbox(0.5, 0.05, 0.02, 0.02, { p: [0.2, 0.42, 0.065] }),
  ];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) {
    const x = -0.54 + c * 0.18, y = 0.15 - r * 0.18;
    if (r === 1 && c === 3) page.push(disk(0.075, 0.06, 0.02, { r: FACE, p: [x, y, 0.05] }, 32));
    else page.push(rbox(0.13, 0.12, 0.025, 0.02, { p: [x, y, 0.04] }));
  }
  page.forEach((p) => p.applyMatrix4(frontM));
  g.push(...page);
  for (let i = 0; i < 6; i++) g.push(tor(0.1, 0.024, { p: [-0.55 + i * 0.22, 0.66, -0.02], r: [0, PI / 2, 0] }, TAU, 40, 10));
  return { main: merge(g) };
};

B.moon = () => {
  const c1 = new V2(0, 0), R1 = 1, c2 = new V2(0.44, 0.14), R2 = 0.84;
  const d = c1.distanceTo(c2), a = (R1 * R1 - R2 * R2 + d * d) / (2 * d), h = Math.sqrt(R1 * R1 - a * a);
  const ex = (c2.x - c1.x) / d, ey = (c2.y - c1.y) / d;
  const P2 = new V2(c1.x + a * ex, c1.y + a * ey);
  const U = new V2(P2.x - h * ey, P2.y + h * ex), L = new V2(P2.x + h * ey, P2.y - h * ex);
  if (U.y < L.y) { const t = U.clone(); U.copy(L); L.copy(t); }
  const ang = (p, c) => Math.atan2(p.y - c.y, p.x - c.x);
  const s = new THREE.Shape();
  s.moveTo(U.x, U.y);
  s.absarc(c1.x, c1.y, R1, ang(U, c1), ang(L, c1), false);
  s.absarc(c2.x, c2.y, R2, ang(L, c2), ang(U, c2), true);
  const g = [ext(s, 0.3, 0.09, {}, 96)];
  // sleepy face on the inner edge
  g.push(tor(0.085, 0.02, { p: [-0.5, 0.22, 0.23], r: [0, 0, PI] }, PI, 24, 8));
  g.push(sph(0.075, { p: [-0.36, 0.02, 0], s: [1.25, 1, 1.9] }, 16, 12));
  g.push(tor(0.11, 0.02, { p: [-0.5, -0.2, 0.22], r: [0, 0, PI + 0.3] }, PI * 0.8, 24, 8));
  // a little star tucked in the curve
  const st = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.075 : 0.18, an = PI / 2 + (i * PI) / 5;
    if (i) st.lineTo(Math.cos(an) * r, Math.sin(an) * r); else st.moveTo(Math.cos(an) * r, Math.sin(an) * r);
  }
  st.closePath();
  g.push(ext(st, 0.08, 0.025, { p: [0.3, 0.2, 0], r: [0, 0, 0.15] }));
  g.push(cyl(0.012, 0.012, 0.56, { p: [0.29, 0.64, 0] }, 8));
  return { main: merge(g) };
};

B.sunrise = () => {
  const half = new THREE.Shape(); half.absarc(0, 0, 0.62, 0, PI, false); half.closePath();
  const g = [
    rbox(2.0, 0.16, 0.5, 0.06, { p: [0, -0.6, 0] }),
    rbox(1.4, 0.09, 0.36, 0.035, { p: [0, -0.72, 0] }),
    rbox(0.8, 0.09, 0.26, 0.035, { p: [0, -0.8, 0] }),
    ext(half, 0.3, 0.06, { p: [0, -0.52, 0] }),
    tor(0.44, 0.025, { p: [0, -0.52, 0.2] }, PI, 48, 10),
  ];
  for (let i = 0; i < 7; i++) {
    const a = PI * (0.1 + (0.8 * i) / 6), len = i % 2 ? 0.3 : 0.44;
    const ray = new THREE.Shape(); ray.moveTo(-0.075, 0); ray.lineTo(0.075, 0); ray.lineTo(0, len); ray.closePath();
    g.push(ext(ray, 0.14, 0.03, { p: [Math.cos(a) * 0.7, -0.52 + Math.sin(a) * 0.7, 0], r: [0, 0, a - PI / 2] }));
  }
  return { main: merge(g) };
};

B.gears = () => {
  // same tooth module on both gears so they mesh while turning
  const m = 0.79 / 14, rpB = 14 * m, rpS = 9 * m, add = 0.07;
  const big = merge([ext(gearShape(14, rpB + add, rpB - add, 0.15, 5), 0.2, 0.03, {}, 24)]);
  const small = merge([ext(gearShape(9, rpS + add, rpS - add, 0.09, 0), 0.2, 0.03, {}, 24)]);
  const al = -0.608, cd = rpB + rpS;
  const sc = [Math.cos(al) * cd, Math.sin(al) * cd];
  const g = [
    cyl(0.14, 0.14, 0.4, { r: FACE }, 32), disk(0.2, 0.06, 0.02, { r: FACE, p: [0, 0, 0.2] }, 40),
    cyl(0.09, 0.09, 0.4, { r: FACE, p: [sc[0], sc[1], 0] }, 28), disk(0.13, 0.06, 0.02, { r: FACE, p: [sc[0], sc[1], 0.2] }, 32),
    rbox(0.16, cd + 0.3, 0.08, 0.05, { p: [sc[0] / 2, sc[1] / 2, -0.2], r: [0, 0, al - PI / 2] }),
  ];
  const w = 0.35, stepB = TAU / 14;
  return {
    main: merge(g),
    moving: [
      { geo: big, pivot: [0, 0, 0], axis: [0, 0, 1], fn: (t) => al - stepB / 2 + t * w },
      { geo: small, pivot: [sc[0], sc[1], 0], axis: [0, 0, 1], fn: (t) => al + PI - t * w * (14 / 9) },
    ],
  };
};

B.globe = () => {
  const C = [0, 0.12, 0], R = 0.72, tilt = -0.41; // 23.5° axial tilt
  const ax = new V3(-Math.sin(tilt), Math.cos(tilt), 0);
  // raised continents: soft blobs at rough lon/lat, roughed up with a little noise
  const BLOBS = [[-100, 45, 0.5], [-75, 60, 0.35], [-60, -15, 0.38], [-68, -38, 0.22], [-40, 72, 0.2], [15, 50, 0.3], [20, 5, 0.42], [28, -18, 0.28],
    [90, 48, 0.55], [60, 55, 0.4], [78, 20, 0.2], [108, 12, 0.18], [135, -25, 0.3], [140, 38, 0.12]];
  const centres = BLOBS.map(([lo, la, sz]) => {
    const a = (la * PI) / 180, b = (lo * PI) / 180;
    return [new V3(Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)), sz];
  });
  const sg = new THREE.SphereGeometry(R, 144, 96);
  sg.deleteAttribute('uv'); sg.deleteAttribute('normal');
  const sphere = mergeVertices(sg);
  const P = sphere.attributes.position, d = new V3();
  for (let i = 0; i < P.count; i++) {
    d.fromBufferAttribute(P, i).normalize();
    let v = 0;
    for (const [c, sz] of centres) { const an = Math.acos(Math.min(1, Math.max(-1, d.dot(c)))); v = Math.max(v, Math.exp(-(an * an) / (sz * sz))); }
    v += 0.09 * Math.sin(d.x * 9.1 + 1.3) * Math.sin(d.y * 7.7 + 0.4) * Math.sin(d.z * 8.3 + 2.1) + 0.05 * Math.sin(d.x * 17 + d.z * 13) * Math.sin(d.y * 19);
    const h = THREE.MathUtils.smoothstep(v, 0.42, 0.5) * 0.05;
    P.setXYZ(i, d.x * (R + h), d.y * (R + h), d.z * (R + h));
  }
  sphere.computeVertexNormals();
  // 24 meridians (one per time zone), equator and a few parallels; land sits on top of them
  const grid = [tor(R + 0.004, 0.011, { r: [PI / 2, 0, 0] }, TAU, 160, 8)];
  for (let k = 0; k < 12; k++) grid.push(tor(R + 0.004, 0.0065, { r: [0, (k * PI) / 12, 0] }, TAU, 128, 6));
  for (const lat of [-60, -30, 30, 60]) {
    const a = (lat * PI) / 180;
    grid.push(tor(R * Math.cos(a) + 0.004, 0.0065, { p: [0, R * Math.sin(a), 0], r: [PI / 2, 0, 0] }, TAU, 112, 6));
  }
  const ball = merge([sphere, ...grid]);
  ball.applyMatrix4(new THREE.Matrix4().makeRotationZ(tilt));
  const at = (k) => [C[0] + ax.x * k, C[1] + ax.y * k, C[2]];
  const g = [
    // half meridian ring, from the north pin round the back-left to below the globe
    tor(0.84, 0.034, { p: C, r: [0, 0, PI / 2 + tilt] }, 1.15 * PI, 128, 14),
    cyl(0.022, 0.022, 0.16, { p: at(0.79), r: [0, 0, tilt] }, 14),
    cyl(0.022, 0.022, 0.16, { p: at(-0.79), r: [0, 0, tilt] }, 14),
    sph(0.045, { p: at(0.885) }, 16, 12),
    disk(0.55, 0.1, 0.035, { p: [0, -1.02, 0] }),
    tor(0.46, 0.014, { p: [0, -0.965, 0], r: [PI / 2, 0, 0] }),
    slathe([[0.42, -0.97], [0.3, -0.935], [0.15, -0.89], [0.09, -0.82], [0.07, -0.77], [0.1, -0.745], [0.07, -0.72], [0.05, -0.68]], {}, 48),
  ];
  return { main: merge(g), moving: [{ geo: ball, pivot: C, axis: ax.toArray(), fn: (t) => t * 0.45 }] };
};

B.teapot = () => {
  const g = [
    slathe([[0.0001, -0.62], [0.42, -0.62], [0.52, -0.58], [0.68, -0.42], [0.76, -0.18], [0.74, 0.06], [0.62, 0.28], [0.44, 0.4], [0.35, 0.42]], {}, 80),
    slathe([[0.37, 0.4], [0.39, 0.44], [0.31, 0.52], [0.17, 0.57], [0.08, 0.585], [0.06, 0.62], [0.1, 0.68], [0.08, 0.75], [0.0001, 0.77]], {}, 64),
    tor(0.44, 0.04, { p: [0, -0.6, 0], r: [PI / 2, 0, 0] }),
    tor(0.36, 0.025, { p: [0, 0.42, 0], r: [PI / 2, 0, 0] }),
    vtube([[0.6, -0.22, 0], [0.88, -0.14, 0], [1.02, 0.12, 0], [1.2, 0.42, 0]], (t) => 0.15 - 0.09 * t),
    sph(0.065, { p: [1.2, 0.42, 0] }, 16, 12),
    vtube([[-0.6, 0.24, 0], [-0.98, 0.32, 0], [-1.1, 0.02, 0], [-0.96, -0.3, 0], [-0.68, -0.34, 0]], () => 0.065),
  ];
  return { main: merge(g) };
};

function ridgedCoin(r, h) {
  const g = new THREE.CylinderGeometry(r, r, h, 120, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), rr = Math.hypot(x, z);
    if (rr > r * 0.98) {
      const a = Math.atan2(z, x), k = Math.round(((a + PI) / TAU) * 120) % 2;
      const f = k ? 1.03 : 1;
      p.setX(i, x * f); p.setZ(i, z * f);
    }
  }
  g.computeVertexNormals();
  return crease(g, 0.45);
}

B.coins = () => {
  const g = [];
  const offs = [[0, 0], [0.04, -0.02], [-0.03, 0.03], [0.05, 0.01], [0.0, -0.03]];
  offs.forEach(([x, z], i) => {
    const c = ridgedCoin(0.62, 0.15); c.translate(x, -0.82 + i * 0.165, z); g.push(c);
  });
  g.push(tor(0.54, 0.02, { p: [0, -0.82 + 4 * 0.165 + 0.076, -0.03], r: [PI / 2, 0, 0] }));
  const coin = [
    ridgedCoin(0.6, 0.15).rotateX(PI / 2),
    tor(0.5, 0.025, { p: [0, 0, 0.075] }),
    ...dots(12, 0.4, 0.08, 0.03),
    hand(0.24, 0.06, -0.6, 0.085, 0, 0, 0.03), hand(0.34, 0.045, 0.9, 0.09, 0, 0, 0.03),
    sph(0.055, { p: [0, 0, 0.09], s: [1, 1, 0.5] }, 16, 10),
  ];
  const M = new THREE.Matrix4().compose(new V3(0.72, -0.4, 0.42), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, -0.55, 0.12)), new V3(1, 1, 1));
  coin.forEach((c) => c.applyMatrix4(M));
  g.push(...coin);
  return { main: merge(g) };
};

B.martini = () => {
  const g = [
    slathe([[0.0001, -1], [0.55, -1], [0.58, -0.975], [0.5, -0.955], [0.12, -0.91], [0.055, -0.86]], {}, 72),
    cyl(0.045, 0.055, 0.86, { p: [0, -0.46, 0] }, 24),
    lathe([[0.05, -0.08], [0.1, -0.04], [0.9, 0.62], [0.93, 0.655], [0.9, 0.68], [0.86, 0.665], [0.08, 0.02], [0.0001, 0.0]], {}, 96),
    lathe([[0.0001, 0.55], [0.72, 0.55], [0.74, 0.56], [0.0001, 0.56]], {}, 96),
    sph(0.14, { p: [0.1, 0.63, 0.1] }, 28, 20),
    cyl(0.016, 0.016, 0.8, { p: [0.31, 0.92, 0.07], r: [0, 0, -0.62] }, 10),
    sph(0.04, { p: [0.545, 1.245, 0.07] }, 14, 10),
  ];
  return { main: merge(g) };
};

B.bell = () => {
  const g = [
    lathe([[0.0001, 0.3], [0.32, 0.18], [0.44, -0.24], [0.58, -0.48], [0.66, -0.57], [0.74, -0.57], [0.73, -0.5], [0.64, -0.38], [0.48, -0.12], [0.39, 0.24], [0.35, 0.52], [0.28, 0.69], [0.16, 0.75], [0.0001, 0.76]], {}, 80),
    tor(0.7, 0.04, { p: [0, -0.52, 0], r: [PI / 2, 0, 0] }),
    tor(0.39, 0.025, { p: [0, 0.3, 0], r: [PI / 2, 0, 0] }),
    sph(0.13, { p: [0, -0.63, 0] }, 24, 18),
    cyl(0.03, 0.03, 0.5, { p: [0, -0.4, 0] }, 10),
    tor(0.15, 0.045, { p: [0, 0.92, 0] }),
  ];
  for (const s of [-1, 1]) {
    g.push(tor(0.17, 0.05, { p: [s * 0.22, 0.86, 0.15], r: [0.35, s * 0.25, s * 0.5], s: [1.3, 0.75, 0.6] }, TAU, 48, 12));
    g.push(rbox(0.13, 0.42, 0.04, 0.02, { p: [s * 0.16, 0.56, 0.38], r: [-0.25, 0, s * 0.35] }));
  }
  g.push(sph(0.085, { p: [0, 0.84, 0.2] }, 18, 12));
  return { main: merge(g) };
};

B.clockTower = () => {
  const g = [
    rbox(0.86, 0.2, 0.86, 0.04, { p: [0, -1.28, 0] }),
    rbox(0.62, 1.3, 0.62, 0.02, { p: [0, -0.53, 0] }),
    rbox(0.8, 0.72, 0.8, 0.03, { p: [0, 0.48, 0] }),
    rbox(0.92, 0.08, 0.92, 0.03, { p: [0, 0.1, 0] }),
    rbox(0.92, 0.08, 0.92, 0.03, { p: [0, 0.86, 0] }),
    rbox(0.6, 0.3, 0.6, 0.02, { p: [0, 1.05, 0] }),
    rbox(0.7, 0.05, 0.7, 0.02, { p: [0, 1.22, 0] }),
    crease(cyl(0.0001, 0.48, 0.8, { p: [0, 1.64, 0], r: [0, PI / 4, 0] }, 4), 0.5),
    cyl(0.015, 0.015, 0.22, { p: [0, 2.12, 0] }, 8),
    sph(0.045, { p: [0, 2.06, 0] }, 14, 10),
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.push(rbox(0.1, 1.3, 0.1, 0.02, { p: [sx * 0.31, -0.53, sz * 0.31] }));
  for (let k = 0; k < 4; k++) {
    const face = [
      disk(0.28, 0.04, 0.012, { r: FACE, p: [0, 0, 0] }),
      tor(0.28, 0.025, { p: [0, 0, 0.02] }),
      ...ticks(12, 0.22, 0.03, { w: 0.025, h: 0.05, d: 0.02, major: 3, mw: 0.04, mh: 0.08 }),
      hand(0.14, 0.035, -1.0 + k, 0.035, 0, 0, 0.02), hand(0.2, 0.025, 0.2 + k * 0.7, 0.045, 0, 0, 0.02),
    ];
    const M = new THREE.Matrix4().makeRotationY((k * PI) / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0.48, 0.405));
    face.forEach((f) => f.applyMatrix4(M));
    g.push(...face);
    const win = rbox(0.12, 0.2, 0.03, 0.05, { p: [0, 1.05, 0.3] });
    win.applyMatrix4(new THREE.Matrix4().makeRotationY((k * PI) / 2));
    g.push(win);
  }
  return { main: merge(g) };
};

B.snail = () => {
  const body = vtube(
    [[-1.0, -0.66, 0], [-0.4, -0.72, 0], [0.3, -0.7, 0], [0.8, -0.5, 0], [0.95, -0.16, 0]],
    (t) => 0.05 + 0.2 * Math.min(1, t / 0.55) * (t < 0.55 ? 1 : 1 - (t - 0.55) * 0.35),
    {}, 80, 22,
  );
  const g = [body, sph(0.2, { p: [0.95, -0.16, 0] }, 28, 20)];
  for (const z of [-0.08, 0.08]) {
    g.push(vtube([[0.98, -0.05, z * 0.6], [1.04, 0.16, z * 1.4], [1.1, 0.34, z * 2]], () => 0.028, {}, 20, 10));
    g.push(sph(0.065, { p: [1.1, 0.36, z * 2] }, 16, 12));
  }
  const k = 2.2, b = Math.log(k) / TAU, c = ((k - 1) / (k + 1)) * 1.04;
  const th0 = 0.0, th1 = 3.5 * PI, rho = (th) => 0.15 * Math.exp(b * th);
  const pts = [];
  for (let i = 0; i <= 120; i++) {
    const th = th0 + (i / 120) * (th1 - th0), r = rho(th);
    pts.push([-0.12 + r * Math.cos(th), 0.18 + r * Math.sin(th), 0]);
  }
  const shell = vtube(pts, (t) => c * rho(th0 + t * (th1 - th0)), {}, 160, 28);
  const endR = c * rho(th1);
  g.push(shell, sph(endR, { p: [pts[120][0], pts[120][1], 0] }, 32, 22), sph(c * rho(0) * 1.05, { p: [pts[0][0], pts[0][1], 0] }, 16, 12));
  return { main: merge(g) };
};

B.rocket = () => {
  const g = [
    slathe([[0.0001, -0.9], [0.3, -0.9], [0.38, -0.7], [0.42, -0.3], [0.42, 0.1], [0.38, 0.46], [0.28, 0.8], [0.14, 1.06], [0.0001, 1.2]], {}, 80),
    lathe([[0.0001, -1.0], [0.2, -1.04], [0.3, -1.17], [0.33, -1.16], [0.3, -1.12], [0.18, -0.96], [0.0001, -0.96]], {}, 48),
    tor(0.425, 0.028, { p: [0, -0.1, 0], r: [PI / 2, 0, 0] }),
    tor(0.33, 0.022, { p: [0, 0.68, 0], r: [PI / 2, 0, 0] }),
    tor(0.14, 0.035, { p: [0, 0.32, 0.405], r: [-0.08, 0, 0] }),
    disk(0.12, 0.05, 0.015, { r: [PI / 2 - 0.08, 0, 0], p: [0, 0.32, 0.395] }, 32),
  ];
  const fin = new THREE.Shape();
  fin.moveTo(0.34, -0.15); fin.quadraticCurveTo(0.7, -0.45, 0.74, -0.8); fin.lineTo(0.74, -1.08);
  fin.quadraticCurveTo(0.6, -0.95, 0.38, -0.86); fin.closePath();
  for (let i = 0; i < 3; i++) {
    const a = PI / 2 + (i * TAU) / 3;
    g.push(ext(fin, 0.07, 0.02, { r: [0, a, 0] }));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    g.push(sph(0.025, { p: [Math.sin(a) * 0.415, -0.25, Math.cos(a) * 0.415] }, 10, 8));
  }
  return { main: merge(g) };
};

B.gift = () => {
  const g = [
    rbox(1.2, 0.95, 1.2, 0.05, { p: [0, -0.4, 0] }),
    rbox(1.32, 0.26, 1.32, 0.06, { p: [0, 0.18, 0] }),
    rbox(0.2, 0.97, 1.23, 0.02, { p: [0, -0.4, 0] }),
    rbox(1.23, 0.97, 0.2, 0.02, { p: [0, -0.4, 0] }),
    rbox(0.2, 0.29, 1.35, 0.03, { p: [0, 0.18, 0] }),
    rbox(1.35, 0.29, 0.2, 0.03, { p: [0, 0.18, 0] }),
    sph(0.13, { p: [0, 0.38, 0], s: [1, 0.8, 1] }, 24, 16),
  ];
  for (const s of [-1, 1]) {
    g.push(tor(0.24, 0.07, { p: [s * 0.27, 0.5, 0], r: [0, 0, -s * 0.45], s: [1.2, 0.8, 0.55] }, TAU, 56, 14));
    g.push(rbox(0.15, 0.03, 0.42, 0.012, { p: [s * 0.13, 0.33, 0.3], r: [0.05, s * 0.4, 0] }));
  }
  // tag with a tiny clock
  const tag = new THREE.Shape();
  tag.moveTo(-0.16, -0.2); tag.lineTo(0.16, -0.2); tag.lineTo(0.16, 0.12); tag.lineTo(0, 0.22); tag.lineTo(-0.16, 0.12); tag.closePath();
  const th = new THREE.Path(); th.absarc(0, 0.12, 0.035, 0, TAU, true); tag.holes.push(th);
  const tagParts = [
    ext(tag, 0.03, 0.012, {}),
    tor(0.085, 0.014, { p: [0, -0.05, 0.03] }, TAU, 32, 8),
    hand(0.06, 0.02, -0.9, 0.035, 0, -0.05, 0.012), hand(0.075, 0.016, 0.3, 0.04, 0, -0.05, 0.012),
  ];
  const TM = new THREE.Matrix4().compose(new V3(0.36, -0.32, 0.64), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.18)), new V3(1, 1, 1));
  tagParts.forEach((t) => t.applyMatrix4(TM));
  g.push(...tagParts);
  g.push(vtube([[0.04, 0.34, 0.12], [0.2, 0.33, 0.55], [0.3, 0.2, 0.67], [0.33, -0.18, 0.645]], () => 0.012, {}, 40, 6));
  return { main: merge(g) };
};

// ---------- catalogue ----------
export const TOKENS = [
  { key: 'hourglass', name: 'Hourglass', line: 'Every grain counts.' },
  { key: 'pocketWatch', name: 'Pocket watch', line: 'Running fashionably on time.' },
  { key: 'alarmClock', name: 'Alarm clock', line: 'Five more minutes. Then let’s chat.' },
  { key: 'sundial', name: 'Sundial', line: 'The original solar-powered calendar.' },
  { key: 'stopwatch', name: 'Stopwatch', line: 'On your marks, get set, book.' },
  { key: 'wristwatch', name: 'Wristwatch', line: 'Always on hand.' },
  { key: 'metronome', name: 'Metronome', line: 'Find your tempo and keep it.' },
  { key: 'grandfather', name: 'Grandfather clock', line: 'Old soul, perfect timing.' },
  { key: 'cuckoo', name: 'Cuckoo clock', line: 'Cuckoo for good timing.' },
  { key: 'eggTimer', name: 'Egg timer', line: 'Three minutes. Soft-boiled.' },
  { key: 'candle', name: 'Candle clock', line: 'Burn the candle at one end only.' },
  { key: 'deskCalendar', name: 'Desk calendar', line: 'Your whole month, at a glance.' },
  { key: 'moon', name: 'Crescent moon', line: 'Out of office, over the moon.' },
  { key: 'sunrise', name: 'Sunrise', line: 'New day, new open slots.' },
  { key: 'gears', name: 'Clockwork', line: 'Everything clicks into place.' },
  { key: 'globe', name: 'Globe', line: 'Every time zone, one calendar.' },
  { key: 'teapot', name: 'Teapot', line: 'There is always time for tea.' },
  { key: 'coins', name: 'Coin stack', line: 'Time is money. Spend it well.' },
  { key: 'martini', name: 'Martini', line: 'Shaken, not double-booked.' },
  { key: 'bell', name: 'Bell', line: 'Saved by the bell.' },
  { key: 'clockTower', name: 'Clock tower', line: 'Somewhere, it’s five o’clock.' },
  { key: 'snail', name: 'Snail', line: 'Slow down. Good things take time.' },
  { key: 'rocket', name: 'Rocket', line: '3, 2, 1… holidays.' },
  { key: 'gift', name: 'The present', line: 'The only time that’s ever yours.' },
];

// build + normalise so every piece fits the same box
export function buildToken(key) {
  const raw = B[key]();
  const parts = [{ geo: raw.main, pivot: null }, ...(raw.moving || []).map((m) => ({ ...m, geo: m.geo }))];
  // moving parts are authored around their pivot: move them into place for the bbox
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geo.computeBoundingBox();
    const bb = p.geo.boundingBox.clone();
    if (p.pivot) bb.translate(new V3(...p.pivot));
    box.union(bb);
  }
  const size = box.getSize(new V3()), centre = box.getCenter(new V3());
  // fit the spinning footprint (x/z diagonal), not just the front view
  const scale = 1.9 / Math.max(size.y, size.x, Math.hypot(size.x, size.z) * 0.8);
  raw.main.translate(-centre.x, -centre.y, -centre.z).scale(scale, scale, scale);
  const moving = (raw.moving || []).map((m) => {
    m.geo.scale(scale, scale, scale);
    const pv = new V3(...m.pivot).sub(centre).multiplyScalar(scale);
    return { geo: m.geo, pivot: pv, axis: new V3(...m.axis).normalize(), fn: m.fn };
  });
  return { main: raw.main, moving };
}
