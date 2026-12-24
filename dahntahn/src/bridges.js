// The bridges you drive: yellow steel over the rivers, the Three Sisters (6th, 7th and 9th
// Streets) and the rest. Each is a street like any other, on a strip of land of its own over the
// water (MAP.bridges, MAP.land): the city lays its asphalt and paints its lines. This dresses it:
// the deck's edge and its underside, railings you bounce off, piers down to the river, and its
// steel: the Sisters hang from chains between two pairs of towers, the Fort Pitt and Fort
// Duquesne are tied arches, the rest steel trusses over the deck.

import * as THREE from 'three';
import { Builder, CURB, WATER_Y } from './city.js';
import { MAP } from './mapdata.js';

const THICK = 1.6; // the deck, top to underside
const RAIL_H = 1.1;
const TOWER_H = 18;
const TRUSS_H = 8; // the plain bridges' trusses: this high at the ends...
const TRUSS_HUMP = 5; // ...and this much more over the middle

export class Bridges {
  constructor(scene, city, backdrop) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.list = MAP.bridges || [];
    const B = new Builder();
    const under = new THREE.Color(0x4a4d52), pier = new THREE.Color(0x9c958a), walk = new THREE.Color(0xb8b6b0);
    const steel = new THREE.Color(0xf2b01e);
    for (const d of this.list) {
      const [ax, az] = d.a, [bx, bz] = d.b;
      const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, vx = -uz, vz = ux;
      Object.assign(d, { len: L, ux, uz });
      const P = (s, v, y) => [ax + ux * s + vx * v, y, az + uz * s + vz * v];
      // where it's out over the water
      const wet = (s) => backdrop.waterIndex.find(ax + ux * s, az + uz * s) >= 0;
      let s0 = 0, s1 = L;
      while (s0 < L && !wet(s0)) s0 += 0.5;
      while (s1 > 0 && !wet(s1)) s1 -= 0.5;
      s0 -= 1.0;
      s1 += 1.0;
      d.s0 = s0;
      d.s1 = s1;
      const W = d.hw; // kerb to kerb, the strip's edge
      const n = Math.max(1, Math.ceil((s1 - s0) / 6));
      for (let k = 0; k < n; k++) {
        const s = s0 + ((s1 - s0) * k) / n, t = s0 + ((s1 - s0) * (k + 1)) / n;
        for (const side of [-1, 1]) {
          const e = side * W, i = side * (W - 0.3);
          // the deck's edge, down to its underside, and the railing up from it
          B.face(P(s, e, -THICK), P(t, e, -THICK), P(t, e, CURB + RAIL_H), P(s, e, CURB + RAIL_H), [side * vx, 0, side * vz], steel);
          B.face(P(s, i, 0), P(t, i, 0), P(t, i, CURB + RAIL_H), P(s, i, CURB + RAIL_H), [-side * vx, 0, -side * vz], steel);
          B.face(P(s, i, CURB + RAIL_H), P(s, e, CURB + RAIL_H), P(t, e, CURB + RAIL_H), P(t, i, CURB + RAIL_H), [0, 1, 0], steel);
          // a kerb along the inside of the railing
          B.face(P(s, i - side * 0.9, CURB), P(s, i, CURB), P(t, i, CURB), P(t, i - side * 0.9, CURB), [0, 1, 0], walk);
          B.face(P(s, i - side * 0.9, 0), P(t, i - side * 0.9, 0), P(t, i - side * 0.9, CURB), P(s, i - side * 0.9, CURB), [-side * vx, 0, -side * vz], walk);
        }
        B.face(P(s, -W, -THICK), P(s, W, -THICK), P(t, W, -THICK), P(t, -W, -THICK), [0, -1, 0], under);
      }
      // piers down to the river, every 70 m or so
      const np = Math.max(1, Math.round((s1 - s0) / 70));
      for (let k = 1; k < np + (np === 1 ? 1 : 0); k++) {
        const s = np === 1 ? (s0 + s1) / 2 : s0 + ((s1 - s0) * k) / np;
        for (const v of [-W * 0.55, W * 0.55]) {
          const [x, , z] = P(s, v, 0);
          B.box(x - 1.6, WATER_Y - 2, z - 1.6, x + 1.6, -THICK, z + 1.6, { color: pier, top: false });
        }
      }
      // the steel overhead
      const span = s1 - s0;
      if (d.k === 'sister') {
        const towers = [s0 + span * 0.25, s0 + span * 0.75];
        for (const side of [-1, 1]) {
          const v = side * (W + 0.6);
          for (const ts of towers) {
            const [x, , z] = P(ts, v, 0);
            B.box(x - 0.7, -THICK, z - 0.7, x + 0.7, TOWER_H, z + 0.7, { color: steel });
          }
          // the chain: up from the deck at each bank over the towers, sagging between
          const prof = (s) => {
            if (s < towers[0]) return 1.2 + (TOWER_H - 1.2) * ((s - s0) / (towers[0] - s0)) ** 2;
            if (s > towers[1]) return 1.2 + (TOWER_H - 1.2) * ((s1 - s) / (s1 - towers[1])) ** 2;
            const t = (s - towers[0]) / (towers[1] - towers[0]);
            return TOWER_H - (TOWER_H - 2.5) * 4 * t * (1 - t);
          };
          const m = 48;
          for (let k = 0; k < m; k++) {
            const sa = s0 + (span * k) / m, sb = s0 + (span * (k + 1)) / m, ya = prof(sa), yb = prof(sb);
            B.face(P(sa, v, ya - 0.35), P(sb, v, yb - 0.35), P(sb, v, yb + 0.35), P(sa, v, ya + 0.35), [side * vx, 0, side * vz], steel);
            if (k % 3 === 1) B.face(P(sa - 0.1, v, CURB), P(sa + 0.1, v, CURB), P(sa + 0.1, v, ya), P(sa - 0.1, v, ya), [side * vx, 0, side * vz], steel);
          }
        }
        // the towers' collisions (outside the railings, but a car that's flying...)
        for (const side of [-1, 1]) for (const ts of towers) {
          const [x, , z] = P(ts, side * (W + 0.6), 0);
          city.addSolidRotated(x, z, 0.7, 0.7, Math.atan2(ux, uz), 'wall', TOWER_H);
        }
      } else if (d.k === 'arch') {
        // a tied arch each side over the main span, with hangers down to the deck
        const a0 = s0 + span * 0.08, a1 = s1 - span * 0.08, rise = Math.min(30, (a1 - a0) * 0.16), m = 36;
        for (const side of [-1, 1]) {
          const v = side * (W + 0.4);
          for (let k = 0; k < m; k++) {
            const t0 = k / m, t1 = (k + 1) / m, sa = a0 + (a1 - a0) * t0, sb = a0 + (a1 - a0) * t1;
            const ya = CURB + rise * 4 * t0 * (1 - t0), yb = CURB + rise * 4 * t1 * (1 - t1);
            B.face(P(sa, v, ya - 0.5), P(sb, v, yb - 0.5), P(sb, v, yb + 0.5), P(sa, v, ya + 0.5), [side * vx, 0, side * vz], steel);
            if (k % 2 === 1) B.face(P(sa - 0.12, v, CURB), P(sa + 0.12, v, CURB), P(sa + 0.12, v, ya), P(sa - 0.12, v, ya), [side * vx, 0, side * vz], steel);
          }
        }
      } else {
        // a deep girder along each side, under the deck
        for (const side of [-1, 1]) {
          const e = side * W;
          B.face(P(s0, e, -THICK - 1.6), P(s1, e, -THICK - 1.6), P(s1, e, -THICK), P(s0, e, -THICK), [side * vx, 0, side * vz], steel);
        }
        // and a through truss over it: a top chord each side, humped over the middle, posts and
        // diagonals down to the deck, and beams across overhead (well clear of a truck)
        const n = Math.max(6, Math.round(span / 14)), lo = CURB + 0.4;
        const top = (t) => TRUSS_H + TRUSS_HUMP * 4 * t * (1 - t);
        for (const side of [-1, 1]) {
          const v = side * (W + 0.4), nrm = [side * vx, 0, side * vz];
          for (let k = 0; k < n; k++) {
            const t0 = k / n, t1 = (k + 1) / n, sa = s0 + span * t0, sb = s0 + span * t1, ya = top(t0), yb = top(t1);
            // the top chord
            B.face(P(sa, v, ya - 0.45), P(sb, v, yb - 0.45), P(sb, v, yb + 0.45), P(sa, v, ya + 0.45), nrm, steel);
            // a post at each panel point
            B.face(P(sa - 0.3, v, lo), P(sa + 0.3, v, lo), P(sa + 0.3, v, ya), P(sa - 0.3, v, ya), nrm, steel);
            // a diagonal, leaning in to the middle
            const [d0, d1, y0, y1] = t0 < 0.5 ? [sa, sb, ya, lo] : [sb, sa, yb, lo];
            B.face(P(d0 - 0.25, v, y0), P(d0 + 0.25, v, y0), P(d1 + 0.25, v, y1), P(d1 - 0.25, v, y1), nrm, steel);
          }
          B.face(P(s1 - 0.3, v, lo), P(s1 + 0.3, v, lo), P(s1 + 0.3, v, top(1)), P(s1 - 0.3, v, top(1)), nrm, steel);
        }
        for (let k = 0; k <= n; k += 1) {
          const t = k / n, sk = s0 + span * t, y = top(t) - 0.2;
          B.face(P(sk - 0.3, -W - 0.4, y), P(sk - 0.3, W + 0.4, y), P(sk + 0.3, W + 0.4, y), P(sk - 0.3 + 0.6, -W - 0.4, y), [0, -1, 0], steel);
          B.face(P(sk, -W - 0.4, y - 0.4), P(sk, W + 0.4, y - 0.4), P(sk, W + 0.4, y + 0.4), P(sk, -W - 0.4, y + 0.4), [ux, 0, uz], steel);
        }
      }
      // the railings' collisions, along the whole of the wet stretch
      for (const side of [-1, 1]) {
        for (let s = s0; s < s1; s += 6) {
          const sm = Math.min(s + 3, s1 - 0.5), [x, , z] = P(sm, side * (W - 0.15), 0);
          city.addSolidRotated(x, z, 0.3, 3.4, Math.atan2(ux, uz), 'wall', CURB + RAIL_H);
        }
      }
    }
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
  }

  // the bridge (x, z) is on, and how far along it, if any
  at(x, z) {
    for (const d of this.list) {
      const rx = x - d.a[0], rz = z - d.a[1];
      const u = rx * d.ux + rz * d.uz, v = -rx * d.uz + rz * d.ux;
      if (u > d.s0 && u < d.s1 && Math.abs(v) < d.hw + 1) return { d, s: u };
    }
    return null;
  }
}
