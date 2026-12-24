// Relay: one checkpoint at a time against the clock. Drive through it before its timer runs out
// and the next one comes up; run out of time and the relay's over. The score is how many you
// reached.
//
// Checkpoints are halfway along the streets (and bridges), each labelled with the street it's on.
// Each one's time comes from how far it is by road (roads.js), and gets a little tighter as you
// go. And the next one's ahead of you if it can be: somewhere in the way you were heading as you
// went through the last, so you aren't forever turning round.

import { EDGES, KIND, at, nearestRoad, distances } from './roads.js';
import { makeMarker, placeMarker, drawLabel } from './deliveries.js';
import { makeArrow, aimArrow } from './arrow.js';

export const RELAY_COLOR = 0x3fa9ff;
const R_STREET = 7.5; // how close counts as through a checkpoint on a street
const Y_TOL = 4; // and it has to be at the same level
const TIME_BASE = 4; // seconds for a checkpoint: this...
const SPEED0 = 15, SPEED_UP = 0.35, SPEED_MAX = 21; // ...plus the way there at this speed (m/s), quicker every checkpoint
const WARN = 5; // a tick each second under this
const AHEAD = -0.15; // ahead: no further round from straight on than this (the cosine: about 99°)

export const AREA_NAMES = { town: 'Downtown' };

export class Relay {
  constructor(scene, { city }) {
    this.city = city;
    // ---------- where checkpoints can be: halfway along each street ----------
    this.points = { town: [] };
    for (const e of EDGES) {
      if (e.kind !== KIND.street || e.len < 35) continue;
      const p = at(e, e.len / 2);
      if (city.areaAt(p.x, p.z)) continue;
      this.points.town.push({ x: p.x, z: p.z, y: city.groundAt(p.x, p.z), r: Math.max(R_STREET, e.hw + 1), e: e.id, s: e.len / 2, name: e.name });
    }
    this.nodeDist = new Map(); // node -> its road distances to every node (cached as needed)
    // ---------- the marker and the arrow ----------
    this.marker = makeMarker(scene, RELAY_COLOR);
    this.arrow = makeArrow(scene, RELAY_COLOR);
    this.events = []; // { type: 'reached' | 'timeout' | 'tick', ... } since the game last read them
    this.cp = null;
  }

  // a new relay, starting in town from (from)
  // from: where you start; area: the area that's in
  reset(from, area = 'town') {
    this.n = 0; // checkpoints reached
    this.area = area;
    this.came = null; // the area you came from (it's less likely to send you straight back)
    this.queue = [];
    this.last = { x: from.x, z: from.z, area };
    this.cp = null;
    this.next();
  }

  hide() {
    this.cp = null;
    this.marker.group.visible = false;
    this.arrow.visible = false;
  }

  // where p is on the streets: its edge and the way to either end of it
  locate(p) {
    if (p.e != null) {
      const e = EDGES[p.e];
      return { e, s: p.s };
    }
    const n = nearestRoad(p.x, p.z, (e) => e.kind === KIND.street);
    return n ? { e: n.e, s: n.s } : null;
  }

  dists(node) {
    let d = this.nodeDist.get(node);
    if (!d) this.nodeDist.set(node, (d = distances(node, { alleys: false })));
    return d;
  }

  // the distance by road from a to b (ignoring which way the one-way streets go)
  way(a, b) {
    const A = this.locate(a), B = this.locate(b);
    if (!A || !B) return 1.4 * Math.hypot(a.x - b.x, a.z - b.z);
    if (A.e === B.e) return Math.abs(A.s - B.s);
    let best = Infinity;
    for (const [na, da] of [[A.e.a, A.s], [A.e.b, A.e.len - A.s]]) {
      const D = this.dists(na);
      for (const [nb, db] of [[B.e.a, B.s], [B.e.b, B.e.len - B.s]]) best = Math.min(best, da + D[nb] + db);
    }
    return best;
  }

  // is q ahead of you at p? (p.hx, p.hz: the way you're heading.) With that unknown, everything is
  ahead(p, q) {
    if (p.hx == null) return true;
    const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz);
    return l < 1 || (dx * p.hx + dz * p.hz) / l >= AHEAD;
  }

  // a checkpoint between lo and hi metres (by road) from p (ahead of you if any is)
  pick(p, lo, hi) {
    const ok = this.points.town.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) > 25);
    for (let tries = 0; tries < 3; tries++) {
      const fits = ok.filter((q) => {
        const d = this.way(p, q);
        return d >= lo && d <= hi;
      });
      const front = fits.filter((q) => this.ahead(p, q));
      if (front.length) return front[Math.floor(Math.random() * front.length)];
      if (fits.length && tries === 2) return fits[Math.floor(Math.random() * fits.length)];
      lo *= 0.5;
      hi *= 1.6;
    }
    return ok.reduce((a, b) => (this.way(p, b) > this.way(p, a) ? b : a));
  }

  // what comes after the checkpoint you just reached (or the first)
  next() {
    const [lo, hi] = this.n ? [180, 520] : [120, 320];
    this.show(this.timed({ ...this.pick(this.last, lo, hi), area: 'town' }));
  }

  // checkpoint cp with its time on it
  timed(cp) {
    // its time: the way there from the last one, at a pace that quickens
    const speed = Math.min(SPEED_MAX, SPEED0 + this.n * SPEED_UP);
    const d = this.way(this.last, cp);
    cp.limit = Math.round(TIME_BASE + d / speed);
    cp.left = cp.limit;
    return cp;
  }

  // ---------- for resuming a relay after a reload ----------
  snapshot() {
    return this.cp ? { n: this.n, area: this.area, came: this.came, last: this.last, queue: this.queue, cp: this.cp } : null;
  }

  restore(d, from) {
    if (!d?.cp) {
      this.reset(from);
      return;
    }
    Object.assign(this, { n: d.n, area: d.area, came: d.came, last: d.last, queue: d.queue || [] });
    this.show(d.cp);
  }

  // checkpoint cp is the one to make for: its marker and label
  show(cp) {
    this.cp = cp;
    this.tick = Math.ceil(cp.left);
    const m = this.marker;
    m.group.visible = true;
    placeMarker(m, cp);
    const k = cp.r / 5;
    m.column.scale.set(k, 1, k);
    m.pad.scale.set(k, 1, k);
    drawLabel(m.label, `#${this.n + 1}`, cp.name || AREA_NAMES.town, m.color);
  }

  update(dt, car, time) {
    const cp = this.cp;
    if (!cp) return;
    const m = this.marker;
    m.sprite.position.y = 9 + Math.sin(time * 2) * 0.4;
    m.ring.scale.setScalar(0.85 + Math.sin(time * 4) * 0.15);
    cp.left -= dt;
    if (cp.left < WARN && Math.ceil(cp.left) < this.tick) {
      this.tick = Math.ceil(cp.left);
      if (this.tick > 0) this.events.push({ type: 'tick', left: this.tick });
    }
    const p = car.pos;
    if (Math.hypot(cp.x - p.x, cp.z - p.z) < cp.r && Math.abs(p.y - cp.y) < Y_TOL) {
      this.n++;
      // which way you're heading as you go through: the way you're moving (or facing, if hardly moving)
      const v = car.vel, sp = Math.hypot(v.x, v.z);
      const hx = sp > 2 ? v.x / sp : Math.sin(car.facing), hz = sp > 2 ? v.z / sp : Math.cos(car.facing);
      this.last = { x: cp.x, z: cp.z, e: cp.e, s: cp.s, hx, hz };
      this.events.push({ type: 'reached', n: this.n, spare: cp.left, area: 'town' });
      this.next();
      return;
    }
    if (cp.left <= 0) {
      cp.left = 0;
      this.events.push({ type: 'timeout' });
      return;
    }
    // the arrow over the car points at it
    this.arrow.visible = true;
    aimArrow(this.arrow, car, cp, dt);
  }

  distance(car) {
    return this.cp ? Math.hypot(this.cp.x - car.pos.x, this.cp.z - car.pos.z) : 0;
  }

  // the line on the HUD
  describe() {
    const cp = this.cp;
    if (!cp) return '';
    return `🏁 #${this.n + 1}: ${cp.name || AREA_NAMES.town}`;
  }
}
