// node tools/build-level.mjs <id> [seconds] [seed]  ->  levels/<id>.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { Shape, Body, resolve, query, drive, isLegal, LEGAL, DIAMETER, qMul, qRot, qNorm, qConj, qExp } from '../js/engine.js';
import { wire } from '../js/shapes.js';
import { plan, tidy, clear, pathLength, rng, randQ, isOut } from '../js/planner.js';
import { linking } from './scout.mjs';
import { SPECS } from './specs.mjs';

const [, , id, secs = 45, seed = 1] = process.argv;
const spec = SPECS.find(s => s.id === id), r = rng(+seed), t0 = Date.now(), left = () => secs * 1000 - (Date.now() - t0);
const bodies = spec.pieces.map(n => new Body(new Shape(wire(n))));
const round = v => +v.toFixed(4);
const poseOf = b => [...b.p, ...b.q].map(round);
const put = (b, k) => b.setPose(k.slice(0, 3), qNorm(k.slice(3)));

function drop() {
  if (spec.coil) {                                   // the key ring grips three turns of the spring
    bodies[0].setPose([0, 0, 0], [0, 0, 0, 1]);
    const c = bodies[0].shape.centre;                // turn 3 crosses +x at z = 0
    bodies[1].setPose([0.55 - c[0] + Math.sqrt(0.81 - 0.5625), -c[1], -c[2]], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
    return resolve(bodies[1], [bodies[0]], 1, 1, 20);
  }
  bodies[0].setPose([0, 0, 0], [0, 0, 0, 1]);
  for (let i = 1; i < bodies.length; i++) {
    const b = bodies[i], rest = bodies.slice(0, i);
    let ok = false;
    for (let t = 0; t < 400 && !ok; t++) {
      b.setPose([0, 1, 2].map(() => (r() * 2 - 1) * 1.3), randQ(r));
      ok = query(b, rest, DIAMETER) > 0.08 && resolve(b, rest, 1, 1, 12) && !isOut(b, rest)
        && rest.reduce((s, o) => s + Math.min(1, Math.abs(Math.round(linking(o, b)))), 0) >= (i === 2 && spec.both !== false ? 2 : 1);
    }
    if (!ok) return false;
    put(b, poseOf(b));
  }
  return bodies.every((b, i) => isLegal(b, bodies.filter((_, j) => j !== i)));
}

/** Could you simply yank it out? `pulls` straight pulls with a loose grip. */
function yankable(pulls) {
  const last = bodies.at(-1), rest = bodies.slice(0, -1), k = poseOf(last), q = rng(5);
  let out = false;
  for (let i = 0; i < pulls && !out; i++) {
    const u = randQ(q), l = Math.hypot(u[0], u[1], u[2]);
    drive(last, rest, [0, 1, 2].map(j => k[j] + u[j] / l * 4), k.slice(3), { maxSteps: 60 });
    out = isOut(last, rest);
    put(last, k);
  }
  return out;
}

/** A helix maps onto itself under a screw motion, so the ring can follow it off the end exactly. */
function unscrew() {
  const [spring, ring] = bodies, start = poseOf(ring), c = spring.shape.centre, path = [start];
  for (let a = 0.1; a < 60 && !isOut(ring, [spring]); a += 0.1) {
    const q = [0, 0, Math.sin(a / 2), Math.cos(a / 2)], v = qRot(q, [start[0] + c[0], start[1] + c[1], start[2]]);
    ring.setPose([v[0] - c[0], v[1] - c[1], v[2] + 0.5 * a / (2 * Math.PI)], qNorm(qMul(q, start.slice(3))));
    if (!resolve(ring, [spring])) return { ok: false, nodes: 0 };
    path.push([...ring.p, ...ring.q]);
  }
  put(ring, start);
  return { ok: true, nodes: path.length, stages: [{ piece: 1, path }] };
}

/** Frees pieces from the last to the second. Effort is the total number of moves tried. */
function solve(seed, maxNodes, budgetMs) {
  if (spec.coil) return unscrew();
  const start = bodies.map(poseOf), stages = [];
  let nodes = 0, ok = true;
  for (let i = bodies.length - 1; i > 0 && ok; i--) {
    const s = plan(bodies[i], bodies.slice(0, i), { seed, maxNodes, budgetMs });
    nodes += s.nodes; ok = s.ok;
    if (ok) stages.unshift({ piece: i, path: s.path });
  }
  bodies.forEach((b, i) => put(b, start[i]));
  return { ok, nodes, stages: stages.reverse() };
}

let bestPick = null, seen = 0;
const [lo, hi] = spec.want, mid = Math.sqrt(Math.max(lo, 1) * Math.min(hi, 1e4));
const searchFor = () => left() > secs * 350;
while (searchFor() || (!bestPick && left() > 0)) {
  if (!drop()) continue;
  if (lo > 5 && !spec.coil && yankable(lo < 40 ? 8 : 40)) continue;
  seen++;
  const first = solve(1, Math.min(hi * 3, 15000), 5000);
  if (!first.ok || first.nodes < lo / 3) { if (spec.coil) console.log('screw path failed'); if (spec.coil) break; continue; }
  const runs = [first];
  for (let s = 2; s <= 5; s++) runs.push(solve(s, Math.min(hi * 3, 15000), 5000));
  const effort = runs.map(x => x.ok ? x.nodes : 15000).sort((a, b) => a - b)[2];
  const good = runs.filter(x => x.ok), miss = Math.abs(Math.log(effort / mid)) + (5 - good.length) * 0.5;
  if ((!bestPick || miss < bestPick.miss)) {
    const len = x => x.stages.reduce((s, g) => s + pathLength(bodies[g.piece], g.path), 0);
    bestPick = { miss, effort, start: bodies.map(poseOf), run: good.sort((a, b) => len(a) - len(b))[0], solved: good.length };
  }
  if (spec.coil || (bestPick.miss < 0.12 && seen > 6)) break;
}
if (!bestPick) { console.log(id, 'NO PICK', seen, 'drops tried'); process.exit(1); }

// Shorten each stage. A slightly stricter clearance leaves room for rounding to 4 decimals.
bodies.forEach((b, i) => put(b, bestPick.start[i]));
let stages = bestPick.run.stages.map(({ piece, path }) => {
  const rest = bodies.slice(0, piece), keys = tidy(bodies[piece], rest, path, { budgetMs: Math.max(3000, secs * 200) / (bodies.length - 1) });
  return { piece, keys };
});

// Turn the whole thing so its flattest side faces the camera, and centre it.
const pts = [];
bodies.forEach((b, i) => { put(b, bestPick.start[i]); for (let k = 0; k < b.w.length; k += 3) pts.push([b.w[k], b.w[k + 1], b.w[k + 2]]); });
const c = [0, 1, 2].map(k => (Math.min(...pts.map(p => p[k])) + Math.max(...pts.map(p => p[k]))) / 2);
let view = [0, 0, 0, 1], bestArea = -1;
const vr = rng(3);
for (let i = 0; i < 400; i++) {
  const q = i ? randQ(vr) : [0, 0, 0, 1], s = pts.map(p => qRot(q, p.map((v, k) => v - c[k])));
  const ext = k => Math.max(...s.map(p => p[k])) - Math.min(...s.map(p => p[k]));
  const cells = new Set(s.map(p => ((p[0] / 0.25) | 0) + ',' + ((p[1] / 0.25) | 0))).size;
  const score = cells - Math.max(0, ext(1) - 3) * 20 - ext(2) * 6 + (ext(0) > ext(1) ? 4 : 0);
  if (score > bestArea) { bestArea = score; view = q; }
}
const turn = k => [...qRot(view, [k[0] - c[0], k[1] - c[1], k[2] - c[2]]), ...qNorm(qMul(view, k.slice(3)))].map(round);
const level = {
  id, name: spec.name, effort: bestPick.effort,
  pieces: spec.pieces.map((shape, i) => ({ shape, pose: turn(bestPick.start[i]) })),
  solution: stages.map(s => ({ piece: s.piece, keys: s.keys.map(turn) })),
};
mkdirSync('levels', { recursive: true });
writeFileSync(`levels/${id}.json`, JSON.stringify(level));
console.log(id.padEnd(11), 'effort', String(bestPick.effort).padStart(5), `solved ${bestPick.solved}/5`, 'keys', level.solution.map(s => s.keys.length).join('+'), `from ${seen} tangles, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
