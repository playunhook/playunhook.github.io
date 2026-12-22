// Every wire is a list of corner points with a bend radius: [x, y, z, bend].
// The same path is sampled coarsely for collision and finely for drawing, so what you
// see is what you can touch.

/** Rounds each corner with a true circular bend. `arc` = radians per sample on bends. */
export function bend(corners, arc = 0.26, maxSeg = 0.35, r = 0.3) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const out = [];
  const lineTo = p => {
    const q = out[out.length - 1];
    if (q) {
      const d = sub(p, q), l = len(d), n = Math.max(1, Math.ceil(l / maxSeg));
      if (l < 1e-6) return;
      for (let i = 1; i < n; i++) out.push([q[0] + d[0] * i / n, q[1] + d[1] * i / n, q[2] + d[2] * i / n]);
    }
    out.push([p[0], p[1], p[2]]);
  };
  corners.forEach((c, i) => {
    const a = corners[i - 1], b = corners[i + 1];
    if (!a || !b) return lineTo(c);
    let u = sub(a, c), v = sub(b, c);
    const lu = len(u), lv = len(v);
    u = u.map(x => x / lu); v = v.map(x => x / lv);
    const cos = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])), ang = Math.acos(cos);
    if (ang > Math.PI - 0.01) return lineTo(c);
    const half = ang / 2;
    const cut = Math.min((c[3] ?? r) / Math.tan(half), lu * 0.499, lv * 0.499), R = cut * Math.tan(half);
    const m = [u[0] + v[0], u[1] + v[1], u[2] + v[2]], lm = len(m) || 1, h = R / Math.sin(half);
    const o = [c[0] + m[0] / lm * h, c[1] + m[1] / lm * h, c[2] + m[2] / lm * h];
    const s = [c[0] + u[0] * cut, c[1] + u[1] * cut, c[2] + u[2] * cut], e = [c[0] + v[0] * cut, c[1] + v[1] * cut, c[2] + v[2] * cut];
    const os = sub(s, o), oe = sub(e, o), sweep = Math.PI - ang, n = Math.max(1, Math.ceil(sweep / arc));
    lineTo(s);
    for (let k = 1; k <= n; k++) {
      const t = k / n, f = Math.sin((1 - t) * sweep) / Math.sin(sweep), g = Math.sin(t * sweep) / Math.sin(sweep);
      out.push([o[0] + os[0] * f + oe[0] * g, o[1] + os[1] * f + oe[1] * g, o[2] + os[2] * f + oe[2] * g]);
    }
  });
  return out;
}

const curve = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const TAU = Math.PI * 2;

/** Corner lists (`c`) or sampled curves (`at`). `closed` wires are welded into a loop. */
export const SHAPES = {
  ring: { closed: true, at: q => curve(q ? 96 : 26, t => [0.62 * Math.cos(t * TAU), 0.62 * Math.sin(t * TAU), 0]) },
  bigRing: { closed: true, at: q => curve(q ? 128 : 34, t => [0.9 * Math.cos(t * TAU), 0.9 * Math.sin(t * TAU), 0]) },
  spring: { at: q => curve(q ? 420 : 110, t => { const a = t * TAU * 6; return [0.55 * Math.cos(a), 0.55 * Math.sin(a), (t - 0.5) * 3]; }) },
  sHook: { c: [[-0.75, 0.35, 0], [-0.75, 1.35, 0, .4], [0.05, 1.35, 0, .4], [0.05, -1.35, 0, .4], [0.85, -1.35, 0, .4], [0.85, -0.35, 0]] },
  // Triangle whose ends lie side by side.
  triangle: { c: [[-0.72, -0.8, 0.23], [1.0, -0.8, 0.23, .3], [0, 0.95, 0, .3], [-1.0, -0.8, -0.23, .3], [0.72, -0.8, -0.23]] },
  // Crossing legs under a loop.
  alpha: { c: [[1.0, -1.25, 0.17], [-0.78, 0.85, 0.17, .5], [0.78, 0.85, -0.17, .5], [-1.0, -1.25, -0.17]] },
  // Bent nail: a long leg, a curl, a short leg.
  nail: { c: [[-1.75, 0.35, 0.17], [0.55, 0.35, 0.17, .34], [0.47, -0.42, 0, .34], [-0.3, -0.35, -0.13, .34], [0.2, 0.95, -0.2]] },
  // Two legs hanging from a crossed loop.
  walker: { c: [[-1.15, -1.3, 0.15], [-0.75, -0.2, 0.15, .2], [0.25, -0.05, 0.15, .2], [0.62, 1.05, 0.05, .45], [-0.62, 1.05, -0.05, .45], [-0.25, -0.05, -0.15, .2], [0.75, -0.2, -0.15, .2], [1.15, -1.3, -0.15]] },
  // A V with a curled hook on each side.
  hooks: { c: [[-0.72, 0.25, 0], [-0.72, 0.98, 0, .33], [-1.45, 0.98, 0, .33], [-1.3, 0.1, 0, .4], [0, -0.95, 0, .3], [1.3, 0.1, 0, .4], [1.45, 0.98, 0, .33], [0.72, 0.98, 0, .33], [0.72, 0.25, 0]] },
  // A circle crossed by its own tail.
  om: { c: [[0.0, -0.66, 0.2], [0.0, 0.95, 0.2, .4], [-0.95, 0.95, 0.08, .55], [-0.95, -0.95, 0, .85], [0.95, -0.95, 0, .85], [0.95, 0.8, 0, .6], [0.3, 0.95, -0.03]] },
  wedge: { c: [[0.55, -1.35, 0.17], [-0.8, 0.8, 0.17, .22], [0.85, 0.8, -0.17, .22], [-0.55, -1.35, -0.17]] },
  curl: { c: [[0.0, -0.1, 0.2], [0.9, 0.1, 0.1, .25], [0.85, 0.95, 0, .42], [-0.85, 0.9, 0, .8], [-0.8, -0.95, 0, .8], [0.9, -0.95, 0, .42], [0.7, -0.22, -0.05]] },
  // Horseshoe ending in a serpentine.
  snake: { c: [[-1.05, 0.1, 0], [-0.35, 0.1, 0, .28], [-0.35, -0.5, 0, .28], [-1.35, -0.5, 0, .28], [-1.35, -1.15, 0, .3], [0.95, -1.15, 0, .8], [0.95, 0.95, 0, .8], [-1.05, 0.95, 0, .3], [-1.05, 0.55, 0]] },
  // Hairpin bent over: two parallel bars with a dog-leg.
  crank: { c: [[-1.3, -0.95, 0.22], [-0.75, 0.6, 0.22, .2], [0.75, 0.3, 0.22, .22], [0.75, 0.3, -0.22, .22], [-0.75, 0.6, -0.22, .2], [-1.3, -0.95, -0.22]] },
  // A small eye at one end, a crossed loop at the other.
  key: { c: [[0.62, 0.45, 0.17], [-0.55, 0.95, 0.17, .36], [-0.5, 1.6, 0, .36], [0.35, 1.6, -0.1, .36], [0.0, -0.75, -0.1, .3], [-0.55, -1.5, 0, .32], [0.42, -1.55, 0.1, .32], [0.35, -0.72, 0.12]] },
  // Straight leg, sharp V, closed triangular eye.
  flag: { c: [[-1.25, 1.1, 0], [-0.1, -0.95, 0, .25], [0.95, 0.35, 0, .3], [1.45, 1.15, 0.05, .3], [0.45, 1.15, 0.1, .28], [0.32, 0.12, 0.17]] },
  // S-hook with one end folded back over the bar.
  link: { c: [[-1.35, 0.4, 0], [-1.35, -0.55, 0, .45], [-0.35, -0.55, 0, .45], [0.35, 0.65, 0, .42], [1.15, 0.65, 0.08, .4], [1.15, -0.1, 0.17, .3], [-0.55, 0.1, 0.17]] },
  shackle: { c: [[-0.35, -0.75, 0.17], [-0.8, -1.2, 0.1, .25], [-1.0, -0.6, 0, .25], [-1.0, 1.1, 0, .9], [1.0, 1.1, 0, .9], [1.0, -0.6, 0, .25], [0.8, -1.2, -0.1, .25], [0.35, -0.75, -0.17]] },
};

export const wire = (name, fine = false) => {
  const s = SHAPES[name];
  return s.at ? s.at(fine) : fine ? bend(s.c, 0.07, 0.12) : bend(s.c);
};
