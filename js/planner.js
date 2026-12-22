// Finds a way out by playing: a random tree of "grab it and pull somewhere" moves, each made
// with the same drive() the player's hand uses. Pose is that of the moving piece; others stay put.
import { drive, resolve, query, apart, qAngle, qSlerp, qNorm, qMul, qExp, LEGAL, DIAMETER } from './engine.js';

export const rng = seed => () => {
  seed = seed + 0x6D2B79F5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
export const randQ = r => {
  const a = r(), b = r() * 6.2832, c = r() * 6.2832, s = Math.sqrt(1 - a), t = Math.sqrt(a);
  return [s * Math.sin(b), s * Math.cos(b), t * Math.sin(c), t * Math.cos(c)];
};
const TURN = 0.8;           // how much a radian counts against a unit of distance

export const isOut = (b, others) => others.every(o => apart(b, o));

export function plan(body, others, { seed = 1, budgetMs = 20000, maxNodes = 40000, range = 2.6 } = {}) {
  const r = rng(seed), t0 = Date.now();
  const P = new Float64Array((maxNodes + 1) * 7), parent = [-1], trace = [null];
  const c = others.reduce((s, o) => s.map((v, k) => v + o.p[k] / others.length), [0, 0, 0]);
  const put = (i, p, q) => { P[i * 7] = p[0]; P[i * 7 + 1] = p[1]; P[i * 7 + 2] = p[2]; for (let k = 0; k < 4; k++) P[i * 7 + 3 + k] = q[k]; };
  const start = { p: body.p, q: body.q };
  put(0, body.p, body.q);
  let n = 1, tries = 0;
  const tired = new Uint16Array(maxNodes + 1);
  while (n < maxNodes && Date.now() - t0 < budgetMs) {
    tries++;
    let i, tp, tq;
    if (r() < 0.7) {                                   // stretch the nearest known pose towards a random one
      tp = [0, 1, 2].map(k => c[k] + (r() * 2 - 1) * range); tq = randQ(r);
      let bestD = Infinity; i = 0;
      for (let k = 0, o = 0; k < n; k++, o += 7) {
        const x = P[o] - tp[0], y = P[o + 1] - tp[1], z = P[o + 2] - tp[2];
        const dot = P[o + 3] * tq[0] + P[o + 4] * tq[1] + P[o + 5] * tq[2] + P[o + 6] * tq[3];
        const d = x * x + y * y + z * z + 8 * TURN * TURN * (1 - Math.abs(dot)) + tired[k] * 0.02;
        if (d < bestD) { bestD = d; i = k; }
      }
    } else {                                           // or tug a known pose in a random direction
      i = r() < 0.5 ? (r() * n) | 0 : Math.max(0, n - 1 - ((r() * 60) | 0));
      const o = i * 7, u = randQ(r), v = randQ(r), m = r() < 0.3 ? 0 : 1.2, w = r() < 0.3 ? 0 : 1.2;
      tp = [P[o] + u[0] * m, P[o + 1] + u[1] * m, P[o + 2] + u[2] * m];
      tq = qNorm(qMul(qExp(v[0] * w, v[1] * w, v[2] * w), [P[o + 3], P[o + 4], P[o + 5], P[o + 6]]));
    }
    const o = i * 7, p0 = [P[o], P[o + 1], P[o + 2]], q0 = [P[o + 3], P[o + 4], P[o + 5], P[o + 6]];
    body.setPose(p0, q0);
    const steps = [];
    drive(body, others, tp, tq, { grip: r() < 0.6 ? 'loose' : 'firm', maxSteps: 14, onCommit: (p, q) => steps.push([...p, ...q]) });
    const net = Math.hypot(body.p[0] - p0[0], body.p[1] - p0[1], body.p[2] - p0[2]) + TURN * qAngle(q0, body.q);
    if (net < 0.05) { tired[i]++; continue; }
    tired[i]++;
    put(n, body.p, body.q); parent.push(i); trace.push(steps);
    if (isOut(body, others)) {
      const path = [];
      for (let k = n; k > 0; k = parent[k]) path.unshift(...trace[k]);
      path.unshift([...start.p, ...start.q]);
      body.setPose(start.p, start.q);
      return { ok: true, path, nodes: n, tries, ms: Date.now() - t0 };
    }
    n++;
  }
  body.setPose(start.p, start.q);
  return { ok: false, nodes: n, tries, ms: Date.now() - t0 };
}

const lerp = (a, b, t) => [[0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t), qSlerp(a.slice(3), b.slice(3), t)];
const span = (body, a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) + body.shape.reach * qAngle(a.slice(3), b.slice(3));

/** Is the straight move a -> b legal all the way? Checked every `step` units of travel. */
export function clear(body, others, a, b, step = 0.02, legal = LEGAL) {
  const n = Math.ceil(span(body, a, b) / step);
  for (let i = 1; i <= n; i++) {
    body.setPose(...lerp(a, b, i / n));
    if (query(body, others, DIAMETER) < legal) return false;
  }
  return true;
}

/** Sliding round a bend, the straight line between two steps can clip the metal: add poses there. */
function follow(body, others, path) {
  const out = [path[0]];
  const add = (a, b, depth) => {
    if (depth && !clear(body, others, a, b, 0.02)) {
      body.setPose(...lerp(a, b, 0.5));
      if (resolve(body, others)) {
        const m = [...body.p, ...body.q];
        add(a, m, depth - 1); add(m, b, depth - 1);
        return;
      }
    }
    out.push(b);
  };
  for (let i = 1; i < path.length; i++) add(path[i - 1], path[i], 6);
  return out;
}

/** Shortens a path, then keeps only the poses you cannot skip. */
export function tidy(body, others, path, { seed = 7, budgetMs = 8000 } = {}) {
  const r = rng(seed), t0 = Date.now();
  path = follow(body, others, path);
  while (Date.now() - t0 < budgetMs && path.length > 3) {
    const i = (r() * (path.length - 2)) | 0, j = Math.min(path.length - 1, i + 2 + ((r() * r() * path.length) | 0));
    if (j - i < 2) continue;
    if (!clear(body, others, path[i], path[j])) continue;
    const n = Math.max(1, Math.ceil(span(body, path[i], path[j]) / 0.15)), mid = [];
    for (let k = 1; k < n; k++) { const [p, q] = lerp(path[i], path[j], k / n); mid.push([...p, ...q]); }
    let old = 0;
    for (let k = i; k < j; k++) old += span(body, path[k], path[k + 1]);
    if (span(body, path[i], path[j]) < old - 1e-3) path.splice(i + 1, j - i - 1, ...mid);
  }
  const keys = [path[0]];
  for (let i = 0; i < path.length - 1;) {
    let j = Math.min(path.length - 1, i + 24);
    while (j > i + 1 && !clear(body, others, path[i], path[j])) j--;
    keys.push(path[j]); i = j;
  }
  return keys;
}
export const pathLength = (body, path) => path.slice(1).reduce((s, b, i) => s + span(body, path[i], b), 0);
