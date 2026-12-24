// Race: a Time Trial circuit (trial.js, which still times you and keeps you to its checkpoints)
// against five other cars. You start at the back of the grid.
//
// The rivals drive with the same physics as you (driving.js), steered along the circuit's line: each
// keeps to its own bit of the road, looks further ahead the faster it's going, and takes every bend
// no faster than its grip allows (worked out once per circuit, braking in good time for it). Each
// steers round anyone ahead that's in its way (or waits behind them if there's no room) and
// has a pace: how much of that it dares, and its top speed's yours, give or take the same share
// (so whatever you drive, the field's a match for it). They ease off a little when they're well ahead of you and
// push a little when they're well behind, so there's usually someone close.
// You and they bump and shove each other; they don't get damaged, but you do (a little less than
// hitting a wall). One that gets wedged backs out; one that ends up off the circuit is put back on it.

import * as THREE from 'three';
import { Car, boxOverlap } from './driving.js';
import { buildCar, STYLES } from './car.js';
import { poolMesh } from './nightlights.js';
import { BIKE } from './rider.js';

// the rivals: the fastest first (pace: the share of the fastest the bends allow they'll take)
export const RIVALS = [
  { name: 'Blue supercar', style: 'supercar', color: '#2f7fd4', stripe: '#f7f7f2', pace: 0.95 },
  { name: 'Yellow muscle car', style: 'muscle', color: '#f5c518', stripe: '#23262e', pace: 0.93 },
  { name: 'Green roadster', style: 'roadster', color: '#2fb36b', stripe: '#f7f7f2', pace: 0.91 },
  { name: 'Purple coupe', style: 'coupe', color: '#8a5cd0', stripe: '#f7f7f2', pace: 0.89 },
  { name: 'Orange hatch', style: 'hatch', color: '#ff9a2e', stripe: '#23262e', pace: 0.87 },
];
export const FIELD = RIVALS.length + 1;
const GRIP = 13; // m/s² of cornering the bends are taken at (at a pace of 1)
const DECEL = 15; // m/s² of braking planned for, coming up to one
const VMAX = 46; // (flat out)
const BEND = 12; // a bend's measured over this many metres either side of a point
const STUCK_TIME = 1.1, REVERSE_TIME = 1.0; // crawling with the pedal down this long: back out for this long
const LOST_TIME = 2.5; // off the circuit this long: put back on it
const CLEAR = 2.6; // a rival keeps this far to the side of a car it's passing (middle to middle)
const ROW = 8, GRID_BACK = 7; // the grid: rows this far apart, the first this far behind the line

// a car built like yours, merged into one mesh in its own colours (one thing to draw)
function solidCar(style, body, stripe) {
  const c = buildCar(style);
  c.setColors({ body, stripe, rims: '#cfd4db' });
  c.group.updateMatrixWorld(true);
  const pos = [], nrm = [], col = [], tint = new THREE.Color(), vc = new THREE.Color();
  c.group.traverseVisible((m) => {
    if (!m.isMesh || Array.isArray(m.material) || m.material.blending === THREE.AdditiveBlending) return;
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
    const mat = m.material, colors = mat.vertexColors && g.getAttribute('color');
    // (textured parts, the lamps and the chrome, take their colour from the texture: near enough, grey)
    tint.copy(mat.color);
    if (mat.map && mat.color.getHex() === 0xffffff) tint.setHex(0x8f959d);
    const P = g.attributes.position, N = g.attributes.normal;
    for (let k = 0; k < P.count; k++) {
      pos.push(P.getX(k), P.getY(k), P.getZ(k));
      nrm.push(N.getX(k), N.getY(k), N.getZ(k));
      if (colors) vc.setRGB(colors.getX(k), colors.getY(k), colors.getZ(k)).multiply(tint);
      else vc.copy(tint);
      col.push(vc.r, vc.g, vc.b);
    }
    g.dispose();
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.rotation.order = 'YXZ';
  return mesh;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export class Race {
  constructor(scene, city) {
    this.city = city;
    this.rivals = RIVALS.map((r) => {
      const mesh = solidCar(r.style, r.color, r.stripe);
      // its headlights' light after dark, a short way ahead (one lamp on the motorcycle)
      const S = STYLES[r.style], bike = !!S?.bike;
      mesh.add(poolMesh(bike ? 2.6 : 3.6, 16, (bike ? BIKE.lamp[1] : S?.head?.[1] ?? 2.2) + 0.1, { single: bike, reach: 0.6 }));
      mesh.visible = false;
      scene.add(mesh);
      const body = new Car();
      body.setStyle(r.style);
      body.isCop = true; // (so it takes no damage)
      return { ...r, mesh, body, was: new THREE.Vector3(), wasFacing: 0, i: 0, lap: 0, done: 0, acc: 0, stuck: 0, reverse: 0, lost: 0, off: 0 };
    });
    this.profiles = {};
    this.circuit = null;
    this.hits = []; // { impact, x, z }: bumps between you and a rival since the game last read them
  }

  // how fast each point of a circuit's line can be taken, and which way it heads
  profile(c) {
    if (this.profiles[c.id]) return this.profiles[c.id];
    const L = c.line, n = L.length, head = new Float32Array(n), v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = L[(i - 1 + n) % n], b = L[(i + 1) % n];
      head[i] = Math.atan2(b.x - a.x, b.z - a.z);
    }
    const step = (i, d) => (i + d + n) % n, gap = (i, j) => Math.hypot(L[j].x - L[i].x, L[j].z - L[i].z);
    for (let i = 0; i < n; i++) {
      let j0 = i, j1 = i, d0 = 0, d1 = 0;
      while (d0 < BEND && j0 !== step(i, 1)) d0 += gap(step(j0, -1), (j0 = step(j0, -1)));
      while (d1 < BEND && j1 !== step(i, -1)) d1 += gap(j1, (j1 = step(j1, 1)));
      const k = Math.abs(wrap(head[j1] - head[j0])) / Math.max(1, d0 + d1);
      v[i] = Math.min(VMAX, Math.sqrt(GRIP / Math.max(k, 1e-4)));
    }
    // brake in time for what's coming (twice round: it's a loop)
    for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 0; i--) {
      const j = step(i, 1);
      v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * DECEL * gap(i, j)));
    }
    // the checkpoints' places on the line (for where you are along it)
    for (const cp of c.cps) cp.i ??= L.reduce((b, p, k) => (Math.hypot(p.x - cp.x, p.z - cp.z) < Math.hypot(L[b].x - cp.x, L[b].z - cp.z) ? k : b), 0);
    c.cps[c.cps.length - 1].i = n - 1;
    return (this.profiles[c.id] = { head, v });
  }

  // a point d metres back along the line from its end (the start line), and p across to the right
  behind(d, p) {
    const L = this.circuit.line, P = this.prof, end = L[L.length - 1].s;
    let i = L.length - 1;
    while (i > 1 && end - L[i - 1].s < d) i--;
    const a = L[i - 1], b = L[i], u = (end - d - a.s) / Math.max(1e-6, b.s - a.s), h = P.head[i];
    const x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u;
    return { x: x - Math.cos(h) * p, z: z + Math.sin(h) * p, facing: h, i: i - 1 };
  }

  // A new race on circuit c: the rivals on the grid; where you start (the back of it). top: your
  // car's top speed
  reset(c, top) {
    this.circuit = c;
    this.prof = this.profile(c);
    this.t = 0;
    this.hits.length = 0;
    this.rivals.forEach((R, k) => {
      const at = this.behind(GRID_BACK + Math.floor(k / 2) * ROW + (k % 2) * ROW * 0.5, k % 2 ? 2.4 : -2.4);
      const b = R.body;
      b.reset(at.x, at.z, at.facing);
      b.pos.y = this.city.groundAt(at.x, at.z);
      this.city.groundNormal(at.x, at.z, b.normal);
      R.was.copy(b.pos);
      R.wasFacing = b.facing;
      Object.assign(R, { lat: k % 2 ? 2.4 : -2.4, top: top / b.handling.top, i: at.i, lap: -1, done: 0, acc: 0, stuck: 0, reverse: 0, lost: 0, off: (k % 2 ? 1 : -1) * (0.25 + 0.1 * k) });
      R.mesh.visible = true;
      this.pose(R);
    });
    const k = RIVALS.length;
    return this.behind(GRID_BACK + Math.floor(k / 2) * ROW + (k % 2) * ROW * 0.5, k % 2 ? 2.4 : -2.4);
  }

  hide() {
    this.circuit = null;
    for (const R of this.rivals) R.mesh.visible = false;
  }

  // follow a car along the line from where it was (lap counts the times it's crossed the start line)
  track(R) {
    const L = this.circuit.line, n = L.length, p = R.body.pos;
    let best = R.i, bd = Infinity;
    for (let k = -4; k < 30; k++) {
      const j = (R.i + k + n) % n, d = (L[j].x - p.x) ** 2 + (L[j].z - p.z) ** 2 + ((L[j].y - p.y) * 3) ** 2;
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    if (best < R.i - n / 2) R.lap++;
    else if (best > R.i + n / 2) R.lap--;
    R.i = best;
    return Math.sqrt(bd);
  }

  // how far round the race a car is, in metres from the start line (lap: times it's crossed it)
  along(i, lap, p) {
    const L = this.circuit.line, h = this.prof.head[i];
    return lap * this.circuit.length + L[i].s + THREE.MathUtils.clamp((p.x - L[i].x) * Math.sin(h) + (p.z - L[i].z) * Math.cos(h), -5, 5);
  }

  // how far round you are: somewhere between the last checkpoint you took and the next (trial: the Trial)
  yours(trial, p) {
    const c = this.circuit, L = c.line, n = L.length, at = trial.at, i0 = at ? c.cps[at - 1].i : 0, i1 = c.cps[at].i;
    let best = i0, bd = Infinity, lap = trial.lap - 1;
    const near = (j, l) => {
      const d = (L[j].x - p.x) ** 2 + (L[j].z - p.z) ** 2;
      if (d < bd) [bd, best, lap] = [d, j, l];
    };
    for (let j = Math.max(0, i0 - 3); j <= i1; j++) near(j, trial.lap - 1);
    // (not over the line yet: still on the end of the lap before, or the grid)
    if (!at) for (let j = n - 30; j < n - 1; j++) near(j, trial.lap - 2);
    return this.along(best, lap, p);
  }

  // where everyone is: [{ rival (or null: you), done (finish time), at (how far round) }], first first
  standings(you, yourDone = 0) {
    const all = [{ rival: null, done: yourDone, at: you }, ...this.rivals.map((R) => ({ rival: R, done: R.done, at: this.along(R.i, R.lap, R.body.pos) }))];
    return all.sort((a, b) => (a.done && b.done ? a.done - b.done : a.done ? -1 : b.done ? 1 : b.at - a.at));
  }

  // dt: this frame; player: your Car; you: how far round you are; traffic: for the physics
  update(dt, player, you, traffic) {
    const c = this.circuit;
    if (!c) return;
    this.t += dt;
    const L = c.line, n = L.length, P = this.prof;
    for (const R of this.rivals) {
      const b = R.body, p = b.pos;
      const off = this.track(R);
      if (R.lap >= c.laps && !R.done) R.done = this.t;
      // well ahead of you, ease off; well behind, push (and once it's finished, cruise)
      const lead = this.along(R.i, R.lap, p) - you;
      const band = R.done ? 0.6 : lead > 100 ? Math.max(0.9, 1 - (lead - 100) * 0.0005) : lead < -150 ? Math.min(1.06, 1 + (-lead - 150) * 0.0003) : 1;
      const pace = R.pace * band;
      // aim: a point ahead on the line, over to this car's side of it, and out round anyone in the way
      let look = 6 + b.speed * 0.45, j = R.i;
      while (look > 0) {
        const k = (j + 1) % n;
        look -= Math.hypot(L[k].x - L[j].x, L[k].z - L[j].z);
        j = k;
      }
      // the speed for what's coming: the slowest of the next few metres
      let want = Infinity;
      for (let k = 0; k < 4; k++) want = Math.min(want, P.v[(R.i + k) % n]);
      want *= pace;
      // Where across the road to be (metres right of the line): its own bit of it, unless someone's
      // in the way ahead. Then round them, on whichever side there's room (the nearer, if both), or
      // if there's no room, sit behind them until there is.
      const h = P.head[j], room = Math.max(0, Math.min(6, (L[j].r ?? 6) - 3.5));
      const hi = P.head[R.i], ux = Math.sin(hi), uz = Math.cos(hi), q = L[R.i];
      const lat = (o) => (o.x - q.x) * -uz + (o.z - q.z) * ux; // (right of the line, here)
      const mine = lat(p), reach = 10 + b.speed * 1.1;
      let goal = R.off * room, block = null;
      const near = [];
      for (const o of [player, ...this.rivals.map((r) => r.body)]) {
        const ahead = (o.pos.x - p.x) * ux + (o.pos.z - p.z) * uz;
        if (o !== b && Math.abs(o.pos.y - p.y) < 2 && ahead > 2 && ahead < reach) near.push({ o, ahead });
      }
      near.sort((x, y) => x.ahead - y.ahead); // (the nearest first: the way round it has to clear the rest)
      for (const { o, ahead } of near) {
        const closing = b.speed - (o.vel.x * ux + o.vel.z * uz);
        if (closing < -1 && ahead > 6) continue; // (pulling away)
        const ol = lat(o.pos);
        if (Math.abs(ol - goal) > CLEAR) continue; // (not in the way)
        const sides = [ol - CLEAR - 0.4, ol + CLEAR + 0.4].filter((x) => Math.abs(x) <= room + 0.01);
        if (sides.length) goal = sides.reduce((x, y) => (Math.abs(y - mine) < Math.abs(x - mine) ? y : x));
        else if (!block || ahead < block.ahead) block = { ahead, speed: o.vel.x * ux + o.vel.z * uz };
      }
      // (eased across, not flicked)
      R.lat += THREE.MathUtils.clamp(goal - R.lat, -dt * 5, dt * 5);
      if (block && block.ahead < 5 + b.speed * 0.6) want = Math.min(want, Math.max(0, block.speed - 0.5));
      const tx = L[j].x - Math.cos(h) * R.lat, tz = L[j].z + Math.sin(h) * R.lat;
      const diff = wrap(Math.atan2(tx - p.x, tz - p.z) - b.facing);
      let steer = THREE.MathUtils.clamp(-diff * 2.4, -1, 1);
      let throttle = b.speed > want + 2 ? -1 : b.speed > want ? 0 : 1;
      if (R.reverse > 0) {
        R.reverse -= dt;
        throttle = -1;
        steer = -steer;
      } else if (throttle > 0 && b.speed < 1.2 && this.t > 1) {
        R.stuck += dt;
        if (R.stuck > STUCK_TIME) {
          R.reverse = REVERSE_TIME;
          R.stuck = 0;
        }
      } else R.stuck = 0;
      // off the circuit (or a level off it): back on, just behind where it went off
      R.lost = off > (L[R.i].r ?? 8) + 14 ? R.lost + dt : 0;
      if (R.lost > LOST_TIME) this.putBack(R);
      b.topScale = R.top * Math.min(1.03, pace + 0.05);
      R.acc += dt;
      while (R.acc >= 1 / 120) {
        R.was.copy(b.pos);
        R.wasFacing = b.facing;
        b.step(1 / 120, { throttle, steer, brake: false }, this.city, traffic);
        R.acc -= 1 / 120;
      }
      b.hits.length = 0;
      b.smashed.length = 0;
    }
    this.bump(player);
    for (const R of this.rivals) this.pose(R);
  }

  putBack(R) {
    const L = this.circuit.line, n = L.length, i = (R.i - 2 + n) % n, h = this.prof.head[i], b = R.body;
    b.reset(L[i].x, L[i].z, h);
    b.pos.y = this.city.surfaceAt(L[i].x, L[i].z, L[i].y + 1);
    b.vel.set(Math.sin(h) * 8, 0, Math.cos(h) * 8);
    R.was.copy(b.pos);
    R.wasFacing = h;
    Object.assign(R, { i, lat: 0, lost: 0, stuck: 0, reverse: 0 });
  }

  // you and the rivals push each other apart and trade some speed (the heavier car less)
  bump(player) {
    const cars = [player, ...this.rivals.map((R) => R.body)], m = {};
    for (let a = 0; a < cars.length; a++) {
      for (let c = a + 1; c < cars.length; c++) {
        const A = cars[a], B = cars[c];
        if (Math.abs(A.pos.y - B.pos.y) > 2 || !boxOverlap(A.box, B.box, m)) continue;
        const ma = A.handling.mass ?? 1, mb = B.handling.mass ?? 1, wa = mb / (ma + mb), wb = ma / (ma + mb);
        A.pos.x += m.nx * m.depth * wa;
        A.pos.z += m.nz * m.depth * wa;
        B.pos.x -= m.nx * m.depth * wb;
        B.pos.z -= m.nz * m.depth * wb;
        const vn = (A.vel.x - B.vel.x) * m.nx + (A.vel.z - B.vel.z) * m.nz;
        if (vn >= 0) continue;
        const J = (-1.25 * vn) / (1 / ma + 1 / mb);
        A.vel.x += (m.nx * J) / ma;
        A.vel.z += (m.nz * J) / ma;
        B.vel.x -= (m.nx * J) / mb;
        B.vel.z -= (m.nz * J) / mb;
        if (a === 0) this.hits.push({ impact: -vn, x: (A.pos.x + B.pos.x) / 2, z: (A.pos.z + B.pos.z) / 2 });
      }
    }
  }

  // drawn where it is between its last two physics steps (as yours is), so it glides rather than
  // jumping a step at a time against the camera
  pose(R) {
    const b = R.body, g = R.mesh, a = Math.min(1, R.acc * 120), facing = R.wasFacing + wrap(b.facing - R.wasFacing) * a;
    const p = g.position.lerpVectors(R.was, b.pos, a), fx = Math.sin(facing) * 2, fz = Math.cos(facing) * 2;
    const ahead = this.city.surfaceAt(p.x + fx, p.z + fz, p.y), back = this.city.surfaceAt(p.x - fx, p.z - fz, p.y);
    // (and its nose eased up and down, not snapped to every seam in the road)
    R.pitch = (R.pitch ?? 0) + (-Math.atan2(ahead - back, 4) - (R.pitch ?? 0)) * 0.3;
    g.rotation.set(R.pitch, facing, 0);
  }

  // the minimap: a dot for each rival, in its colour
  drawMap(dot) {
    if (!this.circuit) return;
    for (const R of this.rivals) dot(R.body.pos.x, R.body.pos.z, R.color, 7);
  }
}
