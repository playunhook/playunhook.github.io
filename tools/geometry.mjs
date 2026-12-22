// Prints each wire's size and how close it comes to itself (must be at least one diameter).
import { Shape } from '../js/engine.js';
import { SHAPES, wire } from '../js/shapes.js';
export function selfGap(name) {
  const f = wire(name, true), F = [0];
  for (let i = 1; i < f.length; i++) F.push(F[i - 1] + Math.hypot(...f[i].map((v, j) => v - f[i - 1][j])));
  let min = 9;
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) {
    const g = F[j] - F[i];
    if (g < 0.65 || (SHAPES[name].closed && F.at(-1) - g < 0.65)) continue;
    min = Math.min(min, Math.hypot(f[i][0] - f[j][0], f[i][1] - f[j][1], f[i][2] - f[j][2]));
  }
  return min;
}
if (process.argv[1].endsWith('geometry.mjs')) for (const k in SHAPES) {
  const s = new Shape(wire(k));
  console.log(k.padEnd(10), 'points', s.n, 'length', s.length.toFixed(2), 'reach', s.reach.toFixed(2), 'self gap', selfGap(k).toFixed(3));
}
