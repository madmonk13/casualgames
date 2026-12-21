// Time Trial: laps of a circuit against the clock, and against a ghost of your best lap. The
// streets are empty for it (main.js), so a good lap is down to you.
//
// A circuit is a line along roads that are already there, with checkpoints every so often along it
// that have to be taken in order (or you could cut across the fields). Times are taken to a fraction
// of a frame, where the line through a checkpoint is crossed. Each lap's recorded as it's driven
// (where you were, SAMPLE times a second); when it's your best, the recording's kept as the ghost,
// with the time at each checkpoint, which is what the gaps along the way are measured against.

import * as THREE from 'three';
import { ROAD_W, TUNNEL_X, HIGHWAY_HW, HIGHWAY_Z } from './city.js';
import { HARBOR_ROAD_Z, signMesh } from './harbor.js';
import { along, HR_HW, HR_LEN } from './harborroad.js';
import { spurAlong, SPUR_LEN } from './links.js';
import { makeMarker, placeMarker, drawLabel } from './deliveries.js';
import { makeArrow, aimArrow } from './arrow.js';
import { buildCar } from './car.js';
import { loadGhost, writeGhost } from './save.js';

export const TRIAL_COLOR = 0xb98cff;
const GHOST_COLOR = 0xeaf6ff; // (not the arrow's: it's often right behind it)
const LINE_Z = -52; // the start and finish line, across the tunnel's street, heading north
const SPACING = 150; // metres between checkpoints, about
const RIGHT = HIGHWAY_HW / 2; // how far right of the highway's middle its line runs
const Y_TOL = 4; // a checkpoint has to be taken at its own level
const SAMPLE = 10; // the ghost's recorded this many times a second
const Q = 20; // and kept to the nearest 1/Q of a metre
export const CIRCUITS = {
  harbor: { name: 'Harbor Loop', laps: 3 }, // up onto the highway, down the coast, and back up through the tunnel
  tour: { name: 'Grand Tour', laps: 2 }, // the highway, the spur, Maple Grove, Harbor Road and the tunnel
};

// m:ss.hh
export const lapTime = (s) => {
  const h = Math.round(s * 100), m = Math.floor(h / 6000);
  return `${m}:${String(Math.floor(h / 100) % 60).padStart(2, '0')}.${String(h % 100).padStart(2, '0')}`;
};
export const gap = (s) => `${s < 0 ? '−' : '+'}${Math.abs(s).toFixed(2)}`;

export class Trial {
  constructor(scene, { city, highway, suburb, links }) {
    this.scene = scene;
    this.city = city;
    const street = (name) => suburb.streets.find((s) => s.name === name).pts;
    const on = (w) => (p) => ({ x: p.x, z: p.z, y: p.h ?? p.y ?? city.groundAt(p.x, p.z), r: w });
    const ground = on(ROAD_W / 2 + 2.5), local = on(9);
    // (the highway's is down the middle of the right-hand lanes: there are lamps along the median. Either side counts)
    const hw = highway.pts.map((p) => ({ x: p.x + p.rx * RIGHT, z: p.z + p.rz * RIGHT, y: p.h, r: HIGHWAY_HW - RIGHT, w: HIGHWAY_HW + RIGHT }));
    // ---------- the pieces: north up the tunnel's street to the ramp, and back up from the quay ----------
    const straight = (x0, z0, x1, z1) => {
      const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 5);
      return Array.from({ length: n + 1 }, (_, k) => ground({ x: x0 + ((x1 - x0) * k) / n, z: z0 + ((z1 - z0) * k) / n }));
    };
    const out = straight(TUNNEL_X, LINE_Z, TUNNEL_X, HIGHWAY_Z), home = straight(TUNNEL_X, HARBOR_ROAD_Z, TUNNEL_X, LINE_Z);
    const quay = hw[hw.length - 1];
    // off the highway down the slip road, along the spur, down Yard Rd, round Maple Loop's east side
    // and on down Harbor Road to the quay
    const s0 = spurAlong(0), spur = [], back = [];
    for (let s = 0; s <= SPUR_LEN; s += 4) spur.push(local({ ...spurAlong(s), y: links.spurY(s) }));
    for (let s = HR_LEN; s >= 0; s -= 4) back.push(on(HR_HW + 4)(along(s)));
    const loop = street('Maple Loop'), yard = [...street('Yard Rd')].reverse(), hr = street('Harbor Rd');
    const near = (p) => loop.reduce((b, q, k) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(loop[b].x - p.x, loop[b].z - p.z) ? k : b), 0);
    const k0 = near(yard[yard.length - 1]), k1 = near(hr[0]), round = [];
    for (let k = (k0 + loop.length - 2) % loop.length; k !== k1; k = (k + loop.length - 1) % loop.length) round.push(loop[k]); // (clockwise, down the east side, from just past the corner)
    const lines = {
      harbor: [...out, ...hw, ...straight(quay.x, quay.z, TUNNEL_X, HARBOR_ROAD_Z), ...home],
      tour: [...out, ...hw.filter((p, k) => p.x < s0.x && highway.pts[k].town), ...spur, ...[...yard, ...round, ...hr].map(local), ...back, ...home],
    };
    this.circuits = Object.fromEntries(Object.entries(CIRCUITS).map(([id, c]) => [id, this.layOut(id, c, lines[id])]));

    // ---------- the line: a gantry over the street and a chequered strip across it ----------
    const g = (this.line = new THREE.Group()), hw0 = ROAD_W / 2 + 1, y = city.groundAt(TUNNEL_X, LINE_Z);
    const post = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 8.4, 0.3).translate(sx * hw0, 3.4, 0), post));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(hw0 * 2, 0.3, 0.3).translate(0, 7.2, 0), post));
    const sign = signMesh('🏁  START');
    sign.scale.set(1.3, 1.3, 1);
    sign.rotation.y = Math.PI; // (you come at it from the south)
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
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 2).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    strip.position.y = 0.04;
    strip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), city.groundNormal(TUNNEL_X, LINE_Z, new THREE.Vector3()));
    g.add(strip);
    g.position.set(TUNNEL_X, y, LINE_Z);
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
    const c = (this.circuit = this.circuits[id] ?? this.circuits.harbor);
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
