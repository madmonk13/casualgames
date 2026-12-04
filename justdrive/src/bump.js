// How a traffic car takes a knock from the player (or a cop), shared by the town's traffic and the
// loop roads'. The car sits on its lane at an offset (v.ox, v.oz) that a shove moves it along:
//  - the overlap is resolved at once, box and all, so the next physics step (several run per
//    frame) sees it already moved and doesn't push it out again;
//  - the hit's speed becomes a sliding knock (v.kx, v.kz) that friction takes off over a moment,
//    rather than a jump; repeat touches in the same contact top it up, never stack it. How hard
//    depends on the two masses: a car sends a motorbike skidding, and barely moves a bus;
//  - it's never shoved or slid into the town's solids (walls, lamp posts, trees): against one,
//    it stops, and whoever hit it takes the rest of the push;
//  - the offset only eases back to the lane once nothing has touched it for a little while, so it
//    doesn't creep back into you and get knocked out again, over and over; and then only as it
//    drives on, steering back in like a car changing lanes rather than sliding sideways.

import { boxOverlap, HIT_BOUNCE as BOUNCE } from './driving.js';

const KNOCK = 0.6; // of the speed the hit gives it, it slides off with this much (the rest is crumple)
const KNOCK_MAX = 14; // m/s
const FRICTION = 3.5; // per second, on the knock
const SETTLE = 1.2; // per second, back to the lane...
const MERGE = 0.3; // ...but only as it drives: at most this much sideways per metre along
const TURN = 4; // per second, how quickly it turns to the way it's steering
const HOLD = 0.6; // s after the last touch before it starts back
const TALL = 1.5; // (for solids that only stand at some heights)

let city = null;
// the town, for its solids
export function setBumpCity(c) {
  city = c;
}

// the speed a hit gives a vehicle of mass m from one of mass by closing at closing m/s
export function hitSpeed(closing, m, by) {
  return (1 + BOUNCE) * closing * (by / (m + by));
}

function move(v, dx, dz) {
  v.ox += dx;
  v.oz += dz;
  v.x += dx;
  v.z += dz;
  v.box.x = v.x;
  v.box.z = v.z;
}

const hit = { nx: 0, nz: 0, depth: 0 };
const near = [];
// back v out of any solid it's been pushed into, and take the knock into it off
function unstick(v) {
  if (!city) return;
  const y = v.group.position.y;
  for (const s of city.solidsNear(v.x, v.z, 4, near)) {
    if (s.down || s.kind === 'cone') continue;
    if (s.y1 !== undefined && (y >= s.y1 || y + TALL <= s.y0)) continue;
    if (!boxOverlap(v.box, s.box, hit)) continue;
    move(v, hit.nx * hit.depth, hit.nz * hit.depth);
    const into = (v.kx ?? 0) * hit.nx + (v.kz ?? 0) * hit.nz;
    if (into < 0) {
      v.kx -= into * hit.nx;
      v.kz -= into * hit.nz;
    }
  }
}

// v (of mass m) pushed by (dx, dz) by something of mass by moving at vel. Returns how far it
// actually went along the push (less when it's up against a wall).
export function bump(v, dx, dz, vel, m, by = 1) {
  const x0 = v.x, z0 = v.z;
  move(v, dx, dz);
  const d = Math.hypot(dx, dz);
  if (d > 1e-6) {
    const nx = dx / d, nz = dz / d;
    const closing = (vel.x - v.vx) * nx + (vel.z - v.vz) * nz;
    const want = Math.min(KNOCK_MAX, KNOCK * hitSpeed(Math.max(0, closing), m, by));
    const now = (v.kx ?? 0) * nx + (v.kz ?? 0) * nz;
    if (want > now) {
      v.kx = (v.kx ?? 0) + (want - now) * nx;
      v.kz = (v.kz ?? 0) + (want - now) * nz;
    }
  }
  v.touch = HOLD;
  unstick(v);
  return d > 1e-6 ? ((v.x - x0) * dx + (v.z - z0) * dz) / d : 0;
}

// slide on the knock, then drive back into the lane: it can only close on the lane as it drives
// along, at a gentle angle (turned to it), so a car that's stopped stays where it was knocked
export function settle(v, dt) {
  if (v.kx || v.kz) {
    move(v, v.kx * dt, v.kz * dt);
    unstick(v);
    const f = Math.exp(-dt * FRICTION);
    v.kx *= f;
    v.kz *= f;
    if (Math.abs(v.kx) + Math.abs(v.kz) < 0.02) v.kx = v.kz = 0;
  }
  if (v.touch > 0) {
    v.touch -= dt;
    return;
  }
  const fx = v.fx ?? 0, fz = v.fz ?? 1, sp = Math.abs(v.speed ?? 0);
  let turn = 0;
  if (v.ox || v.oz) {
    const along = v.ox * fx + v.oz * fz;
    const ax = v.ox - along * fx, az = v.oz - along * fz, across = Math.hypot(ax, az);
    // across: eased in as it nears the lane, never faster than the merge angle allows
    const side = Math.min(across * SETTLE, MERGE * sp) * dt;
    if (across > 1e-4) {
      v.ox -= (ax / across) * side;
      v.oz -= (az / across) * side;
      // which way it's steering: towards the lane, off its heading by the angle it's closing at
      const right = (-ax * fz + az * fx) / across; // +1: the lane's to its right
      turn = Math.atan2(right * side, sp * dt + 1e-6) * Math.sign(v.speed ?? 0);
    }
    // along: (it drops back or catches up into its place in the line, as it drives)
    const fwd = Math.sign(along) * Math.min(Math.abs(along) * SETTLE, MERGE * sp) * dt;
    v.ox -= fx * fwd;
    v.oz -= fz * fwd;
    if (Math.abs(v.ox) + Math.abs(v.oz) < 0.005) v.ox = v.oz = 0;
  }
  v.oyaw = (v.oyaw ?? 0) + (turn - (v.oyaw ?? 0)) * (1 - Math.exp(-dt * TURN));
}

// how much a shove from something of mass by rattles a vehicle of mass m (0..1): a bus hardly
// notices a motorbike
export function rattle(m, by) {
  return Math.min(1, by / m);
}

export function clearBump(v) {
  v.ox = v.oz = v.kx = v.kz = v.touch = v.oyaw = 0;
}
