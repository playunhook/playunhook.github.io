// Rigid-wire physics. Shared, unchanged, by the browser game and the Node solver,
// so "the solver got it out" means "a player can get it out".
//
// A piece is a polyline swept by a sphere (a chain of capsules). Two pieces are legal
// when their centrelines stay at least one wire diameter apart.
//
// The no-tunnelling rule: a committed pose always has clearance >= DIAMETER - TOL, and
// no point may travel further than MAX_JUMP (< that clearance) before the next commit.
// A centreline therefore can never cross another one, however hard the player pulls.

export const RADIUS = 0.1;
export const DIAMETER = RADIUS * 2;
export const TOL = 0.006;              // overlap we accept: 3% of the wire, invisible
export const LEGAL = DIAMETER - TOL;
export const MAX_JUMP = 0.15;
const STEP = 0.06;                     // how far a piece advances per substep
const SKIN = 0.05;                     // contacts are gathered slightly before touching

// ---------- quaternions, [x, y, z, w] ----------
export const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qConj = q => [-q[0], -q[1], -q[2], q[3]];
export const qNorm = q => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
export const qRot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
/** Rotation vector (axis * angle) to quaternion. */
export const qExp = (x, y, z) => {
  const a = Math.hypot(x, y, z);
  if (a < 1e-12) return [x / 2, y / 2, z / 2, 1];
  const s = Math.sin(a / 2) / a;
  return [x * s, y * s, z * s, Math.cos(a / 2)];
};
export const qAngle = (a, b) => {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
};
export const qSlerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d = Math.min(1, d * s);
  const th = Math.acos(d);
  const u = th < 1e-4 ? 1 - t : Math.sin((1 - t) * th) / Math.sin(th);
  const v = (th < 1e-4 ? t : Math.sin(t * th) / Math.sin(th)) * s;
  return qNorm([a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v, a[3] * u + b[3] * v]);
};

// ---------- pieces ----------
/** Local geometry plus a sphere tree over consecutive segments. */
export class Shape {
  constructor(points) {
    const n = points.length;
    const c = [0, 0, 0];
    let total = 0;
    for (let i = 1; i < n; i++) {
      const a = points[i - 1], b = points[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      for (let k = 0; k < 3; k++) c[k] += (a[k] + b[k]) * l / 2;
      total += l;
    }
    this.centre = c.map(v => v / total);       // centre of mass: pieces turn about it
    this.length = total;
    this.n = n;
    this.pts = new Float64Array(n * 3);
    this.reach = 0;
    let gyr = 0;
    points.forEach((p, i) => {
      let d = 0;
      for (let k = 0; k < 3; k++) { const v = p[k] - this.centre[k]; this.pts[i * 3 + k] = v; d += v * v; }
      this.reach = Math.max(this.reach, Math.sqrt(d));
      gyr += d;
    });
    this.invInertia = 1 / (gyr / n * 0.6);
    const nodes = [];
    const build = (s, e) => {                  // segments s..e-1
      const id = nodes.length, node = [0, 0, 0, 0, -1, -1, s, e];
      nodes.push(node);
      const m = [0, 0, 0];
      for (let i = s; i <= e; i++) for (let k = 0; k < 3; k++) m[k] += this.pts[i * 3 + k] / (e - s + 1);
      let r = 0;
      for (let i = s; i <= e; i++) r = Math.max(r, Math.hypot(this.pts[i * 3] - m[0], this.pts[i * 3 + 1] - m[1], this.pts[i * 3 + 2] - m[2]));
      node[0] = m[0]; node[1] = m[1]; node[2] = m[2]; node[3] = r;
      if (e - s > 2) { const h = (s + e) >> 1; node[4] = build(s, h); node[5] = build(h, e); }
      return id;
    };
    build(0, n - 1);
    this.nodeCount = nodes.length;
    this.centres = new Float64Array(nodes.flatMap(o => o.slice(0, 3)));
    this.radii = new Float64Array(nodes.map(o => o[3]));
    this.links = new Int32Array(nodes.flatMap(o => o.slice(4)));   // left, right, first, end
  }
}

export class Body {
  constructor(shape, p = [0, 0, 0], q = [0, 0, 0, 1]) {
    this.shape = shape;
    this.w = new Float64Array(shape.pts.length);
    this.c = new Float64Array(shape.centres.length);
    this.setPose(p, q);
  }
  setPose(p, q) {
    this.p = p; this.q = q;
    const [x, y, z, w] = q;
    const a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - z * w), c = 2 * (x * z + y * w);
    const d = 2 * (x * y + z * w), e = 1 - 2 * (x * x + z * z), f = 2 * (y * z - x * w);
    const g = 2 * (x * z - y * w), h = 2 * (y * z + x * w), i = 1 - 2 * (x * x + y * y);
    const px = p[0], py = p[1], pz = p[2];
    for (const [src, dst] of [[this.shape.pts, this.w], [this.shape.centres, this.c]]) {
      for (let k = 0; k < src.length; k += 3) {
        const u = src[k], v = src[k + 1], t = src[k + 2];
        dst[k] = a * u + b * v + c * t + px;
        dst[k + 1] = d * u + e * v + f * t + py;
        dst[k + 2] = g * u + h * v + i * t + pz;
      }
    }
  }
}

// ---------- closest points ----------
const MAXC = 512;
/** Contact list, reused: point on the moving piece, normal pushing it away, distance. */
export const hits = { n: 0, x: new Float64Array(MAXC * 3), nrm: new Float64Array(MAXC * 3), d: new Float64Array(MAXC) };
const stack = new Int32Array(1024);
let best = Infinity;

function segSeg(P, i, Q, j, cut) {
  const p1x = P[i], p1y = P[i + 1], p1z = P[i + 2], q1x = Q[j], q1y = Q[j + 1], q1z = Q[j + 2];
  const ux = P[i + 3] - p1x, uy = P[i + 4] - p1y, uz = P[i + 5] - p1z;
  const vx = Q[j + 3] - q1x, vy = Q[j + 4] - q1y, vz = Q[j + 5] - q1z;
  const rx = p1x - q1x, ry = p1y - q1y, rz = p1z - q1z;
  const a = ux * ux + uy * uy + uz * uz, e = vx * vx + vy * vy + vz * vz;
  const f = vx * rx + vy * ry + vz * rz, c = ux * rx + uy * ry + uz * rz, b = ux * vx + uy * vy + uz * vz;
  const den = a * e - b * b;
  let s = den > 1e-12 ? (b * f - c * e) / den : 0.5;
  s = s < 0 ? 0 : s > 1 ? 1 : s;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = -c / a; s = s < 0 ? 0 : s > 1 ? 1 : s; }
  else if (t > 1) { t = 1; s = (b - c) / a; s = s < 0 ? 0 : s > 1 ? 1 : s; }
  const x = p1x + ux * s, y = p1y + uy * s, z = p1z + uz * s;
  const nx = x - q1x - vx * t, ny = y - q1y - vy * t, nz = z - q1z - vz * t;
  const d2 = nx * nx + ny * ny + nz * nz;
  if (d2 >= cut * cut) return;
  const d = Math.sqrt(d2);
  if (d < best) best = d;
  if (hits.n < MAXC) {
    const k = hits.n * 3, l = d || 1;
    hits.x[k] = x; hits.x[k + 1] = y; hits.x[k + 2] = z;
    hits.nrm[k] = nx / l; hits.nrm[k + 1] = ny / l; hits.nrm[k + 2] = nz / l;
    hits.d[hits.n++] = d;
  }
}

/** Fills `hits` with every pair closer than `cut`; returns the least distance (or `cut`). */
export function query(moving, others, cut = DIAMETER + SKIN) {
  hits.n = 0; best = cut;
  const A = moving.shape;
  for (const o of others) {
    const B = o.shape, ca = moving.c, cb = o.c, ra = A.radii, rb = B.radii, la = A.links, lb = B.links;
    let top = 0;
    stack[top++] = 0; stack[top++] = 0;
    while (top) {
      const j = stack[--top], i = stack[--top];
      const dx = ca[i * 3] - cb[j * 3], dy = ca[i * 3 + 1] - cb[j * 3 + 1], dz = ca[i * 3 + 2] - cb[j * 3 + 2];
      const rr = ra[i] + rb[j] + cut;
      if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
      const il = la[i * 4], jl = lb[j * 4];
      if (il < 0 && jl < 0) {
        for (let s = la[i * 4 + 2]; s < la[i * 4 + 3]; s++)
          for (let t = lb[j * 4 + 2]; t < lb[j * 4 + 3]; t++) segSeg(moving.w, s * 3, o.w, t * 3, cut);
      } else if (jl < 0 || (il >= 0 && ra[i] > rb[j])) {
        stack[top++] = il; stack[top++] = j; stack[top++] = la[i * 4 + 1]; stack[top++] = j;
      } else {
        stack[top++] = i; stack[top++] = jl; stack[top++] = i; stack[top++] = lb[j * 4 + 1];
      }
    }
  }
  return best;
}

export const isLegal = (b, others) => query(b, others, DIAMETER) >= LEGAL;

/** Upper bound on how far any point moved between two poses. */
const travel = (shape, p0, q0, p1, q1) =>
  Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) + qAngle(q0, q1) * shape.reach;

/** Pushes the piece out of whatever it overlaps. `yaw` = how freely it may turn to do so. */
export function resolve(body, others, slide = 1, yaw = 1, rounds = 6) {
  const invI = body.shape.invInertia * yaw;
  for (let r = 0; r < rounds; r++) {
    if (query(body, others) >= LEGAL + TOL * 0.5) return true;
    let mx = 0, my = 0, mz = 0, ax = 0, ay = 0, az = 0;
    const [px, py, pz] = body.p, X = hits.x, N = hits.nrm;
    for (let it = 0; it < 6; it++) {
      let worst = 0;
      for (let c = 0; c < hits.n; c++) {
        const k = c * 3, rx = X[k] - px, ry = X[k + 1] - py, rz = X[k + 2] - pz;
        const nx = N[k], ny = N[k + 1], nz = N[k + 2];
        const tx = ry * nz - rz * ny, ty = rz * nx - rx * nz, tz = rx * ny - ry * nx;
        const depth = DIAMETER - (hits.d[c] + nx * mx + ny * my + nz * mz + tx * ax + ty * ay + tz * az);
        if (depth <= 0) continue;
        worst = Math.max(worst, depth);
        const l = depth / (slide + invI * (tx * tx + ty * ty + tz * tz) + 1e-9);
        mx += nx * l * slide; my += ny * l * slide; mz += nz * l * slide;
        ax += tx * l * invI; ay += ty * l * invI; az += tz * l * invI;
      }
      if (worst < 1e-4) break;
    }
    body.setPose([px + mx, py + my, pz + mz], qNorm(qMul(qExp(ax, ay, az), body.q)));
  }
  return query(body, others, DIAMETER) >= LEGAL;
}

/**
 * Drives a piece towards a target pose, sliding along whatever is in the way.
 * grip 'firm' holds the orientation; 'loose' lets contacts turn the piece, as fingers do.
 * Every pose that was committed is handed to onCommit. Returns the distance travelled.
 */
export function drive(body, others, tp, tq, { grip = 'loose', maxSteps = 12, onCommit } = {}) {
  const yaw = grip === 'firm' ? 0 : 1;
  // Turning in place: let contacts shift the piece instead of dragging it back every step.
  const float = Math.hypot(tp[0] - body.p[0], tp[1] - body.p[1], tp[2] - body.p[2]) < 1e-6;
  const free = yaw && qAngle(body.q, tq) < 1e-6;
  let went = 0;
  for (let s = 0; s < maxSteps; s++) {
    const p0 = body.p, q0 = body.q;
    const want = travel(body.shape, p0, q0, tp, tq);
    if (want < 1e-4) break;
    let f = Math.min(1, STEP / want), ok = false;
    for (let tries = 0; tries < 3; tries++, f *= 0.4) {
      body.setPose([p0[0] + (tp[0] - p0[0]) * f, p0[1] + (tp[1] - p0[1]) * f, p0[2] + (tp[2] - p0[2]) * f], qSlerp(q0, tq, f));
      if (resolve(body, others, 1, yaw) && travel(body.shape, p0, q0, body.p, body.q) < MAX_JUMP) { ok = true; break; }
    }
    if (!ok) { body.setPose(p0, q0); break; }
    const moved = travel(body.shape, p0, q0, body.p, body.q);
    if (moved < 2e-3 && want > 0.02) break;            // wedged
    went += moved;
    onCommit?.(body.p, body.q);
    if (float) tp = body.p;
    if (free) tq = body.q;        // a loose grip stops insisting on an angle once the metal has turned the piece
  }
  return went;
}

// ---------- "is it out yet?" ----------
/** True when a plane fits between the two pieces, i.e. nothing is hooked on anything. */
export function apart(a, b, gap = DIAMETER) {
  const P = a.w, Q = b.w;
  let vx = a.p[0] - b.p[0], vy = a.p[1] - b.p[1], vz = a.p[2] - b.p[2];
  for (let it = 0; it < 40; it++) {                    // Frank-Wolfe on the hull difference
    const l = Math.hypot(vx, vy, vz);
    if (l < 1e-6) return false;
    let lo = Infinity, hi = -Infinity, i = 0, j = 0;
    for (let k = 0; k < P.length; k += 3) { const d = P[k] * vx + P[k + 1] * vy + P[k + 2] * vz; if (d < lo) { lo = d; i = k; } }
    for (let k = 0; k < Q.length; k += 3) { const d = Q[k] * vx + Q[k + 1] * vy + Q[k + 2] * vz; if (d > hi) { hi = d; j = k; } }
    if ((lo - hi) / l > gap) return true;
    const sx = P[i] - Q[j] - vx, sy = P[i + 1] - Q[j + 1] - vy, sz = P[i + 2] - Q[j + 2] - vz;
    const den = sx * sx + sy * sy + sz * sz;
    const t = den ? -(vx * sx + vy * sy + vz * sz) / den : 0;
    if (t <= 1e-9) return false;
    const u = Math.min(1, t);
    vx += sx * u; vy += sy * u; vz += sz * u;
  }
  return false;
}
