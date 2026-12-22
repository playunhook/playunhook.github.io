// One puzzle in play: input, physics each frame, undo, hints, winning. No DOM beyond the stage.
import { Shape, Body, drive, query, hits, apart, isLegal, qMul, qExp, qNorm, qRot, qConj, qAngle, qSlerp, DIAMETER } from './engine.js';
import { wire } from './shapes.js';
import * as sound from './sound.js';

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => add(a, b, -1);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const poseOf = b => [...b.p, ...b.q];
const put = (b, k) => b.setPose(k.slice(0, 3), qNorm(k.slice(3)));
const REACH = 4.2;                  // pieces stay within this distance of the centre
const turnRate = 0.0085;            // radians per pixel

export class Game {
  constructor(view, ui) {
    this.view = view; this.ui = ui;
    this.mode = 'move'; this.grip = 'loose'; this.contacts = true;
    this.fingers = new Map();
    this.held = new Set();
    this.listen(view.canvas);
  }

  load(level, finish, wall, saved) {
    this.stop();
    this.level = level; this.finish = finish;
    this.bodies = level.pieces.map(p => new Body(new Shape(wire(p.shape)), p.pose.slice(0, 3), qNorm(p.pose.slice(3))));
    this.loose = this.bodies.map((_, i) => i);
    this.flying = [];
    this.selected = this.bodies.length - 1; this.hover = -1;
    this.past = []; this.future = [];
    this.moves = 0; this.hints = 0; this.time = 0; this.won = false; this.assisted = false;
    if (saved?.poses?.length === this.bodies.length) this.restore(saved);
    this.view.load(this.bodies, level.pieces.map(p => p.shape), finish, wall);
    this.view.home(); this.view.resize();
    this.dirty = true; this.running = true; this.last = 0;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(t => this.frame(t));
    this.ui.change(this);
  }
  restore(s) {
    const was = this.bodies.map(poseOf);
    this.bodies.forEach((b, i) => put(b, s.poses[i]));
    const ok = s.loose.length > 1 && s.loose.every(i => isLegal(this.bodies[i], this.others(i, s.loose)));
    if (!ok) { this.bodies.forEach((b, i) => put(b, was[i])); return; }
    Object.assign(this, { loose: s.loose, moves: s.moves, hints: s.hints, time: s.time, assisted: s.assisted });
    this.selected = this.loose.at(-1);
  }
  snapshot() { return { poses: this.bodies.map(poseOf), loose: this.loose, moves: this.moves, hints: this.hints, time: this.time, assisted: this.assisted }; }
  stop() { this.running = false; clearTimeout(this.later); this.ui.cancel(); this.ui.thinking(false); cancelAnimationFrame(this.raf); this.act = null; this.nudge = null; this.show = null; this.rewind = null; this.auto = null; this.fingers.clear(); this.held.clear(); this.asking = 0; sound.rub(0); this.ui.tether(null); }
  others(i, loose = this.loose) { return loose.filter(j => j !== i).map(j => this.bodies[j]); }
  get busy() { return this.won || this.rewind || this.auto; }

  // ---------- picking ----------
  /** The wire under the pointer; generous for fingers, because wires are thin. */
  pick(x, y, slack) {
    const { o, d } = this.view.ray(x, y);
    let bestS = Infinity, res = null;
    for (const i of this.loose) {
      const w = this.bodies[i].w;
      for (let k = 0; k + 5 < w.length; k += 3) for (const t of [0, 0.5, 1]) {
        const p = [w[k] + (w[k + 3] - w[k]) * t, w[k + 1] + (w[k + 4] - w[k + 1]) * t, w[k + 2] + (w[k + 5] - w[k + 2]) * t];
        const s = dot(sub(p, o), d), miss = len(sub(p, add(o, d, s))), extra = Math.max(0, miss - 0.1);
        if (extra > slack) continue;
        const score = s + extra * 12;            // nearest to the eye wins, near misses lose to hits
        if (score < bestS) { bestS = score; res = { piece: i, point: p, depth: s }; }
      }
    }
    return res;
  }
  select(i) { if (this.loose.includes(i) && i !== this.selected) { this.selected = i; sound.tick(); } this.dirty = true; this.ui.change(this); }
  cycle(step = 1) { const at = this.loose.indexOf(this.selected); this.select(this.loose[(at + step + this.loose.length) % this.loose.length]); }

  // ---------- pointer ----------
  listen(c) {
    const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      if (!this.running) return;
      sound.wake(); c.focus({ preventScroll: true });
      this.ui.dismiss();
      const [x, y] = at(e);
      try { c.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      this.fingers.set(e.pointerId, { x, y });
      if (this.fingers.size === 2) return this.second();
      if (this.fingers.size > 2) return;
      const got = this.busy ? null : this.pick(x, y, e.pointerType === 'touch' ? 0.28 : 0.1);
      if (!got) { this.act = { kind: 'orbit' }; }
      else {
        this.endHint();
        this.select(got.piece);
        const turn = e.button === 2 || e.shiftKey || (this.mode === 'turn' && e.button === 0);
        this.begin(turn ? 'turn' : 'move', got, x, y);
      }
      c.classList.add('busy');
    });
    c.addEventListener('pointermove', e => {
      if (!this.running) return;
      const [x, y] = at(e), f = this.fingers.get(e.pointerId);
      if (!f) {
        if (e.pointerType !== 'mouse' || this.busy) return;
        const h = this.pick(x, y, 0.1)?.piece ?? -1;
        if (h !== this.hover) { this.hover = h; this.dirty = true; c.classList.toggle('over', h >= 0); }
        return;
      }
      const dx = x - f.x, dy = y - f.y, before = this.fingers.size === 2 ? this.pair() : null;
      f.x = x; f.y = y;
      const a = this.act;
      if (!a) return;
      if (before) return this.pinch(before, this.pair());
      if (a.kind === 'orbit') { this.view.yaw -= dx * 0.008; this.view.pitch += dy * 0.008; this.view.aim(); this.dirty = true; this.ui.did('look'); }
      else if (a.kind === 'turn') this.spin(dx * turnRate, dy * turnRate, 0);
      else if (a.kind === 'move') { a.x = x; a.y = y; }
    });
    const up = e => {
      if (!this.fingers.delete(e.pointerId)) return;
      if (this.fingers.size === 1 && this.act) {           // back to one finger: carry on from there
        const [f] = this.fingers.values(), a = this.act;
        if (a.piece !== undefined) { this.letGo(); this.begin(this.mode, { piece: a.piece, point: this.bodies[a.piece].p, depth: 0 }, f.x, f.y); }
        else this.act = { kind: 'orbit' };
        return;
      }
      if (!this.fingers.size) { this.letGo(); c.classList.remove('busy'); }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => {
      if (!this.running) return;
      e.preventDefault();
      const d = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 16 : 1)));
      if (this.act?.kind === 'move') this.act.push -= d * 0.004;
      else if (this.act?.kind === 'turn') this.spin(0, 0, d * 0.004);
      else { this.view.zoom *= Math.exp(d * 0.0015); this.view.aim(); this.dirty = true; }
    }, { passive: false });
  }
  begin(kind, got, x, y) {
    const b = this.bodies[got.piece];
    this.act = { kind, piece: got.piece, x, y, push: 0, x0: x, y0: y, grab: qRot(qConj(b.q), sub(got.point, b.p)), tq: b.q, trail: [poseOf(b)] };
    // Keep the exact spot under the pointer, even when the pick was a near miss.
    const { o, d } = this.view.ray(x, y), back = this.view.axes().back, depth = dot(sub(got.point, o), back) / dot(d, back);
    this.act.slip = sub(got.point, add(o, d, depth));
  }
  /** A second finger turns the piece being held (or the view, if none is). */
  second() {
    const a = this.act;
    if (a?.piece !== undefined) { a.kind = 'turn'; a.tq = this.bodies[a.piece].q; a.tp = this.bodies[a.piece].p; }
    else this.act = { kind: 'orbit' };
  }
  pair() { const [a, b] = this.fingers.values(); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; }
  pinch(p, q) {
    let roll = q.a - p.a;
    if (roll > Math.PI) roll -= 2 * Math.PI; if (roll < -Math.PI) roll += 2 * Math.PI;
    if (this.act.kind === 'orbit') { this.view.yaw -= (q.x - p.x) * 0.008; this.view.pitch += (q.y - p.y) * 0.008; this.view.zoom *= p.r / Math.max(20, q.r); this.view.aim(); this.dirty = true; return; }
    this.spin((q.x - p.x) * turnRate, (q.y - p.y) * turnRate, -roll);
    this.act.depth = (this.act.depth ?? 0) + (q.r - p.r) * 0.006;
  }
  /** Adds a turn, in view axes, to where the held piece is trying to face. */
  spin(yaw, pitch, roll) {
    const a = this.act, { right, up, back } = this.view.axes();
    if (!a || a.piece === undefined) return;
    a.tq = qNorm(qMul(qExp(...add(add(right.map(v => v * pitch), up, yaw), back, roll)), a.tq));
    const lag = qAngle(this.bodies[a.piece].q, a.tq);    // don't wind up against a blocked piece
    if (lag > 0.7) a.tq = qSlerp(this.bodies[a.piece].q, a.tq, 0.7 / lag);
  }
  /** Where the pointer wants the grabbed spot, on a plane facing the camera, and how far off it is. */
  reach(a) {
    const b = this.bodies[a.piece], g = add(b.p, qRot(b.q, a.grab)), { o, d } = this.view.ray(a.x, a.y), { back } = this.view.axes();
    a.plane ??= dot(g, back);
    const goal = add(add(o, d, (a.plane - a.push - dot(o, back)) / dot(d, back)), a.slip);
    return { goal, gap: sub(goal, g) };
  }
  letGo() {
    const a = this.act;
    if (a?.kind === 'move' && !this.busy) this.shove(a.piece, add(this.bodies[a.piece].p, this.reach(a).gap), this.bodies[a.piece].q, a.trail, 40);   // a quick flick still arrives
    this.drop(this.act);
  }
  drop(a) {
    this.act = null;
    this.ui.tether(null); this.view.touch([]); sound.rub(0); this.dirty = true;
    if (a?.trail?.length > 1 && !this.won) this.log(a.piece, a.trail);
  }
  log(piece, trail) { this.past.push({ piece, trail }); if (this.past.length > 200) this.past.shift(); this.future = []; this.moves++; this.ui.change(this); }

  // ---------- physics ----------
  /** Moves one piece with real contacts, and turns the result into sound, marks and history. */
  shove(i, tp, tq, trail, maxSteps = 12) {
    const b = this.bodies[i], rest = this.others(i), l = len(tp);
    if (l > REACH) tp = tp.map(v => v * REACH / l);
    const p0 = b.p, q0 = b.q, want = len(sub(tp, p0)) + qAngle(q0, tq);
    if (want < 1e-4) { sound.rub(0); return 0; }
    drive(b, rest, tp, tq, { grip: this.grip, maxSteps, onCommit: (p, q) => {
      const t = trail?.at(-1);
      if (t && len(sub(t, p)) + qAngle(t.slice(3), q) > 0.04) trail.push([...p, ...q]);
    } });
    const went = len(sub(b.p, p0)) + qAngle(q0, b.q);
    if (went > 1e-4) this.dirty = true;
    query(b, rest, DIAMETER + 0.012);
    const spots = [];
    for (let k = 0; k < hits.n && spots.length < 8; k++) {
      const s = [0, 1, 2].map(j => hits.x[k * 3 + j] - hits.nrm[k * 3 + j] * 0.1);
      if (spots.every(o => len(sub(o, s)) > 0.2)) spots.push(s);
    }
    if (this.contacts) this.view.touch(spots);
    const n = spots.length, now = performance.now();
    if (n > (this.touching ?? 0) && now - (this.hush ?? 0) > 90) { sound.clink(Math.min(1, want * 1.6), b.shape.length); this.hush = now; }
    this.touching = n;
    sound.rub(n ? went * 6 : 0);
    if (spots.length || went > 1e-4) this.dirty = true;
    this.check(i, trail);
    return went;
  }
  check(i, trail) {
    if (!this.others(i).every(o => apart(this.bodies[i], o))) return;
    if (trail?.length > 1) this.log(i, trail);
    this.act = null; this.auto = null; this.nudge = null; this.fingers.clear(); this.held.clear();
    this.view.canvas.classList.remove('busy');
    this.ui.tether(null); this.view.touch([]); sound.rub(0); sound.freed();
    const rest = this.others(i), c = rest.reduce((s, o) => add(s, o.p, 1 / rest.length), [0, 0, 0]), d = sub(this.bodies[i].p, c), l = len(d) || 1;
    this.loose = this.loose.filter(j => j !== i);
    this.past = []; this.future = [];                    // a freed piece stays free
    const last = this.loose.length === 1, home = add(c, d, 0.5);   // drift apart, and back to the middle of the stage
    this.flying.push({ i, v: last ? sub(d.map(v => v / l * 0.55), home).map(v => v * 1.6) : d.map(v => v / l * 5), t: 0, last });
    if (last) { this.won = true; this.flying.push({ i: this.loose[0], v: sub(d.map(v => -v / l * 0.55), home).map(v => v * 1.6), t: 0, last }); this.ui.won(this); }
    else { this.selected = this.loose.at(-1); this.ui.say(`One piece free, ${this.loose.length} still tangled.`); }
    this.ui.change(this);
  }

  // ---------- buttons and keys ----------
  /** Hold-to-move controls: names like 'right', 'turn-up', 'near', 'roll-left'. */
  hold(name, on) {
    if (on) { if (this.busy) return; this.endHint(); sound.wake(); this.held.add(name); this.nudge ??= { piece: this.selected, trail: [poseOf(this.bodies[this.selected])] }; }
    else { this.held.delete(name); if (!this.held.size && this.nudge) { const n = this.nudge; this.nudge = null; this.view.touch([]); sound.rub(0); if (n.trail.length > 1 && !this.won) this.log(n.piece, n.trail); } }
    this.dirty = true;
  }
  pushHeld(dt) {
    const n = this.nudge, b = this.bodies[n.piece], { right, up, back } = this.view.axes(), h = this.held;
    const ax = (p, m) => (h.has(p) ? 1 : 0) - (h.has(m) ? 1 : 0);
    const mv = add(add(right.map(v => v * ax('right', 'left')), up, ax('up', 'down')), back, ax('near', 'far'));
    const tn = add(add(right.map(v => v * ax('turn-down', 'turn-up')), up, ax('turn-right', 'turn-left')), back, ax('roll-left', 'roll-right'));
    this.shove(n.piece, add(b.p, mv, dt * 1.1), qNorm(qMul(qExp(...tn.map(v => v * dt * 1.1)), b.q)), n.trail);
    this.ui.did(len(mv) ? 'move' : 'turn');
  }
  undo() { const h = this.past.at(-1); if (h && !this.busy && !this.act && !this.nudge) { this.endHint(); this.past.pop(); this.future.push(h); this.rewind = { ...h, trail: h.trail.slice().reverse(), at: 0 }; this.select(h.piece); } }
  redo() { const h = this.future.at(-1); if (h && !this.busy && !this.act && !this.nudge) { this.endHint(); this.future.pop(); this.past.push(h); this.rewind = { ...h, at: 0 }; this.select(h.piece); } }

  // ---------- hints ----------
  async ask(whole) {
    if (this.busy || this.asking || this.act || this.nudge) return;
    this.endHint();
    const id = this.asking = Math.random(), level = this.level;
    this.ui.thinking(true);
    const from = this.bodies.map(poseOf);
    const r = await Promise.resolve(this.ui.solve({ level: { pieces: level.pieces, solution: level.solution }, poses: from, loose: this.loose })).catch(() => null);
    if (this.asking !== id) return;
    this.asking = 0; this.ui.thinking(false);
    if (!this.running || this.level !== level) return;
    if (!r?.ok) return this.ui.say('No way out found from here. Undo a few moves and ask again.');
    if (from[r.piece].some((v, k) => Math.abs(v - this.bodies[r.piece].p.concat(this.bodies[r.piece].q)[k]) > 1e-6)) return this.ask(whole);
    this.hints++;
    const dense = [r.keys[0]], b = this.bodies[r.piece];
    for (let i = 1; i < r.keys.length; i++) {
      const a = r.keys[i - 1], z = r.keys[i], n = Math.max(1, Math.ceil((len(sub(a, z)) + b.shape.reach * qAngle(a.slice(3), z.slice(3))) / 0.05));
      for (let k = 1; k <= n; k++) dense.push([...add(a, sub(z, a), k / n), ...qSlerp(qNorm(a.slice(3)), qNorm(z.slice(3)), k / n)]);
    }
    this.select(r.piece);
    if (whole) { this.assisted = true; this.auto = { piece: r.piece, keys: dense, at: 0, trail: [poseOf(b)] }; }
    else {
      const upto = Math.min(dense.length, Math.max(50, Math.ceil(dense.length * 0.3)));
      this.show = { keys: dense.slice(0, upto), at: 0, loops: 0 };
      this.view.showGhost(r.piece);
      this.ui.say(`Follow the ghost with the ${this.ui.pieceName(r.piece)} piece.`);
    }
    this.ui.change(this); this.dirty = true;
  }
  endHint() { if (this.asking) this.ui.cancel(); this.asking = 0; this.ui.thinking(false); if (this.show) { this.show = null; this.view.hideGhost(); this.dirty = true; } }

  // ---------- each frame ----------
  frame(t) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(n => this.frame(n));
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    if (!this.won && !document.hidden) this.time += dt;
    const a = this.act;
    if (a?.kind === 'move') {
      const b = this.bodies[a.piece], { goal, gap } = this.reach(a);
      this.shove(a.piece, add(b.p, gap, 1 - Math.exp(-dt * 26)), b.q, a.trail);
      if (this.act) {
        const g2 = add(b.p, qRot(b.q, a.grab));
        this.ui.tether(len(sub(goal, g2)) > 0.22 ? [this.view.project(g2), [a.x, a.y]] : null);
        if (Math.hypot(a.x - a.x0, a.y - a.y0) > 30) this.ui.did('move');
      }
    } else if (a?.kind === 'turn') {
      const b = this.bodies[a.piece], k = 1 - Math.exp(-dt * 26);
      const { back } = this.view.axes(), push = a.depth ?? 0;
      a.depth = 0;
      if (qAngle(b.q, a.tq) > 1e-3 || push) { this.shove(a.piece, push ? add(b.p, back, push) : b.p, qSlerp(b.q, a.tq, k), a.trail); this.ui.did('turn'); }
      else { sound.rub(0); }
    }
    if (this.held.size && this.nudge && !this.busy) this.pushHeld(dt);
    if (this.rewind) {
      const r = this.rewind, end = r.trail.length - 1;
      r.at = Math.min(end, r.at + dt * Math.max(40, end * 3));
      put(this.bodies[r.piece], r.trail[Math.floor(r.at)]);
      this.dirty = true;
      if (r.at >= end) { this.rewind = null; this.ui.change(this); }
    }
    if (this.auto) {
      const r = this.auto;
      r.at = Math.min(r.keys.length - 1, r.at + dt * 34);
      put(this.bodies[r.piece], r.keys[Math.floor(r.at)]);
      this.dirty = true;
      if (r.at >= r.keys.length - 1) {
        this.auto = null;
        this.check(r.piece);
        if (!this.won) this.later = setTimeout(() => this.ask(true), 700);
      }
    }
    if (this.show) {
      const s = this.show, n = s.keys.length;
      s.at += dt * 26;
      if (s.at > n + 14) { s.at = 0; if (++s.loops >= 4) this.endHint(); }
      if (this.show) this.view.poseGhost(s.keys[Math.min(n - 1, Math.floor(s.at))], 0.62 * Math.min(1, (s.at + 3) / 8) * Math.max(0, Math.min(1, (n + 14 - s.at) / 10)));
      this.dirty = true;
    }
    for (const f of this.flying) {
      f.t += dt;
      const b = this.bodies[f.i], ease = f.last ? Math.exp(-f.t * 1.6) : 1;
      if (f.last || f.t < 1.5) { b.setPose(add(b.p, f.v, dt * ease), qNorm(qMul(qExp(0, dt * (f.last ? 0.25 : 1.5), 0), b.q))); this.dirty = true; }
    }
    if (Math.floor(this.time) !== this.shown) { this.shown = Math.floor(this.time); this.ui.clock(this); }
    if (this.dirty) {
      this.dirty = false;
      this.view.sync(this.bodies);
      this.view.outline(this.won ? -1 : this.selected, this.act || this.won ? -1 : this.hover);
      this.view.render();
    }
  }
}
