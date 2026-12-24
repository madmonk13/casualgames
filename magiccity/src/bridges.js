// Bridges you can drive onto, closed halfway across: each a deck (city.addDeck) rising gently off
// the bank with railings, then barriers, a gate and a ROAD CLOSED sign. Magic City lists none in
// bridgedata.js (its causeways are ordinary streets on filled land), so this builds nothing.

import * as THREE from 'three';
import { Builder, CURB, WATER_Y } from './city.js';
import { DRIVABLE } from './bridgedata.js';

const RISE = 3.2; // how far the deck climbs above the street, over its first RAMP metres
const RAMP = 60;
const THICK = 1.4;
const RAIL_H = 1.1;

export class Bridges {
  constructor(scene, city, backdrop) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.list = DRIVABLE;
    const B = new Builder();
    const asphalt = new THREE.Color(0x56595f), walk = new THREE.Color(0xb8b6b0), under = new THREE.Color(0x4a4d52), pier = new THREE.Color(0x9c958a);
    const white = new THREE.Color(0xf2f2ee), yellow = new THREE.Color(0xf2c230), barrier = new THREE.Color(0xe8e4dc), stripe = new THREE.Color(0xe84a3a);
    for (const d of DRIVABLE) {
      const steel = new THREE.Color(d.color);
      const { ux, uz } = d, vx = -uz, vz = ux; // along, and across (to the left)
      const [ax, az] = d.a;
      const s0 = 6; // (the deck starts this far out of the intersection)
      // its height: up off the street over RAMP metres, level, and down again to the far bank
      const farY = backdrop.heightAt(d.b[0], d.b[1]) + 0.2;
      const yAt = (s) => {
        if (s < s0 + RAMP) return CURB + 0.05 + (RISE - CURB) * smooth((s - s0) / RAMP);
        if (s > d.len - RAMP) return farY + (RISE - farY) * smooth((d.len - s) / RAMP);
        return RISE;
      };
      const P = (s, v, y) => [ax + ux * s + vx * v, y, az + uz * s + vz * v];
      const W = d.hw + 2.2; // with the sidewalks
      // the deck, in 6 m pieces
      for (let s = s0; s < d.len - 0.01; s += 6) {
        const t = Math.min(d.len, s + 6), y0 = yAt(s), y1 = yAt(t);
        B.face(P(s, -d.hw, y0), P(s, d.hw, y0), P(t, d.hw, y1), P(t, -d.hw, y1), [0, 1, 0], asphalt);
        for (const side of [-1, 1]) {
          // the sidewalks, a kerb up
          const a = side * d.hw, b = side * W;
          B.face(P(s, a, y0 + CURB), P(s, b, y0 + CURB), P(t, b, y1 + CURB), P(t, a, y1 + CURB), [0, 1, 0], walk);
          B.face(P(s, a, y0), P(t, a, y1), P(t, a, y1 + CURB), P(s, a, y0 + CURB), [-side * vx, 0, -side * vz], walk);
          // the deck's edge and the railing
          B.face(P(s, b, y0 - THICK), P(t, b, y1 - THICK), P(t, b, y1 + CURB + RAIL_H), P(s, b, y0 + CURB + RAIL_H), [side * vx, 0, side * vz], steel);
          B.face(P(s, b - side * 0.25, y0 + CURB), P(t, b - side * 0.25, y1 + CURB), P(t, b - side * 0.25, y1 + CURB + RAIL_H), P(s, b - side * 0.25, y0 + CURB + RAIL_H), [-side * vx, 0, -side * vz], steel);
          B.face(P(s, b - side * 0.25, y0 + CURB + RAIL_H), P(s, b, y0 + CURB + RAIL_H), P(t, b, y1 + CURB + RAIL_H), P(t, b - side * 0.25, y1 + CURB + RAIL_H), [0, 1, 0], steel);
        }
        B.face(P(s, -W, y0 - THICK), P(s, W, y0 - THICK), P(t, W, y1 - THICK), P(t, -W, y1 - THICK), [0, -1, 0], under);
        // the centre line (two-way) and the lane lines
        if (s > s0 + 2) {
          for (const o of [-0.3, 0.12]) B.face(P(s, o, y0 + 0.04), P(s, o + 0.18, y0 + 0.04), P(t, o + 0.18, y1 + 0.04), P(t, o, y1 + 0.04), [0, 1, 0], yellow);
          for (const o of [-3.3, 3.3]) B.face(P(s + 1, o - 0.08, y0 + 0.04), P(s + 1, o + 0.08, y0 + 0.04), P(s + 4, o + 0.08, yAt(s + 4) + 0.04), P(s + 4, o - 0.08, yAt(s + 4) + 0.04), [0, 1, 0], white);
        }
      }
      // its look: the Sisters hang from chains between two pairs of towers; Smithfield Street's
      // a pair of lens-shaped trusses
      const main0 = d.bank + 10, main1 = d.len - 30;
      if (d.kind === 'sister') {
        const towers = [main0 + (main1 - main0) * 0.22, main0 + (main1 - main0) * 0.78];
        for (const side of [-1, 1]) {
          for (const ts of towers) {
            const y = yAt(ts);
            for (const v of [side * (W + 0.4)]) {
              const [x, , z] = P(ts, v, 0);
              B.box(x - 0.6, WATER_Y - 1, z - 0.6, x + 0.6, y + 16, z + 0.6, { color: steel });
            }
          }
          // the chain: from the bank up over each tower, sagging between
          const pts = [];
          const ends = [d.bank, towers[0], towers[1], d.len - 10];
          for (let k = 0; k <= 60; k++) {
            const s = d.bank + ((d.len - 10 - d.bank) * k) / 60;
            let y;
            if (s < towers[0]) y = yAt(s) + 1.2 + (16 - 1.2) * ((s - ends[0]) / (towers[0] - ends[0])) ** 2;
            else if (s > towers[1]) y = yAt(s) + 1.2 + (16 - 1.2) * ((ends[3] - s) / (ends[3] - towers[1])) ** 2;
            else {
              const t = (s - towers[0]) / (towers[1] - towers[0]);
              y = yAt(s) + 16 - 14 * 4 * t * (1 - t);
            }
            pts.push([s, y]);
          }
          for (let k = 0; k < pts.length - 1; k++) {
            const [sa, ya] = pts[k], [sb, yb] = pts[k + 1], v = side * (W + 0.4);
            B.face(P(sa, v, ya - 0.35), P(sb, v, yb - 0.35), P(sb, v, yb + 0.35), P(sa, v, ya + 0.35), [side * vx, 0, side * vz], steel);
            // and a hanger down to the deck now and then
            if (k % 3 === 0) B.face(P(sa - 0.1, v, yAt(sa) + CURB), P(sa + 0.1, v, yAt(sa) + CURB), P(sa + 0.1, v, ya), P(sa - 0.1, v, ya), [side * vx, 0, side * vz], steel);
          }
        }
      } else {
        const spans = [[main0, main0 + (main1 - main0) / 2], [main0 + (main1 - main0) / 2, main1]];
        for (const [a, b] of spans) {
          for (const side of [-1, 1]) {
            const v = side * (W + 0.3), n = 20;
            for (let k = 0; k < n; k++) {
              const s1 = a + ((b - a) * k) / n, s2 = a + ((b - a) * (k + 1)) / n;
              const t1 = (s1 - a) / (b - a), t2 = (s2 - a) / (b - a);
              const up1 = 12 * 4 * t1 * (1 - t1), up2 = 12 * 4 * t2 * (1 - t2);
              const y1 = yAt(s1), y2 = yAt(s2);
              // the top chord arches over, the bottom one sags under the deck
              B.face(P(s1, v, y1 + up1 - 0.4), P(s2, v, y2 + up2 - 0.4), P(s2, v, y2 + up2 + 0.4), P(s1, v, y1 + up1 + 0.4), [side * vx, 0, side * vz], steel);
              B.face(P(s1, v, y1 - THICK - up1 * 0.5 - 0.4), P(s2, v, y2 - THICK - up2 * 0.5 - 0.4), P(s2, v, y2 - THICK - up2 * 0.5 + 0.4), P(s1, v, y1 - THICK - up1 * 0.5 + 0.4), [side * vx, 0, side * vz], steel);
              if (k % 2 === 0) B.face(P(s1 - 0.15, v, y1 - THICK - up1 * 0.5), P(s1 + 0.15, v, y1 - THICK - up1 * 0.5), P(s1 + 0.15, v, y1 + up1), P(s1 - 0.15, v, y1 + up1), [side * vx, 0, side * vz], steel);
            }
          }
        }
      }
      // piers under it, every so often
      for (let s = d.bank + 4; s < d.len - 4; s += (d.len - d.bank) / 3) {
        const [x, , z] = P(s, 0, 0);
        const r = Math.abs(ux) > Math.abs(uz);
        const hx = r ? 2 : W, hz = r ? W : 2;
        B.box(x - hx, WATER_Y - 2, z - hz, x + hx, yAt(s) - THICK, z + hz, { color: pier, top: false });
      }
      // the barricade halfway: a row of barriers, red and white, and a gate behind
      const sb = d.stop, yb = yAt(sb);
      for (let v = -d.hw + 1; v < d.hw - 0.5; v += 2.2) {
        const [x, , z] = P(sb, v, 0);
        B.box(x - 1, yb, z - 1, x + 1, yb + 1.0, z + 1, { color: barrier });
        B.box(x - 1.01, yb + 0.45, z - 1.01, x + 1.01, yb + 0.7, z + 1.01, { color: stripe, top: false });
      }
      // (the gate: a frame across the whole bridge, higher than a car can clear)
      for (const v of [-W, W]) {
        const [x, , z] = P(sb + 3, v, 0);
        B.box(x - 0.2, yb, z - 0.2, x + 0.2, yb + 4, z + 0.2, { color: stripe });
      }
      B.face(P(sb + 3, -W, yb + 2.6), P(sb + 3, W, yb + 2.6), P(sb + 3, W, yb + 3.8), P(sb + 3, -W, yb + 3.8), [-ux, 0, -uz], stripe);
      // its collisions: the railings each side as far as the barricade, the barriers and gate
      for (const side of [-1, 1]) {
        for (let s = s0; s < sb + 6; s += 8) {
          const sm = s + 4, [x, , z] = P(sm, side * (W - 0.15), 0);
          const solid = city.addSolidRotated(x, z, 0.3, 4.4, Math.atan2(ux, uz), 'wall', RAIL_H);
          solid.y1 = yAt(sm) + CURB + RAIL_H;
        }
      }
      {
        const [x, , z] = P(sb + 1, 0, 0);
        const solid = city.addSolidRotated(x, z, W, 1.2, Math.atan2(ux, uz) + Math.PI / 2, 'barrier', 1);
        // ((hw along its length here, across the bridge: so swap them round)
        Object.assign(solid.box, { hw: 1.2, hl: W, rot: Math.atan2(ux, uz) });
        solid.y1 = yb + 4;
      }
      // the drivable deck, a piece per 6 m (each a straight slope), as far as the barricade and a
      // little past (in case you clear it)
      for (let s = s0; s < sb + 10; s += 6) {
        const t = s + 6, [cx, , cz] = P(s, 0, 0);
        city.addDeck({ cx, cz, ux, uz, vx, vz, u0: 0, u1: t - s, v0: -W, v1: W, h0: yAt(s), h1: yAt(t), thick: THICK, reach: 0.6, bridge: d });
      }
      d.top = (s) => yAt(s);
    }
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
  }

  // the drivable bridge (x, z) is on, and how far along it, if any
  at(x, z) {
    for (const d of DRIVABLE) {
      const rx = x - d.a[0], rz = z - d.a[1];
      const u = rx * d.ux + rz * d.uz, v = -rx * d.uz + rz * d.ux;
      if (u > 0 && u < d.stop + 10 && Math.abs(v) < d.hw + 2.4) return { d, s: u };
    }
    return null;
  }
}

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}
