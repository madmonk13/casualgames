// Relay: one checkpoint at a time against the clock. Drive through it before its timer runs out
// and the next one comes up; run out of time and the relay's over. The score is how many you
// reached.
//
// So that it never sends you somewhere puzzling, the map is split into areas joined by a few
// ways through: town, the harbor (through the tunnel), the highway (up its ramp), Maple Grove
// (out Mill Rd or Orchard Rd), and Harbor Road (from the fork on the quay to the suburb's fence).
// A checkpoint is always either in the area you're in, or on the way out of it into the next one
// (the tunnel mouth, the top of the ramp, the gap in the edge of town, the cut in the headland);
// once you're through, the next is in the new area, not far in. Each one's time comes from how far
// it is by road, and gets a little tighter as you go.

import * as THREE from 'three';
import { BLOCKS, BLOCK, streetAt, LIMIT, EDGE_DEPTH, ROAD_W, TUNNEL_X, TUNNEL_HW, HIGHWAY_HW, SUBURB_STREETS, highwayRampAt, RAIL_Z, RAIL_HW } from './city.js';
import { HARBOR_ROAD_Z, HX, WEST_CUT_HW } from './harbor.js';
import { along, HR_HW, HR_LEN } from './harborroad.js';
import { makeMarker, placeMarker, drawLabel } from './deliveries.js';

export const RELAY_COLOR = 0x3fa9ff;
const R_STREET = 7.5; // how close counts as through a checkpoint on a street
const Y_TOL = 4; // and it has to be at the same level (the highway runs over the streets)
const TIME_BASE = 5; // seconds for a checkpoint: this...
const SPEED0 = 16, SPEED_UP = 0.4, SPEED_MAX = 24; // ...plus the way there at this speed (m/s), quicker every checkpoint
const WARN = 5; // a tick each second under this

export const AREA_NAMES = { town: 'Downtown', harbor: 'the harbor', highway: 'the highway', harborroad: 'Harbor Road', suburb: 'Maple Grove' };
// how likely the next checkpoint is out of the area, rather than in it (the long roads don't keep you)
const LEAVE = { town: 0.35, harbor: 0.5, highway: 0.8, harborroad: 0.8, suburb: 0.4 };

export class Relay {
  constructor(scene, { city, harbor, highway, suburb, works }) {
    this.city = city;
    this.works = works;
    const A = LIMIT + EDGE_DEPTH;

    // ---------- where checkpoints can be, area by area ----------
    const P = (this.points = { town: [], harbor: [], highway: [], harborroad: [], suburb: [] });
    // town: the middle of each block of street
    for (let i = 0; i <= BLOCKS; i++) {
      for (let j = 0; j < BLOCKS; j++) {
        for (const [x, z] of [[streetAt(i), streetAt(j) + BLOCK / 2], [streetAt(j) + BLOCK / 2, streetAt(i)]]) {
          if (highwayRampAt(x, z) || Math.abs(z - RAIL_Z) < RAIL_HW + 8) continue; // (not on the ramp, or a level crossing)
          P.town.push({ x, z, y: city.groundAt(x, z), r: R_STREET });
        }
      }
    }
    // the harbor: along the quay road, the waterfront, and the road down from the tunnel
    const hz = HARBOR_ROAD_Z, wz = harbor.qz0 + 22;
    for (let x = -170; x <= 170; x += 34) P.harbor.push({ x, z: hz, y: 2, r: R_STREET }, { x, z: wz, y: 2, r: R_STREET });
    P.harbor.push({ x: TUNNEL_X, z: (harbor.zH + hz) / 2, y: 2, r: R_STREET });
    // the highway, out of town
    highway.pts.forEach((p, k) => {
      if (!p.town && k % 14 === 0) P.highway.push({ x: p.x, z: p.z, y: p.h, r: HIGHWAY_HW - 2, s: p.s });
    });
    // Harbor Road, out on the plain
    for (let s = 330; s < HR_LEN - 40; s += 50) {
      const a = along(s);
      P.harborroad.push({ x: a.x, z: a.z, y: a.y, r: HR_HW + 3, s });
    }
    // Maple Grove: its streets (the police's nav points along them)
    for (const n of suburb.navNodes) {
      if (!n.s || n.s.entry || Math.abs(n.z - RAIL_Z) < RAIL_HW + 8) continue;
      P.suburb.push({ x: n.x, z: n.z, y: suburb.ground(n.x, n.z), r: R_STREET - 1 });
    }

    // ---------- the ways between them: a checkpoint right at each ----------
    const hp = highway.pts;
    const rampTop = hp.find((p) => p.town && !p.ramp);
    const eastCut = hp.reduce((a, b) => (b.z === hz && Math.abs(b.x - (HX + 30)) < Math.abs(a.x - (HX + 30)) ? b : a), hp[hp.length - 1]);
    const tz = -LIMIT - 12;
    const fence = along(HR_LEN - 6);
    const gate = (a, b, name, x, z, y, r, s = {}) => ({ a, b, name, x, z, y, r, ...s });
    this.links = [
      gate('town', 'harbor', 'the tunnel', TUNNEL_X, tz, harbor.roadH(tz), TUNNEL_HW),
      gate('town', 'highway', 'the highway ramp', rampTop.x, rampTop.z, rampTop.h, HIGHWAY_HW - 2, { sb: rampTop.s }),
      gate('highway', 'harbor', 'the coast road', eastCut.x, eastCut.z, eastCut.h, HIGHWAY_HW - 2, { sa: eastCut.s }),
      ...SUBURB_STREETS.map((j, k) => {
        const z = streetAt(j), x = -A - 10;
        return gate('town', 'suburb', k ? 'Orchard Rd' : 'Mill Rd', x, z, suburb.ground(x, z), ROAD_W / 2);
      }),
      gate('harbor', 'harborroad', 'the Harbor Road fork', -HX - 30, hz, 2, WEST_CUT_HW, { sb: HX + 18 }), // (Harbor Road starts at x = -12)
      gate('harborroad', 'suburb', 'the Maple Grove gate', fence.x, fence.z, fence.y, HR_HW + 3, { sa: HR_LEN - 6 }),
    ];

    // ---------- the marker and the arrow ----------
    this.marker = makeMarker(scene, RELAY_COLOR);
    const head = new THREE.ConeGeometry(0.62, 1.1, 16).rotateX(Math.PI / 2).translate(0, 0, 0.75);
    const shaft = new THREE.CylinderGeometry(0.24, 0.24, 1.1, 12).rotateX(Math.PI / 2).translate(0, 0, -0.3);
    const mat = new THREE.MeshLambertMaterial({ color: RELAY_COLOR, emissive: RELAY_COLOR, emissiveIntensity: 0.45 });
    this.arrow = new THREE.Group();
    this.arrow.add(new THREE.Mesh(head, mat), new THREE.Mesh(shaft, mat));
    this.arrow.scale.setScalar(1.1);
    this.arrow.rotation.order = 'YXZ';
    this.arrow.rotation.x = 0.55;
    this.arrow.visible = false;
    scene.add(this.arrow);
    this.events = []; // { type: 'reached' | 'timeout' | 'tick', ... } since the game last read them
    this.cp = null;
  }

  // a new relay, starting in town from (from)
  reset(from) {
    this.n = 0; // checkpoints reached
    this.area = 'town';
    this.came = null; // the area you came from (it's less likely to send you straight back)
    this.queue = [];
    this.last = { x: from.x, z: from.z, area: 'town' };
    this.cp = null;
    this.next();
  }

  hide() {
    this.cp = null;
    this.marker.group.visible = false;
    this.arrow.visible = false;
  }

  // a rough distance by road from a to b in area (or between areas, through a gate)
  way(a, b, area) {
    if (a.s != null && b.s != null && (area === 'highway' || area === 'harborroad')) return Math.abs(a.s - b.s);
    if (area === 'town') return Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
    return 1.3 * Math.hypot(a.x - b.x, a.z - b.z);
  }

  // a checkpoint in area, between lo and hi metres (by road) from p
  pick(area, p, lo, hi) {
    const ok = this.points[area].filter((q) => !(area === 'town' && this.works.inside(q.x, q.z, 4)));
    for (let tries = 0; tries < 3; tries++) {
      const fits = ok.filter((q) => {
        const d = this.way(p, q, area);
        return d >= lo && d <= hi;
      });
      if (fits.length) return fits[Math.floor(Math.random() * fits.length)];
      lo *= 0.5;
      hi *= 1.6;
    }
    return ok.reduce((a, b) => (this.way(p, b, area) > this.way(p, a, area) ? b : a));
  }

  // what comes after the checkpoint you just reached (or the first)
  next() {
    let cp = this.queue.shift();
    if (!cp) {
      const here = this.area, from = this.last;
      const out = this.links.filter((l) => l.a === here || l.b === here);
      if (this.n > 0 && Math.random() < LEAVE[here]) {
        // out to a neighbouring area: through its gate first (back where you came from less often;
        // of two gates to the same place, the nearer)
        const weighted = out.map((l) => {
          const to = l.a === here ? l.b : l.a;
          return { l, to, w: (to === this.came ? 0.3 : 1) / (1 + this.way(from, l, here) / 400) };
        });
        let r = Math.random() * weighted.reduce((t, o) => t + o.w, 0), pick = weighted[0];
        for (const o of weighted) if ((r -= o.w) <= 0) { pick = o; break; }
        const { l, to } = pick;
        // (s: how far along it is, on either side, where that area is a long road)
        cp = { x: l.x, z: l.z, y: l.y, r: l.r, area: to, via: l.name, gateFrom: here, sFrom: l.a === here ? l.sa : l.sb, sTo: l.a === to ? l.sa : l.sb };
        // and then into it: not far in, or well along it where it's a long road
        const long = to === 'highway' || to === 'harborroad';
        const inside = this.pick(to, { x: l.x, z: l.z, s: cp.sTo }, long ? 220 : 90, long ? 700 : 420);
        this.queue.push({ ...inside, area: to });
      } else {
        cp = { ...this.pick(here, from, this.n ? 160 : 120, this.n ? 520 : 320), area: here };
      }
    }
    // its time: the way there from the last one, at a pace that quickens
    const speed = Math.min(SPEED_MAX, SPEED0 + this.n * SPEED_UP);
    const d = cp.via ? this.way(this.last, { x: cp.x, z: cp.z, s: cp.sFrom }, cp.gateFrom) : this.way(this.last, cp, cp.area);
    cp.limit = Math.round(TIME_BASE + d / speed);
    cp.left = cp.limit;
    this.show(cp);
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
    drawLabel(m.label, `#${this.n + 1}`, cp.via ? `via ${cp.via}` : AREA_NAMES[cp.area], m.color);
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
      this.last = { x: cp.x, z: cp.z, s: cp.via ? cp.sTo : cp.s };
      if (cp.via) this.came = this.area;
      this.area = cp.area;
      this.events.push({ type: 'reached', n: this.n, spare: cp.left, via: cp.via, area: cp.area, entered: !!cp.via });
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
    const fx = Math.sin(car.facing), fz = Math.cos(car.facing);
    this.arrow.position.set(p.x + fx * 0.4, p.y + 2.7 + Math.sin(time * 3) * 0.08, p.z + fz * 0.4);
    const want = Math.atan2(cp.x - p.x, cp.z - p.z);
    let d = want - this.arrow.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.arrow.rotation.y += d * Math.min(1, dt * 10);
  }

  distance(car) {
    return this.cp ? Math.hypot(this.cp.x - car.pos.x, this.cp.z - car.pos.z) : 0;
  }

  // the line on the HUD
  describe() {
    const cp = this.cp;
    if (!cp) return '';
    return cp.via ? `🏁 #${this.n + 1}: through ${cp.via} to ${AREA_NAMES[cp.area]}` : `🏁 #${this.n + 1}: in ${AREA_NAMES[cp.area]}`;
  }
}
