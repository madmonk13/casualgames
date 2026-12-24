// City traffic. Cars drive on the right along the streets (roads.js): each one follows a lane
// down a street to the stop line, then a curve through the intersection onto another (straight
// on, or a right turn from the right-hand lane, a left from the left-hand one), signalling before
// it turns. One-way streets are only driven one way; a dead end, a car turns round in. They keep
// their distance from whatever's ahead, you included, stop for red lights (and amber, unless
// they're too close to stop), and on green still only go in if nothing crossing their path is in
// the intersection, so a left turn waits for a gap in the oncoming traffic. There's a fixed pool
// of vehicles that is moved round to stay near the player: one that falls far behind reappears
// somewhere you can't see (round a corner, behind a block) or a long way off, so nothing pops
// into view.
//
// The streetcars are traffic too, but each keeps to its line: up its street in the inside lane,
// round at the end of the line and back down, for ever. They aren't moved round after you, so
// they're always out there somewhere on Westlake and Broadway.

import { buildVehicle, randomPaint } from './vehicles.js';
import { setPool } from './nightlights.js';
import { heightAt } from './city.js';
import { NODES, EDGES, KIND, at, lanes, laneOffset, leaving } from './roads.js';
import { bump, settle, rattle, clearBump, STRAND_GONE } from './bump.js';

const COUNT = 30; // vehicles in the pool
const NEAR = 30; // never spawn closer to the player than this...
const SPAWN = 170; // ...or further than this
const DESPAWN = 230; // past this a vehicle is moved
const SEEN = 140; // a spawn closer than this must be out of the player's line of sight
const ACCEL = 3;
const DECEL = 9;
const GAP = 2.5; // bumper-to-bumper distance cars keep when stopped
const SIGNAL = 30; // start signalling this far before a turn
const STOP_DECEL = 4; // m/s² cars plan to brake at for a light (amber: too close to stop like this and they go)
const WAIT_MAX = 5; // after waiting this long at an intersection, go anyway
const STALL_MAX = 6; // stuck this long with something in the way: squeeze through it
const TURN_SAMPLES = 24; // points along each curve through an intersection
const TURN_PACE = 0.55; // share of cruising speed taken round a corner...
const SLOW_IN = 0.45; // ...easing down to it over the approach (m/s less per metre closer)
const TYPES = [['sedan', 30], ['hatch', 20], ['motorbike', 9], ['suv', 18], ['pickup', 8], ['van', 10], ['boxtruck', 7], ['bus', 7]];

// the streetcar lines: a street (by name), which stretch of it (keep), and how many cars ride it
const LINES = [
  // (South Lake Union: Westlake from Denny up to the lake)
  { name: 'Westlake Avenue N', cars: 2, keep: (e) => Math.max(NODES[e.a].z, NODES[e.b].z) <= 1761 },
  // (First Hill: up Broadway from Jackson to Denny)
  { name: 'Broadway', cars: 2, keep: (e) => Math.min(NODES[e.a].z, NODES[e.b].z) >= -461 },
];
const CABLE_SPEED = 9; // m/s, a streetcar's easy pace

// The street's edges in order end to end, as { e, dir } along it, or null if it isn't one line
function lineSteps(name, keep = () => true) {
  const es = EDGES.filter((e) => e.name === name && e.kind === KIND.street && keep(e));
  if (!es.length) return null;
  const deg = new Map();
  for (const e of es) for (const n of [e.a, e.b]) deg.set(n, (deg.get(n) ?? 0) + 1);
  let n = [...deg].find(([, d]) => d === 1)?.[0];
  if (n === undefined) return null;
  const steps = [], left = new Set(es);
  while (left.size) {
    const e = [...left].find((q) => q.a === n || q.b === n);
    if (!e) break;
    left.delete(e);
    const dir = e.a === n ? 1 : -1;
    if (!lanes(e, dir) || !lanes(e, -dir)) return null; // (both ways, or it can't come back)
    steps.push({ e, dir });
    n = dir > 0 ? e.b : e.a;
  }
  return steps;
}

function pickType() {
  const total = TYPES.reduce((a, [, w]) => a + w, 0);
  let x = Math.random() * total;
  for (const [t, w] of TYPES) if ((x -= w) < 0) return t;
  return 'sedan';
}

// ---------- the lanes ----------
// The lane along edge e going dir (1: a->b, -1: b->a), lane k (0: the leftmost), as a polyline
// of { x, z, fx, fz, s } from its start (just out of the node behind) to its stop line
const laneCache = new Map();
export function lanePath(e, dir, k) {
  const key = `${e.id},${dir},${k}`;
  let L = laneCache.get(key);
  if (L) return L;
  const off = laneOffset(e, dir, k);
  // the stretch of centre line it runs along, in its own direction of travel
  const c0 = dir > 0 ? e.clear[0] : e.clear[1], c1 = e.len - (dir > 0 ? e.clear[1] : e.clear[0]);
  const ss = [c0];
  for (const p of e.pts) {
    const s = dir > 0 ? p.s : e.len - p.s;
    if (s > c0 + 0.5 && s < c1 - 0.5) ss.push(s);
  }
  ss.sort((a, b) => a - b);
  ss.push(Math.max(c0 + 0.5, c1));
  const pts = [];
  const A = { x: 0, z: 0, fx: 0, fz: 1 }, B = { x: 0, z: 0, fx: 0, fz: 1 };
  let len = 0;
  for (const s of ss) {
    // its heading there, smoothed over a metre either side (so a bend in the street is a bend in the lane)
    const sa = dir > 0 ? s - 0.8 : e.len - s + 0.8, sb = dir > 0 ? s + 0.8 : e.len - s - 0.8;
    at(e, sa, A);
    at(e, sb, B);
    let fx = B.x - A.x, fz = B.z - A.z;
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    const c = at(e, dir > 0 ? s : e.len - s);
    const x = c.x - fz * off, z = c.z + fx * off; // (to the right of the way of travel)
    if (pts.length) len += Math.hypot(x - pts[pts.length - 1].x, z - pts[pts.length - 1].z);
    pts.push({ x, z, fx, fz, s: len });
  }
  L = {
    kind: 'lane', e, dir, k, pts, len: Math.max(0.5, len),
    from: dir > 0 ? e.a : e.b, ni: dir > 0 ? e.b : e.a, end: dir > 0 ? 1 : 0, // (the node it leads to, and which end of e that is)
    fx: pts[pts.length - 1].fx, fz: pts[pts.length - 1].fz,
  };
  laneCache.set(key, L);
  return L;
}
export const laneKey = (lane) => `${lane.e.id},${lane.dir},${lane.k}`;

// The ways on from the end of lane L: { e, dir, turn (0 straight, 1 right, -1 left), k2 } onto
// every street out of the node with a lane going our way (a U-turn only at a dead end)
const exitCache = new Map();
export function exits(L) {
  const key = laneKey(L);
  let out = exitCache.get(key);
  if (out) return out;
  out = [];
  const n = NODES[L.ni];
  for (const { e, end } of n.ends) {
    if (e.kind !== KIND.street) continue;
    const dir = end === 0 ? 1 : -1;
    const m = lanes(e, dir);
    if (!m) continue;
    const d = leaving(e, end);
    const cos = L.fx * d.x + L.fz * d.z, cross = L.fx * d.z - L.fz * d.x;
    if (e === L.e) {
      if (n.ends.filter((q) => q.e.kind === KIND.street).length > 1) continue;
    } else if (cos < -0.85) continue; // (doubling back down another street)
    const ang = Math.atan2(cross, cos); // (> 0: to the right, which is (-fz, fx))
    const turn = e === L.e ? -1 : Math.abs(ang) < 0.55 ? 0 : ang > 0 ? 1 : -1;
    const k2 = turn === 1 ? m - 1 : turn === -1 ? 0 : Math.min(L.k, m - 1);
    out.push({ e, dir, turn, k2 });
  }
  exitCache.set(key, out);
  return out;
}
// the ways on that suit the lane it's in (right from the right-hand lane, left from the left)
function fits(L, x) {
  const n = lanes(L.e, L.dir);
  return n === 1 || x.turn === 0 || (x.turn === 1 && L.k === n - 1) || (x.turn === -1 && L.k === 0);
}

// The curve through the intersection from the end of one lane to the start of the next
const turnCache = new Map();
export function turnPath(from, x) {
  const key = `${laneKey(from)}>${x.e.id},${x.dir},${x.k2}`;
  let t = turnCache.get(key);
  if (t) return t;
  const out = lanePath(x.e, x.dir, x.k2);
  const a = from.pts[from.pts.length - 1], o = out.pts[0];
  const p0 = [a.x, a.z], p3 = [o.x, o.z];
  const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
  const h = dist * (x.turn ? 0.55 : 0.33) + (x.e === from.e ? 4 : 0);
  const p1 = [p0[0] + a.fx * h, p0[1] + a.fz * h], p2 = [p3[0] - o.fx * h, p3[1] - o.fz * h];
  // sample the bezier finely, with its true heading (from the curve's derivative) at each point,
  // so a car's heading turns smoothly rather than in steps
  const pts = [];
  let len = 0;
  for (let n = 0; n <= TURN_SAMPLES; n++) {
    const u = n / TURN_SAMPLES, A = (1 - u) ** 3, B = 3 * (1 - u) ** 2 * u, C = 3 * (1 - u) * u * u, E = u ** 3;
    const px = A * p0[0] + B * p1[0] + C * p2[0] + E * p3[0], pz = A * p0[1] + B * p1[1] + C * p2[1] + E * p3[1];
    const da = -3 * (1 - u) ** 2, db = 3 * (1 - u) ** 2 - 6 * u * (1 - u), dc = 6 * u * (1 - u) - 3 * u * u, de = 3 * u * u;
    let fx = da * p0[0] + db * p1[0] + dc * p2[0] + de * p3[0], fz = da * p0[1] + db * p1[1] + dc * p2[1] + de * p3[1];
    const fl = Math.hypot(fx, fz);
    if (fl < 1e-6) {
      fx = n ? pts[n - 1].fx : a.fx;
      fz = n ? pts[n - 1].fz : a.fz;
    } else {
      fx /= fl;
      fz /= fl;
    }
    if (pts.length) len += Math.hypot(px - pts[pts.length - 1].x, pz - pts[pts.length - 1].z);
    pts.push({ x: px, z: pz, fx, fz, s: len });
  }
  t = { kind: 'turn', turn: x.turn, ni: from.ni, inX: from.fx, inZ: from.fz, pts, len: Math.max(0.5, len), out };
  turnCache.set(key, t);
  return t;
}

// position and heading at distance s along a path, into o = { x, z, fx, fz }
export function sample(path, s, o) {
  const pts = path.pts;
  let n = 1;
  while (n < pts.length - 1 && pts[n].s < s) n++;
  const a = pts[n - 1], b = pts[n] || a;
  const u = Math.min(1, Math.max(0, (s - a.s) / Math.max(1e-6, b.s - a.s)));
  o.x = a.x + (b.x - a.x) * u;
  o.z = a.z + (b.z - a.z) * u;
  // blend the headings either side, so it turns continuously between samples
  const hx = a.fx + (b.fx - a.fx) * u, hz = a.fz + (b.fz - a.fz) * u, l = Math.hypot(hx, hz) || 1;
  o.fx = hx / l;
  o.fz = hz / l;
  return o;
}

// the streets traffic drives, for spawning: weighted by length
const DRIVEN = [];
for (const e of EDGES) {
  if (e.kind !== KIND.street) continue;
  for (const dir of [1, -1]) if (lanes(e, dir)) DRIVEN.push({ e, dir, w: e.len * lanes(e, dir) });
}
const DRIVEN_W = DRIVEN.reduce((a, d) => a + d.w, 0);
function randomLane() {
  let x = Math.random() * DRIVEN_W;
  for (const d of DRIVEN) if ((x -= d.w) < 0) return lanePath(d.e, d.dir, Math.floor(Math.random() * lanes(d.e, d.dir)));
  const d = DRIVEN[0];
  return lanePath(d.e, d.dir, 0);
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
    this.vehicles = [];
    this.nodes = new Map(); // node id -> vehicles in that intersection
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
        stun: 0, wait: 0, stall: 0, ghost: 0, turn: 0, next: null, path: null, s: 0, honked: 0,
      };
      v.box = { x: 0, z: 0, hw: v.spec.W / 2, hl: v.spec.L / 2, rot: 0 };
      this.scene.add(v.group);
      this.vehicles.push(v);
      this.place(v, px, pz, 12);
    }
    // the cable cars, spread out along each line's round trip
    for (const line of LINES) {
      const steps = lineSteps(line.name, line.keep);
      if (!steps || steps.length < 2) continue;
      const round = [...steps, ...[...steps].reverse().map(({ e, dir }) => ({ e, dir: -dir }))];
      for (let n = 0; n < line.cars; n++) {
        const built = buildVehicle('cablecar', randomPaint(Math.random, 'cablecar'));
        const v = {
          type: 'cablecar', cable: true, round, group: built.group, spec: built.spec, blinkers: null, pool: built.pool,
          x: 0, z: 0, yaw: 0, vx: 0, vz: 0, ox: 0, oz: 0, speed: 0, cruise: CABLE_SPEED,
          stun: 0, wait: 0, stall: 0, ghost: 0, turn: 0, next: null, path: null, s: 0, honked: 0, bell: Math.random() * 6,
        };
        v.box = { x: 0, z: 0, hw: v.spec.W / 2, hl: v.spec.L / 2, rot: 0 };
        this.scene.add(v.group);
        this.vehicles.push(v);
        this.board(v, Math.floor(((n + 0.5) / line.cars) * round.length));
      }
    }
  }

  // set cable car v going again from the start of leg i of its round trip
  board(v, i) {
    this.leave(v);
    const { e, dir } = v.round[i % v.round.length];
    v.path = lanePath(e, dir, 0);
    v.s = Math.min(2, v.path.len / 2);
    this.chooseNext(v);
    v.speed = 0;
    clearBump(v);
    v.stranded = false;
    v.stun = v.wait = v.stall = v.ghost = 0;
    this.pose(v);
    v.group.visible = true;
  }

  // put a vehicle somewhere on a lane between minDist and SPAWN from the player, clear of others
  place(v, px, pz, minDist = NEAR) {
    this.leave(v);
    for (let tries = 0; tries < 40; tries++) {
      const lane = randomLane();
      const s = Math.random() * lane.len;
      sample(lane, s, tmp);
      const dist = Math.hypot(tmp.x - px, tmp.z - pz);
      if (dist < minDist || dist > SPAWN) continue;
      // (the first fill, before you start, can go anywhere)
      if (minDist >= NEAR && dist < SEEN && this.city?.lineOfSight(px, pz, tmp.x, tmp.z)) continue;
      if (this.vehicles.some((o) => o !== v && o.path && Math.hypot(o.x - tmp.x, o.z - tmp.z) < 14)) continue;
      v.path = lane;
      v.s = s;
      this.chooseNext(v);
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

  // where v goes at the end of its lane: mostly straight on, sometimes a turn
  chooseNext(v) {
    if (v.cable) {
      // on along the line; at its end, round and back the other way
      const R = v.round, i = R.findIndex((q) => q.e === v.path.e && q.dir === v.path.dir);
      const nx = R[(i + 1) % R.length];
      v.next = { e: nx.e, dir: nx.dir, turn: nx.e === v.path.e ? -1 : 0, k2: 0 };
      v.turn = 0; // (no blinkers)
      return;
    }
    const all = exits(v.path);
    const fit = all.filter((x) => fits(v.path, x));
    const c = fit.length ? fit : all;
    const straight = c.find((x) => x.turn === 0);
    v.next = straight && Math.random() < 0.55 ? straight : c[Math.floor(Math.random() * c.length)] || null;
    v.turn = v.next ? v.next.turn : 0;
  }

  nodeList(n) {
    if (!this.nodes.has(n)) this.nodes.set(n, []);
    return this.nodes.get(n);
  }

  leave(v) {
    if (v.path?.kind !== 'turn') return;
    const list = this.nodeList(v.path.ni);
    const at = list.indexOf(v);
    if (at >= 0) list.splice(at, 1);
  }

  // May v go into the intersection at the end of its lane? Yes if nothing in there crosses its
  // path: cars from the same direction are fine, and so are oncoming ones if nobody turns left.
  mayEnter(v) {
    const lane = v.path;
    for (const o of this.nodeList(lane.ni)) {
      const cos = o.path.inX * lane.fx + o.path.inZ * lane.fz;
      if (cos > 0.8) continue;
      if (cos < -0.8 && o.path.turn !== -1 && v.turn !== -1) continue;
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
        if (v.cable) {
          this.board(v, 0);
          continue;
        }
        // nowhere hidden to put it last time: try again in a moment rather than every frame
        v.retry = (v.retry ?? 0) - dt;
        if (v.retry <= 0 && !this.place(v, player.x, player.z)) v.retry = 0.5;
        continue;
      }
      const d = Math.hypot(v.x - player.x, v.z - player.z);
      if (v.cable) {
        // (knocked off the line: back on it once you've left it behind)
        if (v.stranded && d > STRAND_GONE && !this.inSight(v, player)) {
          const i = v.round.findIndex((q) => q.e === v.path.e);
          this.board(v, Math.max(0, i));
        } else this.drive(v, dt, player);
        // (and the gripman rings the bell now and then, when there's anyone near to hear it)
        v.bell -= dt;
        if (v.bell <= 0) {
          v.bell = 7 + Math.random() * 8;
          if (d < 45 && !v.stranded) this.honks.push(v);
        }
        continue;
      }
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
      if (Math.abs(o.x - v.x) > 45 || Math.abs(o.z - v.z) > 45) continue;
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
      const light = this.signals.state(path.ni, path.e, path.end, this.clock);
      const stopIn = left - 0.5;
      if (light === 'red' || (light === 'amber' && stopIn > (v.speed * v.speed) / (2 * STOP_DECEL))) {
        red = true;
        want = Math.min(want, Math.sqrt(2 * STOP_DECEL * Math.max(0, stopIn - 0.5)));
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
      // (only inside an intersection, where cars can gridlock each other, or past a car left
      // stranded in the lane; and only where you can't see: in front of you, cars wait and honk)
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
        if (!v.next) {
          // (nowhere to go: a street with no way on. Start again somewhere else)
          this.place(v, player.x, player.z);
          return;
        }
        const t = turnPath(v.path, v.next);
        v.wait = 0;
        v.path = t;
        this.nodeList(t.ni).push(v);
      } else {
        this.leave(v);
        v.path = v.path.out;
        this.chooseNext(v);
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

