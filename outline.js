// Turns a piece into a flat SVG outline: render its silhouette offscreen, then trace
// the coverage mask with marching squares. Holes (gear spokes, the watch bow) come out
// as their own loops, so the path is drawn with an even-odd fill.
import * as THREE from 'three';

export const RES = 256;
let rt = null;
const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
const scn = new THREE.Scene();
scn.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });

// Framed like the door cubby (same lens and distance) so the outline sits where the piece sat.
export function traceOutline(renderer, tok, { angle = 0, dist = 5.2, pose = 0 } = {}) {
  if (!rt) rt = new THREE.WebGLRenderTarget(RES, RES, { samples: 4 });
  const { group, spin, movers } = tok;
  const parent = group.parent;
  group.position.set(0, 0, 0);
  group.rotation.set(0, 0, 0);
  group.scale.setScalar(1);
  spin.rotation.y = angle;
  for (const m of movers) m.pivot.quaternion.setFromAxisAngle(m.axis, m.fn(pose));
  const sparkles = [];
  group.traverse((o) => { if (o.isPoints && o.visible) { o.visible = false; sparkles.push(o); } });
  scn.add(group);
  cam.position.set(0, 0, dist);
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();

  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scn, cam);
  const px = new Uint8Array(RES * RES * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, RES, RES, px);
  renderer.setRenderTarget(prev);

  scn.remove(group);
  if (parent) parent.add(group);
  for (const o of sparkles) o.visible = true;
  return tracePath(px);
}

function tracePath(px, iso = 0.5) {
  // coverage field with a 1px empty border so every contour closes; rows top-down
  const W = RES + 2, H = RES + 2;
  const f = new Float32Array(W * H);
  for (let y = 0; y < RES; y++) {
    const src = (RES - 1 - y) * RES; // readPixels rows run bottom-up
    for (let x = 0; x < RES; x++) f[(y + 1) * W + x + 1] = px[(src + x) * 4 + 3] / 255;
  }
  const at = (x, y) => f[y * W + x];
  const pts = new Map();
  const hp = (x, y) => { // crossing on the edge (x,y)-(x+1,y)
    const k = y * W + x;
    if (!pts.has(k)) { const a = at(x, y), b = at(x + 1, y); pts.set(k, [x + (iso - a) / (b - a), y]); }
    return k;
  };
  const vp = (x, y) => { // crossing on the edge (x,y)-(x,y+1)
    const k = W * H + y * W + x;
    if (!pts.has(k)) { const a = at(x, y), b = at(x, y + 1); pts.set(k, [x, y + (iso - a) / (b - a)]); }
    return k;
  };

  const segs = [];
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const c = ((tl > iso) << 3) | ((tr > iso) << 2) | ((br > iso) << 1) | (bl > iso);
      if (c === 0 || c === 15) continue;
      const T = () => hp(x, y), Bo = () => hp(x, y + 1), L = () => vp(x, y), R = () => vp(x + 1, y);
      switch (c) {
        case 1: case 14: segs.push([L(), Bo()]); break;
        case 2: case 13: segs.push([Bo(), R()]); break;
        case 3: case 12: segs.push([L(), R()]); break;
        case 4: case 11: segs.push([T(), R()]); break;
        case 6: case 9: segs.push([T(), Bo()]); break;
        case 7: case 8: segs.push([L(), T()]); break;
        default: { // saddles: 5 = tr+bl inside, 10 = tl+br inside; the centre decides which pair joins
          const mid = (tl + tr + br + bl) / 4 > iso;
          if ((c === 5) === mid) segs.push([L(), T()], [Bo(), R()]);
          else segs.push([T(), R()], [L(), Bo()]);
        }
      }
    }
  }

  // every crossing is shared by exactly two segments: walk them into closed loops
  const adj = new Map();
  segs.forEach(([a, b], i) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(i);
    adj.get(b).push(i);
  });
  const used = new Uint8Array(segs.length);
  let d = '';
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const start = segs[i][0];
    let cur = segs[i][1];
    const loop = [pts.get(start)];
    while (cur !== start) {
      loop.push(pts.get(cur));
      const next = adj.get(cur).find((j) => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      cur = segs[next][0] === cur ? segs[next][1] : segs[next][0];
    }
    if (loop.length < 4 || Math.abs(area(loop)) < 10) continue; // specks
    const s = simplifyLoop(loop, 0.35);
    // field index 1 is pixel 0, whose centre is at 0.5
    d += 'M' + s.map(([x, y]) => `${(x - 0.5).toFixed(1)} ${(y - 0.5).toFixed(1)}`).join('L') + 'Z';
  }
  return d;
}

function area(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return a / 2;
}

function simplify(p, eps) { // Douglas-Peucker on an open run
  if (p.length < 3) return p;
  const [ax, ay] = p[0], [bx, by] = p[p.length - 1];
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  let max = -1, idx = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const dist = Math.abs((p[i][0] - ax) * dy - (p[i][1] - ay) * dx) / len;
    if (dist > max) { max = dist; idx = i; }
  }
  if (max <= eps) return [p[0], p[p.length - 1]];
  return simplify(p.slice(0, idx + 1), eps).slice(0, -1).concat(simplify(p.slice(idx), eps));
}

function simplifyLoop(loop, eps) {
  // split the ring at the point farthest from its start, simplify both halves
  const [x0, y0] = loop[0];
  let far = 0, best = -1;
  loop.forEach(([x, y], i) => { const q = (x - x0) ** 2 + (y - y0) ** 2; if (q > best) { best = q; far = i; } });
  const a = simplify(loop.slice(0, far + 1), eps);
  const b = simplify(loop.slice(far).concat([loop[0]]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}
