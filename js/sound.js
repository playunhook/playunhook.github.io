// All sound is synthesised: small steel rods ring at a few inharmonic partials.
let ctx, out, noise, scrape, on = true;
const PARTIALS = [[1, 1], [2.76, 0.6], [5.4, 0.35], [8.93, 0.18]];

export function wake() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext ?? window.webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC();
    out = ctx.createGain(); out.gain.value = on ? 0.5 : 0; out.connect(ctx.destination);
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noise = buf;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = buf; src.loop = true; f.type = 'bandpass'; f.frequency.value = 3400; f.Q.value = 2.5;
    scrape = ctx.createGain(); scrape.gain.value = 0;
    src.connect(f).connect(scrape).connect(out); src.start();
  } catch { ctx = null; }
}
export const setSound = v => { on = v; if (ctx) out.gain.setTargetAtTime(v ? 0.5 : 0, ctx.currentTime, 0.02); };

function ring(freq, vol, decay, when = 0) {
  const t = ctx.currentTime + when;
  PARTIALS.forEach(([m, a], i) => {
    if (freq * m > 15000) return;                       // above hearing, and above some devices' limit
    const o = ctx.createOscillator(), g = ctx.createGain(), d = decay / (1 + i * 0.9);
    o.frequency.value = freq * m;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol * a, t + 0.002);
    g.gain.exponentialRampToValueAtTime(1e-4, t + d);
    o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.02);
  });
}
let last = 0;
/** Two wires touching. Longer wires ring lower; `force` is 0..1. */
export function clink(force, length = 6) {
  if (!ctx || ctx.currentTime - last < 0.05) return;
  last = ctx.currentTime;
  ring((9200 / length) * (0.94 + Math.random() * 0.12), 0.05 + 0.2 * Math.min(1, force), 0.18 + 0.4 * Math.min(1, force));
}
/** Continuous rubbing noise, driven every frame by sliding speed. */
export const rub = speed => { if (ctx) scrape.gain.setTargetAtTime(Math.min(0.05, speed * 0.04), ctx.currentTime, 0.03); };
export const freed = () => { if (ctx) [784, 1175, 1568, 2349].forEach((f, i) => ring(f, 0.16, 1.4, i * 0.09)); };
export const tick = () => { if (ctx) ring(2600, 0.04, 0.06); };
