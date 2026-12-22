// Works out a way forward from wherever the player has got to.
// 1. Try to rejoin the known solution. 2. If that fails, search live from the current pose.
import { Shape, Body, drive, isLegal, qMul, qConj, qRot, qNorm, qAngle } from './engine.js';
import { wire } from './shapes.js';
import { plan, tidy, clear } from './planner.js';

const put = (b, k) => b.setPose(k.slice(0, 3), qNorm(k.slice(3)));
const poseOf = b => [...b.p, ...b.q];
/** The rigid motion that carries pose a onto pose b, applied to k. */
const carry = (a, b, k) => {
  const q = qNorm(qMul(b.slice(3), qConj(qNorm(a.slice(3)))));
  return [...qRot(q, [k[0] - a[0], k[1] - a[1], k[2] - a[2]]).map((v, i) => v + b[i]), ...qNorm(qMul(q, k.slice(3)))];
};
const off = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) + 0.8 * qAngle(a.slice(3), b.slice(3));

/**
 * level: { pieces, solution }, poses: current pose per piece, loose: indices still tangled.
 * Returns { ok, piece, keys } where keys start at the piece's current pose and end clear.
 */
export function findWayOut(level, poses, loose, { budgetMs = 9000 } = {}) {
  const bodies = level.pieces.map((p, i) => { const b = new Body(new Shape(wire(p.shape))); put(b, poses[i]); return b; });
  const others = i => loose.filter(j => j !== i).map(j => bodies[j]);
  for (const stage of level.solution) {
    if (!loose.includes(stage.piece)) continue;
    const still = loose.filter(j => j !== stage.piece), a = still[0];
    const settled = still.every(j => off(carry(level.pieces[a].pose, poses[a], level.pieces[j].pose), poses[j]) < 0.01);
    if (!settled) break;
    const keys = rejoin(bodies[stage.piece], others(stage.piece), stage.keys.map(k => carry(level.pieces[a].pose, poses[a], k)));
    if (keys) return { ok: true, piece: stage.piece, keys: [...keys, beyond(keys.at(-1), bodies[stage.piece], others(stage.piece))], via: 'known' };
    break;
  }
  const order = [...level.solution.map(s => s.piece), 0].filter(i => loose.includes(i)), t0 = Date.now();
  for (let seed = 1; Date.now() - t0 < budgetMs; seed++) for (const i of order) {
    const found = plan(bodies[i], others(i), { seed: seed * 31 + i, budgetMs: 1200 * seed });
    if (found.ok) {
      const keys = tidy(bodies[i], others(i), found.path, { budgetMs: 600 });
      return { ok: true, piece: i, keys: [...keys, beyond(keys.at(-1), bodies[i], others(i))], via: 'search' };
    }
  }
  return { ok: false };
}

/** One last pull straight away from the rest, so "just barely out" cannot be lost to rounding. */
function beyond(k, body, others) {
  const c = [0, 1, 2].map(i => others.reduce((s, o) => s + o.p[i], 0) / others.length), d = [0, 1, 2].map(i => k[i] - c[i]), l = Math.hypot(...d) || 1;
  const end = [...[0, 1, 2].map(i => k[i] + d[i] / l * 0.35), ...k.slice(3)];
  return clear(body, others, k, end) ? end : k;
}

function rejoin(body, others, keys) {
  const now = poseOf(body), dense = [];
  keys.forEach((k, i) => {
    dense.push({ k, next: i + 1 });
    const n = keys[i + 1];
    if (n) for (let t = 0.25; t < 1; t += 0.25) {
      const s = k.slice(3).reduce((d, v, j) => d + v * n[3 + j], 0) < 0 ? -1 : 1;
      dense.push({ k: [...[0, 1, 2].map(j => k[j] + (n[j] - k[j]) * t), ...qNorm([3, 4, 5, 6].map(j => k[j] * s * (1 - t) + n[j] * t))], next: i + 1 });
    }
  });
  dense.sort((a, b) => off(a.k, now) - off(b.k, now));
  for (const { k, next } of dense.slice(0, 16)) {
    put(body, now);
    const trail = [now];
    drive(body, others, k.slice(0, 3), k.slice(3), { grip: 'firm', maxSteps: 90, onCommit: (p, q) => trail.push([...p, ...q]) });
    if (off(poseOf(body), k) > 0.02) continue;
    if (keys[next] && !clear(body, others, trail.at(-1), keys[next])) continue;
    put(body, now);
    return [...tidy(body, others, trail, { budgetMs: 100 }), ...keys.slice(next)];
  }
  put(body, now);
  return null;
}
