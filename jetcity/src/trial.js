// Time Trial: laps of a circuit against the clock, and against a ghost of your best lap. The
// streets are empty for it (main.js), so a good lap is down to you.
//
// A circuit is a line along roads that are already there, with checkpoints every so often along it
// that have to be taken in order (or you could cut across the fields). Times are taken to a fraction
// of a frame, where the line through a checkpoint is crossed. Each lap's recorded as it's driven
// (where you were, SAMPLE times a second); when it's your best, the recording's kept as the ghost,
// with the time at each checkpoint, which is what the gaps along the way are measured against.

import * as THREE from 'three';
import { NODES, route, routeLine, nearestRoad, KIND } from './roads.js';
import { signMesh } from './signs.js';
import { makeMarker, placeMarker, drawLabel } from './deliveries.js';
import { makeArrow, aimArrow } from './arrow.js';
import { buildCar } from './car.js';
import { loadGhost, writeGhost } from './save.js';

export const TRIAL_COLOR = 0xb98cff;
const GHOST_COLOR = 0xeaf6ff; // (not the arrow's: it's often right behind it)
const SPACING = 150; // metres between checkpoints, about
const Y_TOL = 4; // a checkpoint has to be taken at its own level
const SAMPLE = 10; // the ghost's recorded this many times a second
const Q = 20; // and kept to the nearest 1/Q of a metre
// each circuit: the intersections it goes through in turn (named by two of their streets, so the
// map can be rebuilt without renumbering it), back to the first; the line between them follows
// the streets (by the shortest way, which way the one-ways go or not: the streets are empty)
export const CIRCUITS = {
  // (the ids are the ones the saves keep: Bridge City's circuits')
  // along the waterfront: up Alaskan Way past the piers, round the shore on Elliott, back across
  // Lower Queen Anne on Mercer and down 1st through Belltown, Pike Place and Pioneer Square
  triangle: { name: 'The Waterfront', laps: 2, via: [
    ['Alaskan Way', 'S King Street'], ['Alaskan Way', 'Pike Street'], ['Elliott Avenue', 'Denny Way'], ['10th Avenue W', 'Mercer Street'],
    ['Queen Anne Avenue N', 'Mercer Street'], ['1st Avenue', 'Denny Way'], ['1st Avenue', 'Pike Street'], ['1st Avenue S', 'S King Street'],
  ] },
  // up Queen Anne Avenue to the top of the hill, along McGraw, back down Aurora with a jog on Highland and Roy
  sisters: { name: 'Queen Anne Hill', laps: 2, via: [
    ['Queen Anne Avenue N', 'Mercer Street'], ['Queen Anne Avenue N', 'W McGraw Street'], ['Aurora Avenue N', 'W McGraw Street'],
    ['Aurora Avenue N', 'W Highland Drive'], ['4th Avenue N', 'W Highland Drive'], ['4th Avenue N', 'Roy Street'], ['Aurora Avenue N', 'Roy Street'],
    ['Aurora Avenue N', 'Mercer Street'],
  ] },
  // up Westlake to the lake, along its shore on Valley, up Broadway on Capitol Hill and down Pine into town
  southside: { name: 'Lake Union', laps: 2, via: [
    ['Westlake Avenue N', 'Denny Way'], ['Westlake Avenue N', 'Valley Street'], ['Broadway E', 'Valley Street'], ['Broadway', 'Pine Street'],
    ['8th Avenue', 'Pine Street'], ['8th Avenue', 'Denny Way'],
  ] },
};
// the intersection of two named streets
export function crossing(a, b) {
  const n = NODES.find((n) => n.ends.some(({ e }) => e.name === a) && n.ends.some(({ e }) => e.name === b));
  if (!n) console.warn('no crossing', a, b);
  return n ? n.id : 0;
}


// m:ss.hh
export const lapTime = (s) => {
  const h = Math.round(s * 100), m = Math.floor(h / 6000);
  return `${m}:${String(Math.floor(h / 100) % 60).padStart(2, '0')}.${String(h % 100).padStart(2, '0')}`;
};
export const gap = (s) => `${s < 0 ? '−' : '+'}${Math.abs(s).toFixed(2)}`;

export class Trial {
  constructor(scene, { city }) {
    this.scene = scene;
    this.city = city;
    // ---------- the circuits: their lines, by road from each intersection to the next ----------
    const lines = {};
    for (const [id, c] of Object.entries(CIRCUITS)) {
      const steps = [];
      const via = c.via.map(([a, b]) => crossing(a, b));
      for (let k = 0; k < via.length; k++) {
        const r = route(via[k], via[(k + 1) % via.length], { alleys: false });
        if (r) steps.push(...r);
      }
      const pts = [];
      for (const p of routeLine(steps)) {
        const n = nearestRoad(p.x, p.z, (e) => e.kind === KIND.street);
        pts.push({ x: p.x, z: p.z, y: city.groundAt(p.x, p.z), r: (n ? n.e.hw : 6) + 2.5 });
      }
      // (in 5 m steps, so the checkpoints land where they should)
      const fine = [];
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5));
        for (let j = 0; j < n; j++) {
          const x = a.x + ((b.x - a.x) * j) / n, z = a.z + ((b.z - a.z) * j) / n;
          fine.push({ x, z, y: city.groundAt(x, z), r: a.r }); // (its own height: on a hill the next point can be a block on)
        }
      }
      fine.push(pts[pts.length - 1]);
      // start a little way along the first street, not in the intersection
      const k0 = Math.min(6, fine.length - 1);
      lines[id] = [...fine.slice(k0), ...fine.slice(1, k0 + 1)];
    }
    this.circuits = Object.fromEntries(Object.entries(CIRCUITS).map(([id, c]) => [id, this.layOut(id, c, lines[id])]));

    // ---------- the line: a gantry over the street and a chequered strip across it ----------
    const g = (this.line = new THREE.Group());
    const post = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
    this.posts = [-1, 1].map((sx) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 8.4, 0.3).translate(0, 3.4, 0), post);
      g.add(m);
      return m;
    });
    this.beam = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 0.3).translate(0, 7.2, 0), post);
    g.add(this.beam);
    const sign = signMesh('🏁  START');
    sign.scale.set(1.3, 1.3, 1);
    sign.rotation.y = Math.PI; // (you come at it from behind: its face looks back down the line)
    sign.position.set(0, 6.4, -0.2);
    g.add(sign);
    const c = document.createElement('canvas');
    [c.width, c.height] = [34, 4];
    const ctx = c.getContext('2d');
    for (let i = 0; i < 34; i++) for (let j = 0; j < 4; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#f4f4ef' : '#1b1d21';
      ctx.fillRect(i, j, 1, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 2).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.strip.position.y = 0.04;
    g.add(this.strip);
    g.visible = false;
    scene.add(g);

    this.marker = makeMarker(scene, TRIAL_COLOR);
    this.arrow = makeArrow(scene, TRIAL_COLOR);
    this.events = []; // { type: 'split' | 'lap' | 'finish', ... } since the game last read them
    this.circuit = null;
  }

  // a circuit from its line: how long it is, and its checkpoints, the last of them the finish line
  layOut(id, { name, laps }, pts) {
    const line = [];
    let s = 0;
    for (const p of pts) {
      const q = line[line.length - 1], d = q ? Math.hypot(p.x - q.x, p.z - q.z) : 0;
      if (q && d < 0.5) continue;
      s += d;
      line.push({ ...p, s });
    }
    const n = Math.round(s / SPACING), cps = [];
    for (let k = 1; k <= n; k++) {
      const i = k === n ? line.length - 1 : line.findIndex((p) => p.s >= (s * k) / n);
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z);
      const p = line[i];
      cps.push({ x: p.x, z: p.z, y: p.y, r: p.r, w: p.w ?? p.r, fx: (b.x - a.x) / l, fz: (b.z - a.z) / l });
    }
    return { id, name, laps, line, length: s, cps };
  }

  // a new run of circuit id, from the line (racing: in a Race, where there's no ghost)
  reset(id, racing = false) {
    const c = (this.circuit = this.circuits[id] ?? this.circuits.triangle);
    this.placeLine(c);
    this.lap = 1;
    this.at = 0; // the next checkpoint
    this.t = 0; // this lap's time
    this.times = [];
    this.splits = [];
    this.rec = [];
    this.delta = null; // how far ahead of or behind the best lap you were, at the last checkpoint
    this.was = null;
    this.racing = racing;
    this.ghost = racing ? null : loadGhost(c.id, c.cps.length);
    this.line.visible = true;
    this.showGhost();
    this.show();
    return c;
  }

  // the gantry and the chequered strip, across the start of circuit c
  placeLine(c) {
    const p = c.line[0], q = c.line[Math.min(2, c.line.length - 1)], w = p.r - 1.5;
    this.line.position.set(p.x, p.y, p.z);
    this.line.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
    this.posts.forEach((m, k) => (m.position.x = (k ? 1 : -1) * w));
    this.beam.scale.x = w * 2;
    this.strip.scale.x = w * 2;
  }

  hide() {
    this.circuit = null;
    this.line.visible = this.marker.group.visible = this.arrow.visible = false;
    if (this.ghostCar) this.ghostCar.visible = false;
  }

  // the best lap's car, see-through and all one shape (so it's one thing to draw)
  showGhost() {
    const style = this.ghost?.style;
    if (this.ghostCar && this.ghostCar.name !== style) {
      this.scene.remove(this.ghostCar);
      this.ghostCar.geometry.dispose();
      this.ghostCar = null;
    }
    if (!style) return;
    if (!this.ghostCar) {
      const { group } = buildCar(style), pos = [], nrm = [];
      group.updateMatrixWorld(true);
      group.traverseVisible((m) => {
        if (!m.isMesh || m.material.blending === THREE.AdditiveBlending) return;
        const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
        for (const v of g.attributes.position.array) pos.push(v);
        for (const v of g.attributes.normal.array) nrm.push(v);
        g.dispose();
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      this.ghostCar = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: GHOST_COLOR, emissive: GHOST_COLOR, emissiveIntensity: 0.35, transparent: true, opacity: 0.5 }));
      this.ghostCar.name = style;
      this.ghostCar.rotation.order = 'YXZ';
      this.scene.add(this.ghostCar);
    }
    this.ghostCar.visible = false;
  }

  // where the ghost is, t seconds into its lap: { x, y, z, facing, pitch }, or null once it's home
  ghostAt(t) {
    const p = this.ghost?.pts;
    if (!p) return null;
    const n = p.length / 4, f = t * SAMPLE, k = Math.floor(f), u = f - k;
    if (k + 1 >= n) return null;
    const a = k * 4, b = a + 4, mix = (o) => (p[a + o] + (p[b + o] - p[a + o]) * u) / Q;
    const turn = Math.atan2(Math.sin((p[b + 3] - p[a + 3]) / 100), Math.cos((p[b + 3] - p[a + 3]) / 100));
    const run = Math.hypot(p[b] - p[a], p[b + 2] - p[a + 2]);
    return { x: mix(0), y: mix(1), z: mix(2), facing: p[a + 3] / 100 + turn * u, pitch: run > 2 ? Math.atan2(p[b + 1] - p[a + 1], run) : 0 };
  }

  // the marker at the next checkpoint
  show() {
    const c = this.circuit, cp = c.cps[this.at], last = this.at === c.cps.length - 1, m = this.marker;
    this.cp = cp;
    m.group.visible = true;
    placeMarker(m, cp);
    const k = cp.r / 5;
    m.column.scale.set(k, 1, k);
    m.pad.scale.set(k, 1, k);
    drawLabel(m.label, last ? (this.lap === c.laps ? 'Finish' : `Lap ${this.lap + 1}`) : `${this.at + 1} of ${c.cps.length}`, c.name, m.color);
  }

  // car: yours; style: which it is (for the ghost)
  update(dt, car, time, style) {
    const c = this.circuit;
    if (!c) return;
    const p = car.pos, cp = this.cp, m = this.marker;
    m.sprite.position.y = 9 + Math.sin(time * 2) * 0.4;
    m.ring.scale.setScalar(0.85 + Math.sin(time * 4) * 0.15);
    // (the glow fades away as you come up to it: it's as wide as the road, and would fill the view)
    const far = Math.max(0, Math.min(1, (Math.hypot(p.x - cp.x, p.z - cp.z) - 25) / 45));
    m.column.material.opacity = 0.35 * far;
    m.fill.material.opacity = 0.18 * far;
    m.column.visible = m.fill.visible = m.sprite.visible = far > 0;
    // record where you are (at each tenth of a second this frame went past)
    const t0 = this.t, w = this.was ?? { x: p.x, y: p.y, z: p.z };
    this.t += dt;
    for (let k = Math.ceil(t0 * SAMPLE - 1e-9); k < this.t * SAMPLE - 1e-9; k++) {
      if (this.rec.length / 4 !== k) continue;
      const u = dt > 0 ? (k / SAMPLE - t0) / dt : 0;
      this.rec.push(Math.round((w.x + (p.x - w.x) * u) * Q), Math.round((w.y + (p.y - w.y) * u) * Q), Math.round((w.z + (p.z - w.z) * u) * Q), Math.round(car.facing * 100));
    }
    // through the checkpoint: near enough to its middle, and past the line across it
    const past = (q) => (q.x - cp.x) * cp.fx + (q.z - cp.z) * cp.fz;
    const now = past(p);
    if (now >= 0 && Math.hypot(p.x - cp.x, p.z - cp.z) < cp.w && Math.abs(p.y - cp.y) < Y_TOL) {
      // when, within the frame
      const before = past(w), over = before < 0 ? (dt * now) / (now - before) : 0, t = this.t - over;
      this.splits.push(t);
      const best = this.ghost?.splits[this.at];
      this.delta = best != null ? t - best : null;
      if (this.at < c.cps.length - 1) {
        this.at++;
        this.events.push({ type: 'split', delta: this.delta });
      } else this.finishLap(t, over, style, p, car);
      if (this.circuit) this.show();
    }
    this.was = { x: p.x, y: p.y, z: p.z };
    this.arrow.visible = true;
    aimArrow(this.arrow, car, this.cp, dt);
    // the ghost (out of the way when it's right on top of you)
    const g = this.ghostCar, at = g && this.ghostAt(this.t);
    if (g) {
      g.visible = !!at;
      if (at) {
        g.position.set(at.x, at.y, at.z);
        g.rotation.set(-at.pitch, at.facing, 0);
        g.material.opacity = Math.min(0.5, 0.08 + Math.hypot(at.x - p.x, at.z - p.z) * 0.04);
      }
    }
  }

  // over the line at t (over: how much of this frame's left, which is the next lap's)
  finishLap(t, over, style, p, car) {
    const c = this.circuit, best = !this.racing && (!this.ghost || t < this.ghost.time), delta = this.ghost ? t - this.ghost.time : null;
    this.times.push(t);
    if (best) {
      this.rec.push(Math.round(p.x * Q), Math.round(p.y * Q), Math.round(p.z * Q), Math.round(car.facing * 100));
      this.ghost = { style, time: t, splits: this.splits, pts: this.rec };
      writeGhost(c.id, this.ghost);
      this.showGhost();
    }
    const done = this.lap === c.laps;
    this.events.push({ type: 'lap', lap: this.lap, time: t, delta, best }, ...(done ? [{ type: 'finish' }] : []));
    if (done) return;
    this.lap++;
    this.at = 0;
    this.t = over;
    this.splits = [];
    this.rec = [Math.round(p.x * Q), Math.round(p.y * Q), Math.round(p.z * Q), Math.round(car.facing * 100)];
  }

  distance(car) {
    return this.cp ? Math.hypot(this.cp.x - car.pos.x, this.cp.z - car.pos.z) : 0;
  }

  // the minimap: the way round, and the ghost
  drawMap(ctx, tx, tz, k) {
    if (!this.circuit) return;
    ctx.strokeStyle = 'rgba(185, 140, 255, 0.75)';
    ctx.lineWidth = Math.max(3, 4 * k);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.circuit.line.forEach((p, i) => (i ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z))));
    ctx.stroke();
    if (!this.ghostCar?.visible) return;
    const g = this.ghostCar.position;
    ctx.beginPath();
    ctx.arc(tx(g.x), tz(g.z), 7, 0, Math.PI * 2);
    ctx.fillStyle = '#eaf6ff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#4b3a78';
    ctx.stroke();
  }

  // a circuit's shape, for its button: an SVG the same way up as the minimap
  outline(id) {
    const pts = this.circuits[id].line.filter((_, k) => k % 4 === 0), xs = pts.map((p) => -p.x), zs = pts.map((p) => -p.z);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), k = 40 / Math.max(x1 - x0, z1 - z0);
    const at = (p) => `${(24 + (-p.x - (x0 + x1) / 2) * k).toFixed(1)},${(24 + (-p.z - (z0 + z1) / 2) * k).toFixed(1)}`;
    return `<svg class="circuit" viewBox="0 0 48 48" aria-hidden="true"><polygon points="${pts.map(at).join(' ')}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>`;
  }
}
