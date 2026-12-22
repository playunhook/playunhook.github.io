// Exploration: drop two wires together at random, keep poses that are genuinely linked,
// and measure how hard each is to escape. Usage: node tools/scout.mjs A B [samples] [seconds] [seed]
import { Shape, Body, resolve, isLegal, query, LEGAL } from '../js/engine.js';
import { wire, SHAPES } from '../js/shapes.js';
import { plan, rng, randQ, isOut } from '../js/planner.js';
import { appendFileSync } from 'node:fs';

/** Gauss linking number of the two wires, each closed by a straight line between its ends. */
export function linking(a, b) {
  const get = o => { const n = o.shape.n, L = []; for (let i = 0; i < n; i++) L.push([o.w[i * 3], o.w[i * 3 + 1], o.w[i * 3 + 2]]); L.push(L[0]); return L; };
  const A = get(a), B = get(b);
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const unit = u => { const l = Math.hypot(...u); return l < 1e-12 ? null : u.map(x => x / l); };
  let sum = 0;
  for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
    const r13 = sub(B[j], A[i]), r14 = sub(B[j + 1], A[i]), r23 = sub(B[j], A[i + 1]), r24 = sub(B[j + 1], A[i + 1]);
    const n = [cross(r13, r14), cross(r14, r24), cross(r24, r23), cross(r23, r13)].map(unit);
    if (n.some(x => !x)) continue;
    const as = x => Math.asin(Math.max(-1, Math.min(1, x)));
    const s = as(dot(n[0], n[1])) + as(dot(n[1], n[2])) + as(dot(n[2], n[3])) + as(dot(n[3], n[0]));
    sum += s * Math.sign(dot(cross(sub(B[j + 1], B[j]), sub(A[i + 1], A[i])), r13));
  }
  return sum / (4 * Math.PI);
}

if (process.argv[1].endsWith('scout.mjs')) {
  const [, , A, B, samples = 8, secs = 15, seed = 1] = process.argv;
  const a = new Body(new Shape(wire(A))), b = new Body(new Shape(wire(B))), r = rng(+seed);
  let found = 0, tries = 0;
  const t0 = Date.now();
  while (found < +samples && Date.now() - t0 < samples * secs * 1000 + 20000) {
    tries++;
    b.setPose([0, 1, 2].map(() => (r() * 2 - 1) * 1.3), randQ(r));
    if (query(b, [a], 0.2) < 0.08 || !resolve(b, [a], 1, 1, 12) || isOut(b, [a])) continue;
    const lk = Math.round(linking(a, b));
    if (!lk) continue;
    found++;
    const pose = [...b.p, ...b.q].map(v => +v.toFixed(4));
    b.setPose(pose.slice(0, 3), pose.slice(3));
    if (!isLegal(b, [a])) { found--; continue; }
    const res = plan(b, [a], { seed: found, budgetMs: secs * 1000 });
    const line = { A, B, lk, ok: res.ok, nodes: res.nodes, tries: res.tries, ms: res.ms, steps: res.path?.length, pose };
    console.log(JSON.stringify(line));
    appendFileSync('tools/scout.log', JSON.stringify(line) + '\n');
  }
  console.log(`# ${A}+${B}: ${found} linked poses from ${tries} drops, ${Date.now() - t0} ms`);
}
