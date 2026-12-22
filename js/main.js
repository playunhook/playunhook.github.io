// Screens, buttons, saved progress. Game rules live in game.js.
import { Shape, Body } from './engine.js';
import { wire } from './shapes.js';
import { LEVELS } from './levels.js';
import { FINISHES, PIECE_NAMES } from './metal.js';
import { View } from './view.js';
import { Game } from './game.js';
import * as sound from './sound.js';

const $ = id => document.getElementById(id);
const TIERS = [
  { name: 'Easy', paper: '#ffc01f', glow: '#ffd965', ink: '#1d1608' },
  { name: 'Medium', paper: '#ff9142', glow: '#ffb27a', ink: '#24110a' },
  { name: 'Hard', paper: '#f4675c', glow: '#ff9287', ink: '#2a0b0b' },
  { name: 'Fiendish', paper: '#5b2a63', glow: '#84468c', ink: '#fff3e2' },
];
const tierOf = i => TIERS[Math.floor(i / 4)];
for (const l of LEVELS) {
  const bodies = l.pieces.map(p => new Body(new Shape(wire(p.shape)), p.pose.slice(0, 3), p.pose.slice(3)));
  l.centres = bodies.map(b => b.shape.centre);
  l.extent = [0, 1].map(k => Math.max(...bodies.flatMap(b => [...b.w].filter((_, i) => i % 3 === k).map(Math.abs))));
}
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- saved progress ----------
const KEY = 'unhook.v1';
const save = { solved: {}, finish: 'duo', sound: true, contacts: true, openAll: false };
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s === 'object') Object.assign(save, s); } catch { /* private mode */ }
if (!FINISHES[save.finish]) save.finish = 'duo';
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode */ } };
const solved = i => save.solved[LEVELS[i]?.id];
/** Solving a puzzle opens the next two, so one stubborn puzzle never blocks you. */
const isOpen = i => save.openAll || i < 2 || !!solved(i - 1) || !!solved(i - 2);
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- hint solver, off the main thread when the browser allows ----------
let worker, waiting = new Map(), ticket = 0;
async function local(job) { await new Promise(r => setTimeout(r, 60)); return (await import('./hints.js')).findWayOut(job.level, job.poses, job.loose, { budgetMs: 2500 }); }
/** Drops a search nobody is waiting for, so the next hint does not queue behind it. */
function cancel() {
  if (!waiting.size) return;
  waiting.clear();
  worker?.terminate(); worker = undefined;
}
function solve(job) {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./hint-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { waiting.get(data.id)?.ok(data); waiting.delete(data.id); };
      worker.onerror = () => { worker = null; for (const w of waiting.values()) w.ok(local(w.job)); waiting.clear(); };
    } catch { worker = null; }
  }
  if (!worker) return local(job);
  return new Promise(ok => { const id = ++ticket; waiting.set(id, { ok, job }); worker.postMessage({ id, ...job }); });
}

// ---------- game screen ----------
let index = -1, toastTimer;
const say = (text, ms = 4200) => { $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), ms); };
const touch = matchMedia('(pointer: coarse)').matches;
const coach = { move: 'Drag the ring to move it', turn: touch ? 'Pick Turn below, then drag the ring' : 'Right-drag it to turn it, or pick Turn below', look: 'Drag the background to look around' };
let learnt = new Set();
$('reload').onclick = () => location.reload();
const trouble = on => { $('trouble').hidden = !on; };
let view;
try { view = new View($('stage')); } catch (e) { trouble(true); throw e; }
view.onlost = lost => { trouble(lost); if (!lost) { if (index >= 0) game.dirty = true; else home(); } };
const game = new Game(view, {
  say, solve, cancel,
  dismiss: () => settings(false),
  pieceName: i => PIECE_NAMES[save.finish][i],
  thinking: on => { $('hint').disabled = on; $('hint').querySelector('span').textContent = on ? 'Thinking' : 'Hint'; },
  tether: ends => {
    $('tether').classList.toggle('on', !!ends);
    if (!ends) return;
    const [[x1, y1], [x2, y2]] = ends, l = $('tether').querySelector('line'), c = $('tether').querySelector('circle');
    l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
    c.setAttribute('cx', x2); c.setAttribute('cy', y2);
  },
  did: k => { if (index === 0 && !learnt.has(k)) { learnt.add(k); drawCoach(); } },
  clock: g => { $('meta').textContent = `${mmss(g.time)}, ${g.moves} ${g.moves === 1 ? 'move' : 'moves'}`; },
  change: g => { $('undo').disabled = !g.past.length; $('redo').disabled = !g.future.length; $('meta').textContent = `${mmss(g.time)}, ${g.moves} ${g.moves === 1 ? 'move' : 'moves'}`; },
  won: g => {
    const id = LEVELS[index].id, old = save.solved[id], clean = !g.hints && !g.assisted;
    if (!old || (clean && (old.helped || g.time < old.time))) save.solved[id] = { time: g.time, moves: g.moves, helped: !clean };
    keep();
    $('winTitle').textContent = g.assisted ? 'That is how it goes' : 'It’s out!';
    $('winText').textContent = g.assisted ? 'Now that you have seen it, try it with your own hands.'
      : `${mmss(g.time)} and ${g.moves} ${g.moves === 1 ? 'move' : 'moves'}${g.hints ? `, with ${g.hints} ${g.hints === 1 ? 'hint' : 'hints'}` : ', no hints'}.`
        + (Object.keys(save.solved).length === LEVELS.length ? ' That was the last one. All 16 are apart.' : '');
    $('next').hidden = index === LEVELS.length - 1;
    $('coach').hidden = true; $('toast').classList.remove('on');
    setTimeout(() => { if (game.won) { document.querySelector('.dock').hidden = true; $('pad').hidden = true; $('win').hidden = false; ($('next').hidden ? $('again') : $('next')).focus({ preventScroll: true }); } }, calm ? 0 : 900);
  },
});
function drawCoach() {
  const list = $('coach');
  if (list.hidden) return;
  list.innerHTML = Object.entries(coach).map(([k, t]) => `<li class="${learnt.has(k) ? 'done' : ''}">${t}</li>`).join('');
  if (learnt.size === 3) setTimeout(() => { list.hidden = true; if (index === 0 && !game.won) say('Now slide the ring off the hook.', 6000); }, 900);
}

function open(i, saved) {
  index = i;
  const l = LEVELS[i], t = tierOf(i), s = document.body.style;
  s.setProperty('--paper', t.paper);
  $('game').style.cssText = `--paper:${t.paper};--glow:${t.glow};--ink:${t.ink}`;
  document.body.dataset.screen = 'game';
  $('home').hidden = true; $('game').hidden = false; $('win').hidden = true; settings(false);
  document.querySelector('.dock').hidden = false; $('pad').hidden = $('padBtn').getAttribute('aria-pressed') !== 'true';
  $('name').textContent = `${i + 1}. ${l.name}`;
  $('toast').classList.remove('on');
  learnt = new Set(); $('coach').hidden = i !== 0 || !!solved(0); drawCoach();
  cancelAnimationFrame(heroRaf);
  game.contacts = save.contacts;
  game.load(l, save.finish, t.paper, saved);
  $('stage').focus({ preventScroll: true });
}
const go = hash => { if (location.hash === hash || (!hash && !location.hash)) route(); else location.hash = hash; };
function route(saved) {
  const i = LEVELS.findIndex(l => '#' + l.id === location.hash);
  if (i >= 0 && isOpen(i)) open(i, saved?.id === LEVELS[i].id ? saved : null); else home();
}

function settings(on) { $('settings').hidden = !on; $('settingsBtn').setAttribute('aria-expanded', on); }
function setMode(m) { game.mode = m; $('modeMove').setAttribute('aria-checked', m === 'move'); $('modeTurn').setAttribute('aria-checked', m === 'turn'); }
function setGrip(g) {
  game.grip = g; $('grip').setAttribute('aria-pressed', g === 'firm'); $('grip').querySelector('span').textContent = g === 'firm' ? 'Firm grip' : 'Loose grip';
}
$('back').onclick = $('all').onclick = () => go('');
$('restart').onclick = $('again').onclick = () => open(index);
$('next').onclick = () => go('#' + LEVELS[index + 1].id);
$('settingsBtn').onclick = () => settings($('settings').hidden);
$('modeMove').onclick = () => setMode('move'); $('modeTurn').onclick = () => setMode('turn');
$('grip').onclick = () => { setGrip(game.grip === 'firm' ? 'loose' : 'firm'); say(game.grip === 'firm' ? 'Firm: the piece keeps its angle while you move it.' : 'Loose: the piece swivels when it catches.'); };
$('undo').onclick = () => game.undo(); $('redo').onclick = () => game.redo();
$('hint').onclick = () => { sound.wake(); game.ask(false); };
$('solve').onclick = () => { settings(false); sound.wake(); game.ask(true); };
$('padBtn').onclick = () => { const on = $('pad').hidden; $('pad').hidden = !on; $('padBtn').setAttribute('aria-pressed', on); };

// Fine-control pad: hold to move or turn the selected piece slowly.
const A = { up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', left: 'M19 12H5M11 6l-6 6 6 6', right: 'M5 12h14M13 6l6 6-6 6',
  'turn-up': 'M6 15c0-7 12-7 12 0M12 9.500V3M9 6l3-3 3 3', 'turn-down': 'M6 9c0 7 12 7 12 0M12 14.500V21M9 18l3 3 3-3', 'turn-left': 'M15 6c-7 0-7 12 0 12M9.500 12H3M6 9l-3 3 3 3', 'turn-right': 'M9 6c7 0 7 12 0 12M14.500 12H21M18 9l3 3-3 3', 'roll-left': 'M5 12a7 7 0 1 0 2.200-5.100M5 4v4h4', 'roll-right': 'M19 12a7 7 0 1 1-2.200-5.100M19 4v4h-4' };
const label = { near: 'Pull closer to you', far: 'Push away from you', 'roll-left': 'Roll left', 'roll-right': 'Roll right' };
const cells = p => [`${p ? 'roll-left' : 'far'}`, p + 'up', `${p ? 'roll-right' : 'near'}`, p + 'left', p + 'down', p + 'right'];
$('pad').innerHTML = [['Move', ''], ['Turn', 'turn-']].map(([h, p]) => `<section><h3>${h}</h3><div>${cells(p).map(k => `<button data-hold="${k}" aria-label="${label[k] ?? `${h} ${k.replace('turn-', '')}`}" title="${label[k] ?? `${h} ${k.replace('turn-', '')}`}">${A[k] ? `<svg viewBox="0 0 24 24"><path d="${A[k]}"/></svg>` : label[k].split(' ')[0]}</button>`).join('')}</div></section>`).join('');
for (const b of $('pad').querySelectorAll('button')) {
  const k = b.dataset.hold, off = () => game.hold(k, false);
  b.onpointerdown = e => { try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } game.hold(k, true); };
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = b.onblur = off;
  b.oncontextmenu = e => e.preventDefault();
  b.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); game.hold(k, true); } };
  b.onkeyup = off;
}

const HOLD = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', BracketLeft: 'far', BracketRight: 'near', Comma: 'roll-left', Period: 'roll-right' };
const downAs = new Map();
addEventListener('keydown', e => {
  if ($('game').hidden || e.target.matches?.('input')) return;
  if (e.code === 'Escape') return settings(false);
  if (HOLD[e.code]) {
    e.preventDefault();
    if (e.repeat || downAs.has(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = (e.shiftKey && e.code.startsWith('Arrow') ? 'turn-' : '') + HOLD[e.code];
    downAs.set(e.code, k); game.hold(k, true);
    return;
  }
  // Tab steps through the pieces, then moves on to the buttons like any other control.
  if (e.code === 'Tab' && document.activeElement === $('stage') && !game.busy) {
    const at = game.loose.indexOf(game.selected) + (e.shiftKey ? -1 : 1);
    if (at >= 0 && at < game.loose.length) { e.preventDefault(); game.cycle(e.shiftKey ? -1 : 1); }
    return;
  }
  if (e.code === 'KeyZ') { e.preventDefault(); return e.shiftKey ? game.redo() : game.undo(); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const act = { KeyY: () => game.redo(), KeyH: () => $('hint').click(), KeyF: () => $('grip').click(), KeyC: () => { view.home(); game.dirty = true; }, KeyT: () => setMode(game.mode === 'move' ? 'turn' : 'move') }[e.code];
  if (act) { e.preventDefault(); act(); }
});
addEventListener('keyup', e => { const k = downAs.get(e.code); if (k) { downAs.delete(e.code); game.hold(k, false); } });
addEventListener('blur', () => { for (const k of downAs.values()) game.hold(k, false); downAs.clear(); });

$('finish').insertAdjacentHTML('beforeend', Object.entries(FINISHES).map(([k, f]) => `<label class="check"><input type="radio" name="finish" id="finish-${k}" value="${k}"> ${f.label}</label>`).join(''));
$('finish-' + save.finish).checked = true;
$('finish').onchange = e => { save.finish = e.target.value; keep(); view.paint(save.finish); game.dirty = true; };
$('sound').checked = save.sound; sound.setSound(save.sound);
$('sound').onchange = e => { save.sound = e.target.checked; keep(); sound.wake(); sound.setSound(save.sound); };
$('contacts').checked = save.contacts;
$('contacts').onchange = e => { save.contacts = game.contacts = e.target.checked; view.touch([]); game.dirty = true; keep(); };
$('openAll').checked = save.openAll;
$('openAll').onchange = e => { save.openAll = e.target.checked; keep(); drawTiers(); };

// ---------- home screen ----------
let drawHero = () => {}, heroRaf = 0, hovering = null, shoot = 0;
const upNext = () => { const i = LEVELS.findIndex((_, k) => !solved(k) && isOpen(k)); return i < 0 ? 0 : i; };
function home() {
  game.stop(); index = -1;
  document.body.dataset.screen = 'home'; document.body.style.removeProperty('--paper');
  $('game').hidden = true; $('home').hidden = false;
  const n = Object.keys(save.solved).length, i = upNext();
  $('play').textContent = n === 0 ? 'Play' : n === LEVELS.length ? 'Play again' : `Play ${LEVELS[i].name}`;
  $('progress').textContent = n ? `${n} of ${LEVELS.length} apart` : '';
  drawTiers();
  scrollTo(0, 0);
  cancelAnimationFrame(heroRaf);
  let last = -100;
  const art = LEVELS.find(l => l.id === 'horseshoes'), shot = t => view.photo($('heroArt'), art, save.finish, TIERS[0].paper, { yaw: calm ? 0.3 : 0.25 + Math.sin(t / 2600) * 0.45, pitch: calm ? 0.1 : Math.sin(t / 3700) * 0.18, dpr: Math.min(1.5, devicePixelRatio) });
  shot(0); drawHero = () => shot(0);
  const loop = t => {
    heroRaf = requestAnimationFrame(loop);
    if (t - last < 32) return;
    last = t;
    if (hovering) { hovering.a += 0.03; view.photo(hovering.c, LEVELS[hovering.i], save.finish, tierOf(hovering.i).paper, { yaw: Math.sin(hovering.a) * 0.9 }); }
    else if (scrollY < $('heroArt').offsetHeight) shot(t);
  };
  if (!calm) heroRaf = requestAnimationFrame(loop);
}
function drawTiers() {
  hovering = null;
  $('tiers').innerHTML = TIERS.map((t, k) => `<section class="tier" style="--paper:${t.paper};--ink:${t.ink}"><div><h2>${t.name}</h2><ul>${LEVELS.slice(k * 4, k * 4 + 4).map((l, j) => {
    const i = k * 4 + j, s = solved(i), openNow = isOpen(i);
    const note = s ? (s.helped ? 'Solved with help' : `Solved in ${mmss(s.time)}`) : openNow ? `${l.pieces.length} pieces` : 'Solve an earlier one to open';
    return `<li><button data-i="${i}" ${openNow ? '' : 'disabled'}><canvas></canvas><b>${i + 1}. ${l.name}</b><small>${note}</small></button></li>`;
  }).join('')}</ul></div></section>`).join('');
  const cards = [...$('tiers').querySelectorAll('button')], run = ++shoot;
  const next = i => {                                     // one photo per frame keeps the page responsive
    if (run !== shoot || !cards[i] || $('home').hidden) return;
    view.photo(cards[i].firstChild, LEVELS[i], save.finish, tierOf(i).paper, { shade: !cards[i].disabled });
    requestAnimationFrame(() => next(i + 1));
  };
  next(0);
  for (const b of cards) {
    const i = +b.dataset.i;
    b.onclick = () => go('#' + LEVELS[i].id);
    if (!calm) {
      b.onpointerenter = e => { if (e.pointerType === 'mouse' && !b.disabled) hovering = { i, c: b.firstChild, a: 0 }; };
      b.onpointerleave = () => { if (hovering?.i === i) { hovering = null; view.photo(b.firstChild, LEVELS[i], save.finish, tierOf(i).paper); } };
    }
  }
}
$('play').onclick = () => { sound.wake(); go('#' + LEVELS[upNext()].id); };

let sizing;
addEventListener('resize', () => {
  if (index >= 0) { view.resize(); game.dirty = true; }
  else { clearTimeout(sizing); sizing = setTimeout(() => { drawHero(); drawTiers(); }, 200); }
});
addEventListener('hashchange', () => route());

// Survive a republish: put the same tangle back.
const hot = window.claude?.hot;
const state = () => index >= 0 && !game.won ? { id: LEVELS[index].id, ...game.snapshot() } : {};
hot?.snapshot?.(state);
if (hot?.ready) hot.ready(d => route(d)); else route(hot?.data);
window.__unhook = { game, view, LEVELS };
