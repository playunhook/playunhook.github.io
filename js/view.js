// Everything three.js: the stage, piece meshes, highlights, ghosts, contact marks, and thumbnails.
import * as THREE from 'three';
import { RADIUS, qNorm } from './engine.js';
import { SHAPES, wire } from './shapes.js';
import { tube, studio, metal, FINISHES } from './metal.js';

const V = (...a) => new THREE.Vector3(...a);
const geo = new Map();
/** Meshes share geometry; `fat` is the slightly larger shell used for the outline. */
export function geometry(name, centre, fat = 0) {
  const key = name + fat;
  if (!geo.has(key)) geo.set(key, tube(wire(name, true), SHAPES[name].closed, centre, RADIUS + fat, fat ? 10 : 18));
  return geo.get(key);
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 0.95;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
    this.sun = this.light(this.scene, 3.4);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.3 }));
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
    this.envs = new Map();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.onlost?.(true); });
    canvas.addEventListener('webglcontextrestored', () => {     // baked reflections do not survive; bake them again
      this.lost = false; this.envs.clear();
      if (this.wall) this.scene.environment = this.env(this.wall);
      this.onlost?.(false);
    });
    this.pieces = [];
    this.marks = Array.from({ length: 8 }, () => {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot(), depthTest: false, transparent: true, sizeAttenuation: true }));
      m.scale.setScalar(0.26); m.visible = false; m.renderOrder = 5; this.scene.add(m);
      return m;
    });
    this.home();
  }
  light(scene, reach) {
    const s = new THREE.DirectionalLight('#ffffff', 2.6);
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    Object.assign(s.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 22 });
    s.shadow.normalBias = 0.03; s.shadow.radius = 5;
    s.position.set(-2, 10, 4);
    scene.add(s);
    return s;
  }
  env(wall) {
    if (!this.envs.has(wall)) this.envs.set(wall, studio(this.renderer, wall));
    return this.envs.get(wall);
  }
  // ---------- camera ----------
  home() { this.yaw = 0; this.pitch = 0.16; this.zoom = 1; this.aim(); }
  aim() {
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
    this.zoom = Math.max(0.45, Math.min(1.8, this.zoom));
    const fit = 2.75 / Math.tan(this.camera.fov * Math.PI / 360) / Math.min(1, this.camera.aspect * 1.05) * this.zoom;
    const c = Math.cos(this.pitch);
    this.camera.position.set(Math.sin(this.yaw) * c * fit, Math.sin(this.pitch) * fit, Math.cos(this.yaw) * c * fit);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
  }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Lift the puzzle a little, clear of the dock.
    this.camera.setViewOffset(w, h, 0, h * 0.035, w, h);
    this.aim();
  }
  axes() {
    const m = this.camera.matrixWorld.elements;
    return { right: [m[0], m[1], m[2]], up: [m[4], m[5], m[6]], back: [m[8], m[9], m[10]] };
  }
  ray(x, y) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = V(x / w * 2 - 1, 1 - y / h * 2, 0.5).unproject(this.camera), o = this.camera.position;
    return { o: o.toArray(), d: v.sub(o).normalize().toArray() };
  }
  project(p) {
    const v = V(...p).project(this.camera);
    return [(v.x + 1) / 2 * this.canvas.clientWidth, (1 - v.y) / 2 * this.canvas.clientHeight];
  }
  // ---------- pieces ----------
  load(bodies, names, finish, wall) {
    for (const p of this.pieces) { this.scene.remove(p.mesh, p.line); p.mesh.material.dispose(); p.line.material.dispose(); }
    this.hideGhost();
    this.scene.environment = this.env(wall);
    this.wall = wall;
    this.pieces = bodies.map((b, i) => {
      const mesh = new THREE.Mesh(geometry(names[i], b.shape.centre), metal(FINISHES[finish].colours[i]));
      mesh.castShadow = mesh.receiveShadow = true;
      const line = new THREE.Mesh(geometry(names[i], b.shape.centre, 0.035), new THREE.MeshBasicMaterial({ color: '#fffdf5', side: THREE.BackSide, toneMapped: false }));
      line.visible = false;
      this.scene.add(mesh, line);
      return { mesh, line, name: names[i], centre: b.shape.centre };
    });
    this.sync(bodies);
    this.floor.position.y = -2.7; this.floor.rotation.x = -Math.PI / 2;
  }
  paint(finish) { this.pieces.forEach((p, i) => p.mesh.material.color.set(FINISHES[finish].colours[i])); }
  sync(bodies) {
    bodies.forEach((b, i) => {
      const { mesh, line } = this.pieces[i];
      mesh.position.set(...b.p); mesh.quaternion.set(...b.q);
      line.position.copy(mesh.position); line.quaternion.copy(mesh.quaternion);
    });
  }
  outline(selected, hover) {
    this.pieces.forEach((p, i) => { p.line.visible = i === selected || i === hover; p.line.material.color.set(i === selected ? '#fffdf5' : '#1d1608'); });
  }
  touch(points) {
    this.marks.forEach((m, i) => { m.visible = !!points[i]; if (points[i]) m.position.set(...points[i]); });
  }
  showGhost(i) {
    this.hideGhost();
    const p = this.pieces[i];
    this.ghost = new THREE.Mesh(geometry(p.name, p.centre), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.5, transparent: true, opacity: 0.6, depthWrite: true }));
    this.ghost.renderOrder = 3;
    this.scene.add(this.ghost);
  }
  poseGhost(k, opacity) { this.ghost.position.set(k[0], k[1], k[2]); this.ghost.quaternion.set(...qNorm(k.slice(3))); this.ghost.material.opacity = opacity; }
  hideGhost() { if (this.ghost) { this.scene.remove(this.ghost); this.ghost.material.dispose(); this.ghost = null; } }
  render() { if (!this.lost) this.renderer.render(this.scene, this.camera); }

  // ---------- thumbnails: a product photo, lit from the upper left, shot against paper ----------
  photo(canvas, level, finish, wall, { yaw = 0, pitch = 0, dpr = Math.min(2, devicePixelRatio), shade = true } = {}) {
    if (!this.set) {
      this.set = new THREE.Scene();
      this.setSun = this.light(this.set, 3); this.setSun.position.set(-2.4, 4, 10);
      const paper = this.paper = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.26 }));
      paper.position.z = -1.35; paper.receiveShadow = true; this.set.add(paper);
      this.group = new THREE.Group(); this.set.add(this.group);
      this.lens = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
    }
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h || this.lost) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    for (const m of this.group.children) m.material.dispose();
    this.group.clear();
    this.set.environment = this.env(wall);
    for (const [i, p] of level.pieces.entries()) {
      const m = new THREE.Mesh(geometry(p.shape, level.centres[i]), metal(FINISHES[finish].colours[i]));
      m.position.set(...p.pose.slice(0, 3)); m.quaternion.set(...qNorm(p.pose.slice(3)));
      m.castShadow = m.receiveShadow = true; this.group.add(m);
    }
    this.paper.visible = shade;
    this.group.rotation.set(pitch, yaw, 0);
    // Frame each puzzle by its own size, so small ones are not lost.
    const e = level.extent, half = Math.tan(this.lens.fov * Math.PI / 360);
    this.lens.aspect = w / h; this.lens.position.set(0.1, -0.12, 1 + Math.max(e[1] + 0.45, (e[0] + 0.45) / this.lens.aspect) / half); this.lens.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.renderer.render(this.set, this.lens);
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, w, h);
    c.drawImage(this.canvas, 0, 0);
  }
}

let dotTex;
function dot() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 22, 0, 7); g.fill();
  g.fillStyle = '#ff3b1f'; g.beginPath(); g.arc(32, 32, 15, 0, 7); g.fill();
  dotTex = new THREE.CanvasTexture(c); dotTex.colorSpace = THREE.SRGBColorSpace;
  return dotTex;
}
