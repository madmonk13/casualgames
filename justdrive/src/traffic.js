// City traffic. Cars drive on the right along the street grid: each one follows a lane down a
// block, then a curve through the intersection (straight on, or a right turn from the kerb
// lane, a left from the inner one), signalling before it turns. They keep their distance from
// whatever's ahead, you included, stop for red lights (and amber, unless they're too close to
// stop), and on green still only go in if nothing crossing their path is in the intersection,
// so a left turn waits for a gap in the oncoming traffic. There's a fixed pool of vehicles that is
// moved round to stay near the player: one that falls far behind reappears somewhere you
// can't see (round a corner, behind a block) or a long way off, so nothing pops into view.

import * as THREE from 'three';
import { buildVehicle, randomPaint } from './vehicles.js';
import { setPool } from './nightlights.js';
import { BLOCKS, streetAt, ROAD_W, LANE_W, heightAt } from './city.js';
import { bump, settle, rattle, clearBump, STRAND_GONE } from './bump.js';

const COUNT = 30; // vehicles in the pool
const NEAR = 30; // never spawn closer to the player than this...
const SPAWN = 170; // ...or further than this
const DESPAWN = 230; // past this a vehicle is moved
const SEEN = 140; // a spawn closer than this must be out of the player's line of sight
const STOP_BACK = ROAD_W / 2 + 3.5; // lanes end this far before an intersection's centre
const LANE_OFF = [LANE_W / 2, LANE_W * 1.5]; // inner and kerb lane offsets from the centre line
const ACCEL = 3;
const DECEL = 9;
const GAP = 2.5; // bumper-to-bumper distance cars keep when stopped
const SIGNAL = 30; // start signalling this far before a turn
const STOP_DECEL = 4; // m/s² cars plan to brake at for a light (amber: too close to stop like this and they go)
const WAIT_MAX = 5; // after waiting this long at an intersection, go anyway
const STALL_MAX = 6; // stuck this long with something in the way: squeeze through it
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // +x, +z, -x, -z
const TURN_SAMPLES = 40; // points along each curve through an intersection
const TURN_PACE = 0.55; // share of cruising speed taken round a corner...
const SLOW_IN = 0.45; // ...easing down to it over the approach (m/s less per metre closer)
const TYPES = [['sedan', 30], ['hatch', 20], ['motorbike', 9], ['suv', 18], ['pickup', 8], ['van', 10], ['boxtruck', 7], ['bus', 7]];

function pickType() {
  const total = TYPES.reduce((a, [, w]) => a + w, 0);
  let x = Math.random() * total;
  for (const [t, w] of TYPES) if ((x -= w) < 0) return t;
  return 'sedan';
}

const inGrid = (i, j) => i >= 0 && j >= 0 && i <= BLOCKS && j <= BLOCKS;

// The lane down a block: from node (i, j) heading dir d, lane k (0 inner, 1 kerb)
export function lanePath(i, j, d, k) {
  const [fx, fz] = DIRS[d];
  const rx = -fz, rz = fx; // right-hand side: traffic keeps right
  const ax = streetAt(i), az = streetAt(j), bx = streetAt(i + fx), bz = streetAt(j + fz);
  const off = LANE_OFF[k];
  const x0 = ax + fx * STOP_BACK + rx * off, z0 = az + fz * STOP_BACK + rz * off;
  const x1 = bx - fx * STOP_BACK + rx * off, z1 = bz - fz * STOP_BACK + rz * off;
  return { kind: 'lane', i, j, d, k, x0, z0, x1, z1, fx, fz, len: Math.hypot(x1 - x0, z1 - z0), ni: i + fx, nj: j + fz };
}

// turn: 0 straight, 1 right, -1 left
const turnDir = (d, turn) => (d + (turn === 1 ? 1 : turn === -1 ? 3 : 0)) % 4; // DIRS turns right as the index rises
const laneFor = (k, turn) => (turn === 1 ? 1 : turn === -1 ? 0 : k);
export const laneKey = (lane) => `${lane.i},${lane.j},${lane.d},${lane.k}`;

// The curve through intersection (ni, nj) from the end of one lane to the start of the next
const turnCache = new Map();
// (k2: the lane to come out in; by default the one the turn naturally leads to)
function turnPath(from, turn, k2 = laneFor(from.k, turn)) {
  const d2 = turnDir(from.d, turn);
  const key = `${from.ni},${from.nj},${from.d},${from.k},${turn},${k2}`;
  let t = turnCache.get(key);
  if (t) return t;
  const out = lanePath(from.ni, from.nj, d2, k2);
  const p0 = [from.x1, from.z1], p3 = [out.x0, out.z0];
  const h = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * (turn ? 0.55 : 0.33);
  const p1 = [p0[0] + from.fx * h, p0[1] + from.fz * h], p2 = [p3[0] - out.fx * h, p3[1] - out.fz * h];
  // sample the bezier finely, with its true heading (from the curve's derivative) at each point,
  // so a car's heading turns smoothly rather than in steps
  const pts = [];
  let len = 0;
  for (let n = 0; n <= TURN_SAMPLES; n++) {
    const u = n / TURN_SAMPLES, a = (1 - u) ** 3, b = 3 * (1 - u) ** 2 * u, c = 3 * (1 - u) * u * u, e = u ** 3;
    const x = a * p0[0] + b * p1[0] + c * p2[0] + e * p3[0], z = a * p0[1] + b * p1[1] + c * p2[1] + e * p3[1];
    const da = -3 * (1 - u) ** 2, db = 3 * (1 - u) ** 2 - 6 * u * (1 - u), dc = 6 * u * (1 - u) - 3 * u * u, de = 3 * u * u;
    let fx = da * p0[0] + db * p1[0] + dc * p2[0] + de * p3[0], fz = da * p0[1] + db * p1[1] + dc * p2[1] + de * p3[1];
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    if (pts.length) len += Math.hypot(x - pts[pts.length - 1].x, z - pts[pts.length - 1].z);
    pts.push({ x, z, fx, fz, s: len });
  }
  t = { kind: 'turn', turn, from: from.d, ni: from.ni, nj: from.nj, pts, len, out };
  turnCache.set(key, t);
  return t;
}

// position and heading at distance s along a path, into o = { x, z, fx, fz }
function sample(path, s, o) {
  if (path.kind === 'lane') {
    const u = Math.min(1, Math.max(0, s / path.len));
    o.x = path.x0 + (path.x1 - path.x0) * u;
    o.z = path.z0 + (path.z1 - path.z0) * u;
    o.fx = path.fx;
    o.fz = path.fz;
    return o;
  }
  const pts = path.pts;
  let n = 1;
  while (n < pts.length - 1 && pts[n].s < s) n++;
  const a = pts[n - 1], b = pts[n];
  const u = Math.min(1, Math.max(0, (s - a.s) / Math.max(1e-6, b.s - a.s)));
  o.x = a.x + (b.x - a.x) * u;
  o.z = a.z + (b.z - a.z) * u;
  // blend the headings either side, so it turns continuously between samples
  const hx = a.fx + (b.fx - a.fx) * u, hz = a.fz + (b.fz - a.fz) * u, l = Math.hypot(hx, hz) || 1;
  o.fx = hx / l;
  o.fz = hz / l;
  return o;
}

// the turns open at the end of a lane: no U-turns, and only onto streets that exist
// Blocks of street traffic never uses (the highway's ramp takes one), as "i,j,i2,j2" both ways
const CLOSED = new Set();
export function closeStreet(i, j, i2, j2) {
  CLOSED.add(`${i},${j},${i2},${j2}`);
  CLOSED.add(`${i2},${j2},${i},${j}`);
}
export const streetClosed = (i, j, i2, j2) => CLOSED.has(`${i},${j},${i2},${j2}`);

function choices(lane) {
  const all = [0, 1, -1].filter((t) => {
    const [fx, fz] = DIRS[turnDir(lane.d, t)];
    return inGrid(lane.ni + fx, lane.nj + fz) && !streetClosed(lane.ni, lane.nj, lane.ni + fx, lane.nj + fz);
  });
  const fit = all.filter((t) => t === 0 || (t === 1 && lane.k === 1) || (t === -1 && lane.k === 0));
  return fit.length ? fit : all;
}

const tmp = { x: 0, z: 0, fx: 0, fz: 1 };

// (the first time a stranded car's seen to: true once, so it's taken out of its intersection's queue once)
function path0(v) {
  if (v.leftQueue) return false;
  v.leftQueue = true;
  return true;
}

export class Traffic {
  constructor(scene, city, signals = null, count = COUNT) {
    this.count = count;
    this.scene = scene;
    this.city = city;
    this.signals = signals; // the traffic lights (signals.js), if there are any
    this.works = null; // the roadworks (construction.js): closed lanes to keep out of
    this.rail = null; // the railway (rail.js): level crossings to wait at
    this.vehicles = [];
    this.nodes = new Map(); // "i,j" -> vehicles in that intersection
    this.honks = []; // vehicles that honked since the game last read them
    this.clock = 0;
  }

  reset(px, pz) {
    for (const v of this.vehicles) this.scene.remove(v.group);
    this.vehicles.length = 0;
    this.nodes.clear();
    for (let n = 0; n < this.count; n++) {
      const type = pickType();
      const built = buildVehicle(type, randomPaint(Math.random, type), { variant: Math.random() });
      const v = {
        type, group: built.group, spec: built.spec, blinkers: built.blinkers, pool: built.pool,
        x: 0, z: 0, yaw: 0, vx: 0, vz: 0, ox: 0, oz: 0, speed: 0, cruise: 0,
        stun: 0, wait: 0, stall: 0, ghost: 0, turn: 0, path: null, s: 0, honked: 0,
      };
      v.box = { x: 0, z: 0, hw: v.spec.W / 2, hl: v.spec.L / 2, rot: 0 };
      this.scene.add(v.group);
      this.vehicles.push(v);
      this.place(v, px, pz, 12);
    }
  }

  // put a vehicle somewhere on a lane between minDist and SPAWN from the player, clear of others
  place(v, px, pz, minDist = NEAR) {
    this.leave(v);
    for (let tries = 0; tries < 40; tries++) {
      const i = Math.floor(Math.random() * (BLOCKS + 1)), j = Math.floor(Math.random() * (BLOCKS + 1));
      const d = Math.floor(Math.random() * 4);
      const [fx, fz] = DIRS[d];
      if (!inGrid(i + fx, j + fz) || streetClosed(i, j, i + fx, j + fz)) continue;
      const lane = lanePath(i, j, d, Math.random() < 0.5 ? 0 : 1);
      if (this.works?.isClosed(lane)) continue;
      const s = Math.random() * lane.len;
      sample(lane, s, tmp);
      const dist = Math.hypot(tmp.x - px, tmp.z - pz);
      if (dist < minDist || dist > SPAWN) continue;
      // (the first fill, before you start, can go anywhere)
      if (minDist >= NEAR && dist < SEEN && this.city?.lineOfSight(px, pz, tmp.x, tmp.z)) continue;
      if (this.vehicles.some((o) => o !== v && o.path && Math.hypot(o.x - tmp.x, o.z - tmp.z) < 14)) continue;
      if (this.rail?.onLine(tmp.x, tmp.z)) continue;
      v.path = lane;
      v.s = s;
      v.turn = this.chooseTurn(lane);
      v.cruise = (v.type === 'bus' || v.type === 'boxtruck' ? 9 : 11) + Math.random() * 3;
      v.speed = v.cruise * 0.8;
      clearBump(v);
      v.leftQueue = false;
      v.stun = v.wait = v.stall = v.ghost = 0;
      this.pose(v);
      v.group.visible = true;
      return true;
    }
    v.group.visible = false;
    v.path = null;
    return false;
  }

  chooseTurn(lane) {
    const c = choices(lane);
    // mostly straight on, sometimes a turn
    if (c.includes(0) && Math.random() < 0.55) return 0;
    return c[Math.floor(Math.random() * c.length)];
  }

  nodeList(i, j) {
    const k = `${i},${j}`;
    if (!this.nodes.has(k)) this.nodes.set(k, []);
    return this.nodes.get(k);
  }

  leave(v) {
    if (v.path?.kind !== 'turn') return;
    const list = this.nodeList(v.path.ni, v.path.nj);
    const at = list.indexOf(v);
    if (at >= 0) list.splice(at, 1);
  }

  // May v go into the intersection at the end of its lane? Yes if nothing in there crosses its
  // path: cars from the same direction are fine, and so are oncoming ones if nobody turns left.
  mayEnter(v) {
    const lane = v.path;
    for (const o of this.nodeList(lane.ni, lane.nj)) {
      if (o.path.from === lane.d) continue;
      if (o.path.from === (lane.d + 2) % 4 && o.path.turn !== -1 && v.turn !== -1) continue;
      return false;
    }
    return true;
  }

  // could you see v from where you are?
  inSight(v, player) {
    const d = Math.hypot(v.x - player.x, v.z - player.z);
    if (d < NEAR) return true;
    return d < SEEN && (this.city?.lineOfSight(player.x, player.z, v.x, v.z) ?? true);
  }

  // The player is a { x, z, hw, hl, rot, vx, vz } box everyone keeps clear of
  update(dt, player) {
    this.clock += dt;
    for (const v of this.vehicles) {
      if (!v.path) {
        // nowhere hidden to put it last time: try again in a moment rather than every frame
        v.retry = (v.retry ?? 0) - dt;
        if (v.retry <= 0 && !this.place(v, player.x, player.z)) v.retry = 0.5;
        continue;
      }
      const d = Math.hypot(v.x - player.x, v.z - player.z);
      // (one left stranded by a hit is cleared away once you've left it behind)
      if (d > DESPAWN || (v.stranded && d > STRAND_GONE && !this.inSight(v, player))) {
        this.place(v, player.x, player.z);
        continue;
      }
      this.drive(v, dt, player);
    }
  }

  drive(v, dt, player) {
    // knocked out of the traffic: it sits where it ended up (out of the intersection's queue, so
    // it doesn't hold up the cross traffic)
    if (v.stranded) {
      if (path0(v)) this.leave(v);
      v.speed = 0;
      settle(v, dt);
      this.pose(v);
      if (v.blinkers) for (const b of v.blinkers) if (b) b.visible = false;
      return;
    }
    const path = v.path;
    sample(path, v.s, tmp);
    const fx = tmp.fx, fz = tmp.fz, rx = -fz, rz = fx;
    const myHalf = v.spec.L / 2;

    // the nearest thing ahead in (or overlapping) our lane
    let gap = Infinity, blocker = null;
    const check = (x, z, hw, hl, who = null) => {
      const dx = x - v.x, dz = z - v.z;
      const along = dx * fx + dz * fz, side = Math.abs(dx * rx + dz * rz);
      if (along <= 0 || along > 40 || side > v.spec.W / 2 + hw + 0.5) return;
      if (along - myHalf - hl < gap) [gap, blocker] = [along - myHalf - hl, who];
    };
    const myYaw = Math.atan2(fx, fz);
    for (const s of this.city?.dynamic ?? []) check(s.box.x, s.box.z, 2.2, 2.2);
    for (const o of this.vehicles) {
      if (o === v || !o.path) continue;
      // squeezing through a jammed intersection: ignore the cars crossing our path, but never
      // the ones going our way (or we'd drive straight into the back of them)
      if (v.ghost > 0) {
        if (o.stranded) continue;
        const d = Math.atan2(Math.sin(o.yaw - myYaw), Math.cos(o.yaw - myYaw));
        if (Math.abs(d) > 0.5) continue;
      }
      check(o.x, o.z, o.spec.W / 2, o.spec.L / 2, o);
    }
    // the player, measured as the larger of their half sizes since they can be at any angle
    const pr = Math.max(player.hw, player.hl);
    check(player.x, player.z, pr, pr);

    let want = v.cruise * (path.kind === 'turn' && path.turn ? TURN_PACE : 1);
    // coming up to a corner: ease down gradually rather than braking at the last moment
    if (path.kind === 'lane' && v.turn) want = Math.min(want, v.cruise * TURN_PACE + (path.len - v.s) * SLOW_IN);
    if (gap < Infinity) want = Math.min(want, Math.max(0, gap - GAP) * 1.1);

    // the traffic light at the end of the lane: stop at the line for red, and for amber unless
    // it's too late to stop comfortably
    const left = path.len - v.s;
    let red = false;
    if (path.kind === 'lane' && this.signals && left < 45) {
      const light = this.signals.state(path.ni, path.nj, path.d, this.clock);
      const stopIn = left - 0.5;
      if (light === 'red' || (light === 'amber' && stopIn > (v.speed * v.speed) / (2 * STOP_DECEL))) {
        red = true;
        want = Math.min(want, Math.sqrt(2 * STOP_DECEL * Math.max(0, stopIn - 0.5)));
        v.wait = 0;
      }
    }
    // a level crossing ahead (rail.js): wait at the line while its lights are on, or if there's no
    // room to get right across
    if (this.rail && path.kind === 'lane' && fz !== 0) {
      const h = this.rail.hold(v.x, v.z, null, fx, fz, v.speed, STOP_DECEL, gap, v.spec.L);
      if (h < Infinity) {
        red = true;
        want = Math.min(want, Math.sqrt(2 * STOP_DECEL * Math.max(0, h - 0.5)));
        v.wait = 0;
      }
    }
    // on green, waiting our turn: nothing crossing our path may be in the intersection
    if (!red && path.kind === 'lane' && left < 14) {
      if (!this.mayEnter(v) && v.wait < WAIT_MAX) {
        want = Math.min(want, Math.max(0, left - 0.5) * 1.2);
        if (v.speed < 0.5) v.wait += dt;
      }
    }

    // stuck behind something for ages (usually you): lean on the horn, then squeeze past
    if (want < 0.5 && v.speed < 0.5 && !red) {
      v.stall += dt;
      if (v.stall > 2.5 && v.honked <= 0 && Math.hypot(player.x - v.x, player.z - v.z) < 16) {
        this.honks.push(v);
        v.honked = 4;
      }
      // (only inside an intersection, where cars can gridlock each other; a queue just waits)
      // (and only where you can't see it: in front of you, cars wait and honk, never drive through
      // each other)
      // (and past a car left stranded in the lane, where you can't see)
      if (v.stall > STALL_MAX && (path.kind === 'turn' || blocker?.stranded) && !this.inSight(v, player)) {
        v.ghost = 2;
        v.stall = 0;
      }
    } else v.stall = Math.max(0, v.stall - dt);
    v.ghost = Math.max(0, v.ghost - dt);
    // squeezing through and you come round the corner: stop it
    if (v.ghost > 0 && this.inSight(v, player)) v.ghost = 0;
    v.honked = Math.max(0, v.honked - dt);

    if (v.stun > 0) {
      v.stun -= dt;
      want = 0;
    }
    v.speed += Math.max(-DECEL * dt, Math.min(ACCEL * dt, want - v.speed));
    v.s += v.speed * dt;
    // ended up inside the car in front (a shove, or a squeeze gone wrong): ease back out of it
    if (gap < 0 && v.speed < 0.5) v.s = Math.max(0, v.s - Math.min(-gap, 3 * dt));

    // on to the next piece of road
    while (v.s >= v.path.len) {
      v.s -= v.path.len;
      if (v.path.kind === 'lane') {
        // come out in the other lane if roadworks have this one closed
        let k2 = laneFor(v.path.k, v.turn);
        const d2 = turnDir(v.path.d, v.turn);
        if (this.works?.isClosed(lanePath(v.path.ni, v.path.nj, d2, k2))) k2 = 1 - k2;
        const t = turnPath(v.path, v.turn, k2);
        v.wait = 0;
        v.path = t;
        this.nodeList(t.ni, t.nj).push(v);
      } else {
        this.leave(v);
        v.path = v.path.out;
        v.turn = this.chooseTurn(v.path);
      }
    }

    // after dark, its headlights' light reaches to whatever's in front or just into the next
    // intersection, and pulls in going round a corner (so it never paints into a wall)
    if (this.lit && v.pool && Math.abs(v.x - player.x) + Math.abs(v.z - player.z) < 260) {
      const free = v.path.kind === 'turn' ? 2 : Math.min(gap, v.path.len - v.s - myHalf + 7);
      setPool(v.pool, free, dt);
    }
    // a shove from the player slides it, then it eases back into the lane
    settle(v, dt);
    this.pose(v);

    // signal for the turn ahead
    const blinkOn = this.clock * 2.5 % 1 < 0.5;
    const signalling = v.path.kind === 'lane' && v.turn && v.path.len - v.s < SIGNAL;
    if (v.blinkers) {
      if (v.blinkers[0]) v.blinkers[0].visible = signalling && v.turn === -1 && blinkOn;
      if (v.blinkers[1]) v.blinkers[1].visible = signalling && v.turn === 1 && blinkOn;
    }
  }

  pose(v) {
    sample(v.path, v.s, tmp);
    v.x = tmp.x + v.ox;
    v.z = tmp.z + v.oz;
    // (turned off the lane's heading while it steers back into it after a knock)
    v.fx = tmp.fx;
    v.fz = tmp.fz;
    v.yaw = Math.atan2(tmp.fx, tmp.fz) + (v.oyaw ?? 0) + (v.kyaw ?? 0);
    v.vx = tmp.fx * v.speed;
    v.vz = tmp.fz * v.speed;
    const y = heightAt(v.x, v.z);
    // pitch to the slope along the way it's heading
    const ahead = heightAt(v.x + tmp.fx * 2, v.z + tmp.fz * 2), behind = heightAt(v.x - tmp.fx * 2, v.z - tmp.fz * 2);
    v.group.position.set(v.x, y, v.z);
    v.group.rotation.set(-Math.atan2(ahead - behind, 4), v.yaw, 0, 'YXZ');
    v.box.x = v.x;
    v.box.z = v.z;
    v.box.rot = v.yaw;
  }

  // the player shoved v by (dx, dz) while moving at vel: it lurches and stops for a moment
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

  // is there a vehicle within r of (x, z)?
  near(x, z, r) {
    return this.vehicles.some((v) => v.path && Math.hypot(v.x - x, v.z - z) < r);
  }
}
