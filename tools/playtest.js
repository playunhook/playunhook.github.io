// Paste-in / import-in browser check: drives frames by hand so it works in a hidden tab.
// import('/tools/playtest.js').then(m => m.solveAll()) or m.shake('rings')
const wait = ms => new Promise(r => setTimeout(r, ms));
const { game: g, view, LEVELS } = window.__unhook;
let clock = performance.now();
export function manual() { window.requestAnimationFrame = () => 0; view.render = () => {}; }   // unpaced draws can reset the GPU
export const tick = (n = 1) => { for (let i = 0; i < n; i++) g.frame(clock += 16.7); };
const open = async id => { if (location.hash !== '#' + id) { location.hash = id; } await wait(60); document.getElementById('restart').click(); tick(2); };

/** "Show me the whole solution" on every level, through the real hint path. */
export async function solveAll(ids = LEVELS.map(l => l.id)) {
  manual();
  const out = [];
  for (const id of ids) {
    await open(id);
    const t = performance.now();
    g.ask(true);
    while (!g.won && performance.now() - t < 9000) { tick(12); await wait(4); }
    out.push(`${id}:${g.won ? 'won' : 'STUCK'}`);
  }
  return out.join(' ');
}

const fire = (type, x, y, o = {}) => view.canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', bubbles: true, button: 0, ...o }));
/** Random violent drags and turns with real pointer events. Reports overlap and frame cost. */
export async function shake(id, drags = 40, seed = 1) {
  manual(); await open(id);
  const { query, DIAMETER } = await import('/js/engine.js');
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, cost = [];
  let least = 9, done = 0;
  for (let k = 0; k < drags && !g.won; k++) {
    const i = g.loose[(rnd() * g.loose.length) | 0], w = g.bodies[i].w, v = ((rnd() * w.length / 3) | 0) * 3;
    let [x, y] = view.project([w[v], w[v + 1], w[v + 2]]);
    fire('pointerdown', x, y, { button: rnd() < 0.5 ? 2 : 0 });
    const dx = (rnd() - 0.5) * 60, dy = (rnd() - 0.5) * 60;
    for (let s = 0; s < 14 && !g.won; s++) {
      fire('pointermove', x += dx, y += dy);
      const t = performance.now(); g.frame(clock += 16.7); cost.push(performance.now() - t);
      if (g.loose.length > 1) for (const j of g.loose) least = Math.min(least, query(g.bodies[j], g.others(j), DIAMETER));
    }
    fire('pointerup', x, y); done++;
    if (k % 8 === 7) await wait(0);
  }
  cost.sort((a, b) => a - b);
  return `${id}: ${done} drags, won=${g.won}, least gap ${least.toFixed(4)} of ${DIAMETER}, frame ms median ${cost[cost.length >> 1].toFixed(1)} p95 ${cost[(cost.length * 0.95) | 0].toFixed(1)}`;
}

/** Keyboard, undo/redo, wheel depth, two-finger turn, and a freed piece while a key is held. */
export async function controls() {
  manual();
  const out = [], ok = (name, v) => out.push(`${v ? 'ok' : 'FAIL'} ${name}`), key = (type, code, o = {}) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, ...o }));
  const pose = i => [...g.bodies[i].p, ...g.bodies[i].q].map(v => v.toFixed(3)).join(), near = (a, b) => a.split(',').every((v, k) => Math.abs(v - b.split(',')[k]) < 0.06);
  await open('antlers');
  const s = g.selected, p0 = pose(s);
  key('keydown', 'ArrowDown'); tick(12); key('keyup', 'ArrowDown'); tick(1);
  const p1 = pose(s); ok('arrow key moves the piece', p0 !== p1); ok('one move logged', g.moves === 1 && g.past.length === 1);
  key('keydown', 'ArrowLeft', { shiftKey: true }); tick(12); key('keyup', 'ArrowLeft'); tick(1);
  ok('shift+arrow turns it', g.bodies[s].q.some((v, k) => Math.abs(v - +p1.split(',')[3 + k]) > 0.01));
  g.undo(); tick(60); g.undo(); tick(60); ok('undo returns to the start', near(pose(s), p0));
  g.redo(); tick(60); ok('redo goes forward again', near(pose(s), p1));
  g.undo(); tick(60);
  const w = g.bodies[s].w; let [x, y] = view.project([w[9], w[10], w[11]]);
  const z0 = g.bodies[s].p[2];
  fire('pointerdown', x, y); view.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, cancelable: true })); tick(14); fire('pointerup', x, y);
  ok('wheel while dragging changes depth', Math.abs(g.bodies[s].p[2] - z0) > 0.03);
  await open('antlers');
  [x, y] = view.project([g.bodies[s].w[9], g.bodies[s].w[10], g.bodies[s].w[11]]);
  const q0 = g.bodies[s].q.slice(), two = { pointerType: 'touch' };
  fire('pointerdown', x, y, two); fire('pointerdown', x + 80, y, { ...two, pointerId: 2 });
  for (let k = 1; k <= 10; k++) { fire('pointermove', x + 80 - k * 3, y + k * 7, { ...two, pointerId: 2 }); tick(2); }
  fire('pointerup', x, y, two); fire('pointerup', x, y, { ...two, pointerId: 2 });
  ok('two fingers twist the piece', g.bodies[s].q.some((v, k) => Math.abs(v - q0[k]) > 0.03)); ok('nothing left held', !g.act && !g.fingers.size);
  await open('trio');
  const f = g.selected; g.ask(true); while (!g.auto) { tick(1); await wait(5); }
  const keys = g.auto.keys; g.auto = null; g.bodies[f].setPose(keys.at(-12).slice(0, 3), keys.at(-12).slice(3));
  const c = view.axes().up; void c;
  for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'BracketLeft', 'BracketRight']) { if (g.loose.length < 3) break; key('keydown', k); tick(90); if (g.loose.length === 3) key('keyup', k); else { const n = g.loose.length; tick(60); ok('freed piece is let go while the key is still down', n === 2 && !g.nudge && !g.won); key('keyup', k); } }
  ok('three-piece level drops to two', g.loose.length === 2);
  return out.join('\n');
}
