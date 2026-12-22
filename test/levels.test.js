import test from 'node:test';
import assert from 'node:assert/strict';
import { Shape, Body, isLegal, apart, query, qNorm, qMul, qExp, drive, LEGAL } from '../js/engine.js';
import { wire } from '../js/shapes.js';
import { LEVELS } from '../js/levels.js';
import { clear, isOut } from '../js/planner.js';
import { findWayOut } from '../js/hints.js';

const load = l => l.pieces.map(p => new Body(new Shape(wire(p.shape)), p.pose.slice(0, 3), qNorm(p.pose.slice(3))));
/** Plays a path at fine steps and says whether it was legal and ended clear. */
const plays = (bodies, loose, piece, keys) => {
  const others = loose.filter(i => i !== piece).map(i => bodies[i]);
  for (let i = 1; i < keys.length; i++) assert.ok(clear(bodies[piece], others, keys[i - 1], keys[i], 0.02, LEGAL - 0.002), `key ${i} is blocked`);
  bodies[piece].setPose(keys.at(-1).slice(0, 3), qNorm(keys.at(-1).slice(3)));
  assert.ok(isOut(bodies[piece], others), 'path does not end clear');
};

test('there are 16 distinct levels', () => assert.equal(new Set(LEVELS.map(l => l.id)).size, 16));

for (const l of LEVELS) test(`${l.name}: starts tangled and legal, and its solution really works`, () => {
  const bodies = load(l);
  bodies.forEach((b, i) => {
    const rest = bodies.filter((_, j) => j !== i);
    assert.ok(isLegal(b, rest), 'start overlaps');
    assert.ok(!isOut(b, rest), `piece ${i} starts free`);
  });
  let loose = bodies.map((_, i) => i);
  for (const s of l.solution) {
    s.keys[0].forEach((v, k) => assert.ok(Math.abs(v - l.pieces[s.piece].pose[k]) < 1e-3, 'solution starts elsewhere'));
    plays(bodies, loose, s.piece, s.keys);
    loose = loose.filter(i => i !== s.piece);
  }
  assert.equal(loose.length, 1);
});

for (const l of LEVELS) test(`${l.name}: the first hint leads out with room to spare`, () => {
  const bodies = load(l), loose = bodies.map((_, i) => i), h = findWayOut(l, bodies.map(b => [...b.p, ...b.q]), loose);
  assert.ok(h.ok);
  plays(bodies, loose, h.piece, h.keys);
  for (const i of loose) if (i !== h.piece) assert.ok(apart(bodies[h.piece], bodies[i], 0.3), 'only barely apart');
});

for (const id of ['hook', 'coil', 'snakes', 'trio']) test(`hint from a disturbed position works: ${id}`, () => {
  const l = LEVELS.find(x => x.id === id), bodies = load(l), loose = bodies.map((_, i) => i);
  // Wander off: nudge the first piece, then the last.
  for (const i of [0, bodies.length - 1]) {
    const b = bodies[i], rest = bodies.filter(x => x !== b);
    drive(b, rest, [b.p[0] + 0.15, b.p[1] - 0.1, b.p[2] + 0.1], qNorm(qMul(qExp(0.1, 0.2, -0.1), b.q)), { maxSteps: 20 });
  }
  const poses = bodies.map(b => [...b.p, ...b.q]), h = findWayOut(l, poses, loose, { budgetMs: 12000 });
  assert.ok(h.ok, 'no hint found');
  plays(bodies, loose, h.piece, h.keys);
});
