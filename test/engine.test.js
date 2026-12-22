import test from 'node:test';
import assert from 'node:assert/strict';
import { Shape, Body, drive, query, apart, isLegal, qMul, qExp, qNorm, qSlerp, LEGAL, DIAMETER, MAX_JUMP } from '../js/engine.js';
import { wire, SHAPES } from '../js/shapes.js';
import { rng, randQ } from '../js/planner.js';
import { selfGap } from '../tools/geometry.mjs';

const yank = (b, others, r, onCommit) => {
  const u = randQ(r), v = randQ(r), pull = 6 * r(), twist = 3 * r();
  drive(b, others, [0, 1, 2].map(k => b.p[k] + u[k] * pull), qNorm(qMul(qExp(v[0] * twist, v[1] * twist, v[2] * twist), b.q)),
    { grip: r() < 0.5 ? 'loose' : 'firm', maxSteps: 40, onCommit });
};

test('two linked closed rings never come apart, however hard they are pulled', () => {
  const a = new Body(new Shape(wire('bigRing'))), b = new Body(new Shape(wire('bigRing')), [0.9, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]), r = rng(11);
  assert.ok(isLegal(b, [a]));
  for (let i = 0; i < 4000; i++) {
    const m = i % 2 ? a : b, o = i % 2 ? b : a;
    yank(m, [o], r);
    assert.ok(query(m, [o], DIAMETER) >= LEGAL, `overlap after pull ${i}`);
    assert.ok(!apart(a, b), `rings separated after pull ${i}`);
    assert.ok(Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) < 1.9, `rings tunnelled at pull ${i}`);
  }
});

test('nothing passes through between two committed poses', () => {
  const r = rng(5), a = new Body(new Shape(wire('snake'))), b = new Body(new Shape(wire('hooks')), [0, 0, 1.2]);
  for (let i = 0; i < 300; i++) {
    let prev = [b.p, b.q];
    const seen = [];
    if (i % 25 === 0) { b.setPose([0, 0, 1.2], [0, 0, 0, 1]); prev = [b.p, b.q]; }
    yank(b, [a], r, (p, q) => seen.push([p, q]));
    const end = [b.p, b.q];
    for (const [p, q] of seen) {
      for (let t = 0.25; t < 1; t += 0.25) {
        b.setPose([0, 1, 2].map(k => prev[0][k] + (p[k] - prev[0][k]) * t), qSlerp(prev[1], q, t));
        assert.ok(query(b, [a], DIAMETER) > DIAMETER - MAX_JUMP, 'centrelines came close to crossing mid-step');
      }
      prev = [p, q];
    }
    b.setPose(...end);
  }
});

test('free pieces go exactly where they are sent', () => {
  const a = new Body(new Shape(wire('nail')), [9, 0, 0]), b = new Body(new Shape(wire('nail')));
  drive(b, [a], [0.3, 0.2, -0.1], qNorm([0.1, 0, 0, 1]), { maxSteps: 50 });
  assert.ok(Math.hypot(b.p[0] - 0.3, b.p[1] - 0.2, b.p[2] + 0.1) < 1e-3);
});

test('no wire overlaps itself', () => { for (const k in SHAPES) if (k !== 'link') assert.ok(selfGap(k) >= DIAMETER, k); });
