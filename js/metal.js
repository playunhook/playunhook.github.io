// Turns wires into polished metal: tube meshes, a small photo studio to reflect, and finishes.
import * as THREE from 'three';
import { RADIUS } from './engine.js';

/** Sweeps a circle along the wire, with flat cut ends and a small bevel like real cut rod. */
export function tube(points, closed, centre, radius = RADIUS, sides = 18) {
  const P = points.map(p => new THREE.Vector3(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2])), n = P.length;
  const T = P.map((_, i) => {
    const a = i ? P[i - 1] : closed ? P[n - 2] : P[0], b = i < n - 1 ? P[i + 1] : closed ? P[1] : P[n - 1];
    return b.clone().sub(a).normalize();
  });
  const pos = [], nor = [], idx = [], N = new THREE.Vector3(1, 0, 0), B = new THREE.Vector3(), v = new THREE.Vector3();
  if (Math.abs(T[0].x) > 0.8) N.set(0, 1, 0);
  const ring = (c, t, r, tilt) => {                     // tilt: -1 faces back, 0 sideways, 1 faces forward
    N.addScaledVector(t, -N.dot(t)).normalize(); B.crossVectors(t, N);
    const side = Math.sqrt(1 - tilt * tilt);
    for (let k = 0; k <= sides; k++) {
      const a = k / sides * Math.PI * 2;
      v.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      pos.push(c.x + v.x * r, c.y + v.y * r, c.z + v.z * r);
      nor.push(v.x * side + t.x * tilt, v.y * side + t.y * tilt, v.z * side + t.z * tilt);
    }
  };
  const cap = (c, t, s) => {                            // rings from the rim inwards
    const at = d => c.clone().addScaledVector(t, s * d * radius);
    return [[at(0.62), radius, 0], [at(0.62), radius, 0.35 * s], [at(0.85), radius * 0.8, 0.8 * s], [at(0.85), radius * 0.8, s], [at(0.85), 1e-4, s]];
  };
  if (!closed) for (const [c, r, tilt] of cap(P[0], T[0], -1).reverse()) ring(c, T[0], r, tilt);
  P.forEach((p, i) => ring(p, T[i], radius, 0));
  if (!closed) for (const [c, r, tilt] of cap(P[n - 1], T[n - 1], 1)) ring(c, T[n - 1], r, tilt);
  const w = sides + 1, rows = pos.length / 3 / w;
  for (let i = 0; i + 1 < rows; i++) for (let k = 0; k < sides; k++) {
    const a = i * w + k, b = a + w;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** A product-photo studio: bright softboxes for highlights, dark cards for edges, coloured walls. */
export function studio(renderer, wall) {
  const s = new THREE.Scene(), c = new THREE.Color(wall);
  const box = (w, h, d, x, y, z, col, k = 1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: c.clone().lerp(new THREE.Color('#dfe6f2'), 0.72).multiplyScalar(0.5), side: THREE.BackSide })));
  box(12, 7, 0.1, 0, 11, 3, '#ffffff', 7);
  box(3, 11, 0.1, -11, 3, 5, '#ffffff', 5);
  box(2, 9, 0.1, 11, 2, 3, '#fff3dc', 4);
  box(7, 1.2, 0.1, 3, 3, 12, '#ffffff', 2.5);
  box(5, 12, 0.1, -9, 0, -8, '#17130c', 1);
  box(5, 12, 0.1, 9, -1, -8, '#17130c', 1);
  box(3, 8, 0.1, -5, -3, 11, '#1c170f', 1);
  box(3, 8, 0.1, 7, -2, 9, '#1c170f', 1);
  box(16, 16, 0.1, 0, -12, 0, wall, 0.4);
  box(4, 14, 0.1, -13, 0, -1, '#0e0c0a', 1);
  box(4, 14, 0.1, 13, 0, -2, '#0e0c0a', 1);
  box(14, 1.6, 0.1, 0, -4.5, 12, '#14110d', 1);
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(s, 0.02);
  pm.dispose();
  s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  return t.texture;
}

export const FINISHES = {
  duo: { label: 'Steel and cobalt', colours: ['#e4e7ec', '#5686ff', '#ff6a9c'] },
  steel: { label: 'All steel, like the box', colours: ['#e4e7ec', '#e4e7ec', '#e4e7ec'] },
  forge: { label: 'Gunmetal and copper', colours: ['#6d727c', '#f08a5a', '#e9d9b0'] },
};
export const PIECE_NAMES = { duo: ['steel', 'blue', 'pink'], steel: ['first', 'second', 'third'], forge: ['gunmetal', 'copper', 'champagne'] };

export const metal = colour => new THREE.MeshStandardMaterial({ color: colour, metalness: 0.92, roughness: 0.15, envMapIntensity: 1.25 });
