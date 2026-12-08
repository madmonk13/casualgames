// Traffic on the loop out of town: one long route from the foot of the tunnel in town, down the
// tunnel, along the harbor road between the warehouses and the containers, and back along the
// highway to the foot of its ramp in town. Cars drive it both ways, keeping right: two lanes each
// way in the tunnel and at the harbor, four on the highway (the outer two fold in where it meets
// the harbor road). They keep their distance from each other and from you, slow for the corner
// at the bottom of the tunnel, and lurch and honk when shoved. New cars only turn up out of
// sight, and a car that reaches an end of the route drives on until it's out of sight, then goes.
//
// The town's own traffic (traffic.js) runs on the street grid; these share its honks, and main.js
// hands both sets to the physics together, so you (and the police) bump into either.
//
// The same class drives the suburb's quiet traffic round its loop road (suburb.js): a closed
// route, one lane each way.

import * as THREE from 'three';
import { buildVehicle, randomPaint } from './vehicles.js';
import { HALF, ROAD_W, TUNNEL_X } from './city.js';
import { QUAY_Y, HARBOR_ROAD_Z } from './harbor.js';
import { bump, settle, rattle, clearBump, STRAND_GONE } from './bump.js';

const COUNT = 14;
const TYPES = ['sedan', 'sedan', 'hatch', 'suv', 'motorbike', 'suv', 'pickup', 'van', 'boxtruck', 'semi', 'semi', 'bus'];
const LANE = 3.5, MED = 1.0; // the highway's lanes start out from its painted median
const LIMIT_HWY = 27, LIMIT_LOW = 14, LIMIT_TURN = 8; // m/s: on the highway, in the tunnel and harbor, round the corner
const ACCEL = 3, DECEL = 7;
const GAP = 11; // following distance, bumper to bumper (about)
const SPAWN_MIN = 90; // no new car closer to you than this
const GONE = 220; // a car further than this can vanish even where you could see it (it's in the fog)

// The loop's route, as points from the town end of the tunnel to the foot of the ramp:
// { x, z, y, w (how much of the highway's four-lane width), limit }
export function loopRoute(harbor, highway) {
    const pts = [];
    const add = (x, z, y, w, limit) => pts.push({ x, z, y, w, limit });
    const R = 15, cx = TUNNEL_X + R, cz = HARBOR_ROAD_Z + R;
    for (let z = -HALF - ROAD_W / 2; z > cz; z -= 4) add(TUNNEL_X, z, harbor.roadH(z), 0, LIMIT_LOW);
    for (let k = 0; k <= 6; k++) {
      const a = Math.PI + (k / 6) * (Math.PI / 2);
      add(cx + R * Math.cos(a), cz + R * Math.sin(a), QUAY_Y, 0, LIMIT_TURN);
    }
    const hp = highway.pts, end = hp[hp.length - 1];
    // the harbor road, widening to the highway's four lanes once it's clear of the containers
    for (let x = cx + 4; x < end.x - 2; x += 4) add(x, HARBOR_ROAD_Z, QUAY_Y, THREE.MathUtils.smoothstep(x, 165, end.x - 2), LIMIT_LOW + (LIMIT_HWY - LIMIT_LOW) * THREE.MathUtils.smoothstep(x, 120, end.x));
    for (let k = hp.length - 1; k >= 0; k--) add(hp[k].x, hp[k].z, hp[k].h, 1, hp[k].ramp ? LIMIT_LOW : LIMIT_HWY);
    return pts;
}

export class LoopTraffic {
  // pts: the route (see loopRoute); opts: { count, types, lanes (each way; by default 2, or 4 where
  // the route's w says it's the highway), closed (the route joins back to its start) }
  constructor(scene, pts, honks, { count = COUNT, types = TYPES, lanes = null, closed = false } = {}) {
    this.scene = scene;
    this.honks = honks;
    this.lanes = lanes;
    this.closed = closed;
    let s = 0;
    const n = pts.length, at = (k) => pts[closed ? (k + n) % n : Math.max(0, Math.min(n - 1, k))];
    pts.forEach((p, k) => {
      if (k) s += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
      p.s = s;
      const a = at(k - 1), b = at(k + 1);
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      p.fx = (b.x - a.x) / l;
      p.fz = (b.z - a.z) / l;
    });
    if (closed) {
      // round the end back to the start
      s += Math.hypot(pts[0].x - pts[n - 1].x, pts[0].z - pts[n - 1].z);
      pts.push({ ...pts[0], s });
    }
    this.pts = pts;
    this.len = s;

    this.vehicles = [];
    for (let n = 0; n < count; n++) {
      const type = types[n % types.length];
      const built = buildVehicle(type, randomPaint(Math.random, type), { variant: Math.random() });
      const v = {
        loop: true, owner: this, type, group: built.group, spec: built.spec, path: null,
        x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, ox: 0, oz: 0, s: 0, dir: 1, lane: 0, speed: 0, cruise: 1, stun: 0, honked: 0,
      };
      v.box = { x: 0, z: 0, hw: v.spec.W / 2, hl: v.spec.L / 2, rot: 0 };
      v.group.visible = false;
      scene.add(v.group);
      this.vehicles.push(v);
    }
    this.frustum = new THREE.Frustum();
    this.m4 = new THREE.Matrix4();
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 8);
  }

  // the route at distance s (carried on straight past either end), into out: { x, z, y, fx, fz, w, limit }
  sample(s, out) {
    const P = this.pts, n = P.length;
    if (this.closed) s = ((s % this.len) + this.len) % this.len;
    else if (s <= 0 || s >= this.len) {
      const e = s <= 0 ? P[0] : P[n - 1], over = s <= 0 ? s : s - this.len;
      return Object.assign(out, { x: e.x + e.fx * over, z: e.z + e.fz * over, y: e.y, fx: e.fx, fz: e.fz, w: e.w, limit: LIMIT_LOW });
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (P[mid].s <= s) lo = mid;
      else hi = mid;
    }
    const a = P[lo], b = P[hi], t = (s - a.s) / (b.s - a.s || 1);
    const fx = a.fx + (b.fx - a.fx) * t, fz = a.fz + (b.fz - a.fz) * t, l = Math.hypot(fx, fz) || 1;
    return Object.assign(out, {
      x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t,
      fx: fx / l, fz: fz / l, w: a.w + (b.w - a.w) * t, limit: Math.min(a.limit, b.limit),
    });
  }

  // how far right of the centre line lane k sits, where the route has w of its four-lane width
  laneOffset(k, w) {
    const two = 1.75 + LANE * Math.min(k, 1), four = MED + 1.75 + LANE * k;
    return two + (four - two) * w;
  }

  // could the camera see a car at (x, y, z)?
  inView(x, y, z) {
    this.sphere.center.set(x, y + 1, z);
    return this.frustum.intersectsSphere(this.sphere);
  }

  reset(player) {
    for (const v of this.vehicles) {
      v.path = null;
      v.group.visible = false;
      this.place(v, player, true);
    }
  }

  // put v somewhere along the route out of sight (anywhere, on the first fill)
  place(v, player, anywhere = false) {
    for (let tries = 0; tries < 30; tries++) {
      const s = Math.random() * this.len, dir = Math.random() < 0.5 ? 1 : -1;
      this.sample(s, TMP);
      const lane = Math.floor(Math.random() * (this.lanes ?? (TMP.w > 0.5 ? 4 : 2)));
      const off = this.laneOffset(lane, TMP.w);
      const x = TMP.x - TMP.fz * dir * off, z = TMP.z + TMP.fx * dir * off;
      const d = Math.hypot(x - player.x, z - player.z);
      if (d < SPAWN_MIN || (!anywhere && d < GONE && this.inView(x, TMP.y, z))) continue;
      if (this.rail?.onLine(x, z) && this.rail.crossingNear(x)) continue; // (not right on a level crossing)
      if (this.vehicles.some((o) => o !== v && o.path && o.dir === dir && Math.abs(o.s - s) < 30 && Math.abs(o.lane - lane) < 1)) continue;
      clearBump(v);
      Object.assign(v, { s, dir, lane, path: true, ox: 0, oz: 0, kx: 0, kz: 0, touch: 0, oyaw: 0, stun: 0, cruise: 0.85 + Math.random() * 0.2 });
      v.speed = TMP.limit * v.cruise * 0.8;
      v.group.visible = true;
      this.pose(v);
      return true;
    }
    v.path = null;
    v.group.visible = false;
    return false;
  }

  // dt: seconds; player: the player's Car; camera: for keeping new and vanishing cars out of sight
  update(dt, player, camera) {
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const p = player.pos;
    for (const v of this.vehicles) {
      if (!v.path) {
        v.retry = (v.retry ?? 0) - dt;
        if (v.retry <= 0 && !this.place(v, p)) v.retry = 0.5;
        continue;
      }
      // off either end of the route (or left far behind): gone, once it's out of sight
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      const off = !this.closed && (v.s < -2 || v.s > this.len + 2);
      // (one left stranded by a hit goes once you've left it behind)
      if (((off || d > 900) && (d > GONE || !this.inView(v.x, v.y, v.z))) || (v.stranded && d > STRAND_GONE && !this.inView(v.x, v.y, v.z))) {
        this.place(v, p);
        continue;
      }
      this.drive(v, dt, player);
    }
  }

  drive(v, dt, player) {
    // knocked out of the traffic: it sits where it ended up
    if (v.stranded) {
      v.speed = 0;
      settle(v, dt);
      this.pose(v);
      return;
    }
    this.sample(v.s, TMP);
    let want = TMP.limit * v.cruise;
    // keep back from whatever's ahead in (about) the same lane: another car, or you
    const off = this.laneOffset(v.lane, TMP.w);
    let room = Infinity;
    const fx0 = TMP.fx * v.dir, fz0 = TMP.fz * v.dir;
    for (const o of this.vehicles) {
      if (o === v || !o.path) continue;
      if (o.stranded) {
        // (stranded: in the way only if it's really still across this lane, ahead)
        const dx = o.x - v.x, dz = o.z - v.z, ahead = dx * fx0 + dz * fz0, side = Math.abs(dx * -fz0 + dz * fx0);
        if (ahead <= 0 || ahead > 60 || side > (v.spec.W + Math.max(o.spec.W, o.spec.L)) / 2 + 0.3) continue;
        want = Math.min(want, Math.max(0, (ahead - (v.spec.L + o.spec.L) / 2 - GAP) * 0.9));
        room = Math.min(room, ahead - (v.spec.L + o.spec.L) / 2);
        continue;
      }
      if (o.dir !== v.dir) continue;
      let ahead = (o.s - v.s) * v.dir;
      if (this.closed) ahead = ((ahead % this.len) + this.len) % this.len;
      if (ahead <= 0 || ahead > 60) continue;
      if (Math.abs(this.laneOffset(o.lane, TMP.w) - off) > 2.6) continue;
      want = Math.min(want, Math.max(0, (ahead - (v.spec.L + o.spec.L) / 2 - GAP) * 0.9));
      room = Math.min(room, ahead - (v.spec.L + o.spec.L) / 2);
    }
    const tx = TMP.fx * v.dir, tz = TMP.fz * v.dir, pp = player.pos;
    const ahead = (pp.x - v.x) * tx + (pp.z - v.z) * tz, side = (pp.x - v.x) * -tz + (pp.z - v.z) * tx;
    if (ahead > 0 && ahead < 50 && Math.abs(side) < 2.6 && Math.abs(pp.y - v.y) < 3) {
      want = Math.min(want, Math.max(0, (ahead - v.spec.L / 2 - 3 - GAP * 0.6) * 0.9));
    }
    // a level crossing ahead (rail.js): wait at the line
    if (this.rail) {
      const h = this.rail.hold(v.x, v.z, v.y, tx, tz, v.speed, 4, room, v.spec.L);
      if (h < Infinity) want = Math.min(want, Math.sqrt(8 * Math.max(0, h - 0.5)));
    }
    v.honked = Math.max(0, v.honked - dt);
    if (v.stun > 0) {
      v.stun -= dt;
      want = 0;
    }
    v.speed += Math.max(-DECEL * dt, Math.min(ACCEL * dt, want - v.speed));
    v.s += v.speed * v.dir * dt;
    settle(v, dt);
    this.pose(v);
  }

  pose(v) {
    this.sample(v.s, TMP);
    const tx = TMP.fx * v.dir, tz = TMP.fz * v.dir, off = this.laneOffset(v.lane, TMP.w);
    v.x = TMP.x - tz * off + v.ox;
    v.z = TMP.z + tx * off + v.oz;
    v.y = TMP.y;
    // (turned off the lane's heading while it steers back into it after a knock)
    v.fx = tx;
    v.fz = tz;
    v.yaw = Math.atan2(tx, tz) + (v.oyaw ?? 0) + (v.kyaw ?? 0);
    v.vx = tx * v.speed;
    v.vz = tz * v.speed;
    // pitched to the grade
    this.sample(v.s + 2 * v.dir, TMP2);
    this.sample(v.s - 2 * v.dir, TMP3);
    v.group.position.set(v.x, v.y, v.z);
    v.group.rotation.set(-Math.atan2(TMP2.y - TMP3.y, 4), v.yaw, 0, 'YXZ');
    v.box.x = v.x;
    v.box.z = v.z;
    v.box.rot = v.yaw;
  }

  // you (or a cop) shoved v: it lurches, stops for a moment and honks
  // (mass: v's; by: the mass of what hit it). Returns how far it actually moved.
  shove(v, dx, dz, vel, mass, by = 1, at = null) {
    const moved = bump(v, dx, dz, vel, mass, by, at);
    const k = rattle(mass, by);
    v.speed *= 1 - 0.4 * k;
    if (v.stun <= 0 && v.honked <= 0) {
      this.honks.push(v);
      v.honked = 3;
    }
    v.stun = Math.max(v.stun, 1.4 * k);
    return moved;
  }
}

const TMP = {}, TMP2 = {}, TMP3 = {};
