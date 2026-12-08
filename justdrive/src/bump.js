// How a vehicle takes a knock (from the player, a cop, or another vehicle that was knocked into
// it), shared by the town's traffic, the loop roads' and the suburb's parked cars. The car sits on
// its lane at an offset (v.ox, v.oz) that a shove moves it along:
//  - the overlap is resolved at once, box and all, so the next physics step (several run per
//    frame) sees it already moved and doesn't push it out again;
//  - the hit is a trade of momentum: the speed it gives the car goes with the two masses (a car
//    sends a motorbike flying and barely moves a bus), and it slides off on that (v.kx, v.kz),
//    the tyres scrubbing it off at a steady rate, as sliding friction does; repeat touches in the
//    same contact top it up, never stack it;
//  - hit off its middle, it spins (v.kspin, v.kyaw), the more the further off and the lighter it is;
//  - sliding, it can hit the next vehicle along, and pass the hit on the same way (a pile-up);
//  - it's never shoved or slid into the town's solids (walls, lamp posts, trees): against one,
//    it stops, and whoever hit it takes the rest of the push;
//  - each hit dents it (v.dmg): hard enough, often enough, and it's wrecked (bonnet up, steaming);
//  - knocked hard enough to send it sliding a few metres (or wrecked), it's stranded: it stays
//    where it ends up, askew, rather than driving back into the traffic (the traffic clears it
//    away once you've left it behind);
//  - the offset only eases back to the lane once nothing has touched it for a little while, so it
//    doesn't creep back into you and get knocked out again, over and over; and then only as it
//    drives on, steering back in like a car changing lanes rather than sliding sideways.

import { boxOverlap, HIT_BOUNCE as BOUNCE, VEHICLE_MASS } from './driving.js';

const KNOCK_MAX = 22; // m/s, the most a hit sends a vehicle sliding
const SLIDE = 6.5; // m/s² the tyres scrub off a slide (sliding friction)
const SPIN_SLOW = 3; // rad/s² a spin dies down by
const SPIN_MAX = 5; // rad/s
const SPIN_SHARE = 0.6; // (of the spin a free body would take: tyres dragging sideways resist it)
const SETTLE = 1.2; // per second, back to the lane...
const MERGE = 0.3; // ...but only as it drives: at most this much sideways per metre along
const TURN = 4; // per second, how quickly it turns to the way it's steering
const STRAIGHTEN = 0.12; // per metre driven, how quickly a car knocked askew straightens up again
const HOLD = 0.6; // s after the last touch before it starts back
const TALL = 1.5; // (for solids that only stand at some heights)
const DENT_FREE = 2; // m/s of a hit that leaves no mark
export const WRECK = 16; // dents (m/s over DENT_FREE, added up) that wreck a vehicle
const STRAND = 6; // m/s: knocked faster than this (it'll slide a few metres), a car's left where it ends up
export const STRAND_GONE = 90; // m: a stranded car's cleared away once it's this far off and out of sight

let city = null;
// the town, for its solids
export function setBumpCity(c) {
  city = c;
}
// every vehicle that can be knocked into another (refilled each frame), and the list of ones
// that honk (or whose alarms go off)
let peers = [], honks = null;
export function setBumpPeers(list, honkList) {
  peers = list;
  honks = honkList;
}
// how a vehicle shows its dents, for vehicles whose owner doesn't draw its own (vehicles.js)
let scarLook = null;
export function setScarLook(fn) {
  scarLook = fn;
}

export const massOf = (v) => (v.train ? Infinity : VEHICLE_MASS[v.type] ?? 1);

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

// the point of v's footprint nearest (px, pz): where something there would touch it
const touchAt = { x: 0, z: 0 };
export function contactOn(box, px, pz, out = touchAt) {
  const sn = Math.sin(box.rot), c = Math.cos(box.rot), dx = px - box.x, dz = pz - box.z;
  const u = Math.max(-box.hl, Math.min(box.hl, dx * sn + dz * c)); // along it
  const w = Math.max(-box.hw, Math.min(box.hw, dx * c - dz * sn)); // across it
  out.x = box.x + sn * u + c * w;
  out.z = box.z + c * u - sn * w;
  return out;
}

// the yaw rate (rad/s, about +y) a box hw×hl picks up from a change of velocity (jx, jz) at
// (cx, cz): as a flat slab, about its middle
export function spinFor(box, cx, cz, jx, jz) {
  const rx = cx - box.x, rz = cz - box.z;
  return ((rz * jx - rx * jz) * 3) / (box.hw * box.hw + box.hl * box.hl);
}

function addSpin(v, w) {
  v.kspin = Math.max(-SPIN_MAX, Math.min(SPIN_MAX, (v.kspin ?? 0) + w * SPIN_SHARE));
}

// a hit that changed v's speed by dv (m/s): a dent, and past WRECK, wrecked
export function scar(v, dv) {
  if (v.train || dv <= DENT_FREE) return;
  v.dmg = (v.dmg ?? 0) + dv - DENT_FREE;
  if (v.dmg >= WRECK && !v.wrecked) {
    v.wrecked = true;
    v.stranded = true; // (a wreck goes nowhere)
  }
  (v.owner?.scar ? (x) => v.owner.scar(x) : scarLook)?.(v);
}

// knocked hard: left where it stops
function strand(v) {
  if (!v.train && Math.hypot(v.kx ?? 0, v.kz ?? 0) > STRAND) v.stranded = true;
}

// knocked by something of mass by (k: 0..1, how much it rattles it): it brakes, sits a moment, and honks
function jolt(v, k) {
  if (v.train) return;
  v.speed = (v.speed ?? 0) * (1 - 0.4 * k);
  v.stun = Math.max(v.stun ?? 0, 1.4 * k);
  if (honks && (v.honked ?? 0) <= 0 && k > 0.15) {
    honks.push(v);
    v.honked = 3;
  }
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
      v.kspin = (v.kspin ?? 0) * 0.5;
    }
  }
}

// v, sliding or spinning, into another vehicle: the two trade momentum by their masses (a train
// doesn't budge), and both dent
const peerHit = { nx: 0, nz: 0, depth: 0 }, cA = { x: 0, z: 0 }, cB = { x: 0, z: 0 };
function hitPeers(v) {
  const y = v.group.position.y;
  for (const o of peers) {
    if (o === v || !o.group?.visible || (!o.path && !o.parked)) continue;
    const reach = ((v.spec?.L ?? 5) + (o.spec?.L ?? 5)) / 2 + 0.5;
    if (Math.abs(o.x - v.x) > reach || Math.abs(o.z - v.z) > reach) continue;
    if (Math.abs(o.group.position.y - y) > 2.5) continue;
    if (!boxOverlap(v.box, o.box, peerHit)) continue;
    const mv = massOf(v), mo = massOf(o), fixed = mo === Infinity;
    const { nx, nz, depth } = peerHit;
    const share = fixed ? 1 : mo / (mv + mo);
    move(v, nx * depth * share, nz * depth * share);
    if (!fixed) move(o, -nx * depth * (1 - share), -nz * depth * (1 - share));
    const rel = ((v.vx ?? 0) + (v.kx ?? 0) - (o.vx ?? 0) - (o.kx ?? 0)) * nx + ((v.vz ?? 0) + (v.kz ?? 0) - (o.vz ?? 0) - (o.kz ?? 0)) * nz;
    if (rel >= 0) continue; // (already parting)
    const J = (-(1 + BOUNCE) * rel) / (1 / mv + (fixed ? 0 : 1 / mo)); // the impulse, along n
    const dvV = Math.min(KNOCK_MAX, J / mv), dvO = fixed ? 0 : Math.min(KNOCK_MAX, J / mo);
    contactOn(v.box, o.x, o.z, cA);
    contactOn(o.box, v.x, v.z, cB);
    v.kx = (v.kx ?? 0) + nx * dvV;
    v.kz = (v.kz ?? 0) + nz * dvV;
    addSpin(v, spinFor(v.box, cA.x, cA.z, nx * dvV, nz * dvV));
    scar(v, dvV);
    strand(v);
    v.touch = HOLD;
    if (!fixed) {
      o.kx = (o.kx ?? 0) - nx * dvO;
      o.kz = (o.kz ?? 0) - nz * dvO;
      addSpin(o, spinFor(o.box, cB.x, cB.z, -nx * dvO, -nz * dvO));
      scar(o, dvO);
      strand(o);
      o.touch = HOLD;
      jolt(o, Math.min(1, mv / mo));
      o.owner?.moved?.(o);
      unstick(o);
    }
  }
}

// v (of mass m) pushed by (dx, dz) by something of mass by moving at vel (and touching it at
// at, if given, for the spin). Returns how far it actually went along the push (less when it's
// up against a wall).
export function bump(v, dx, dz, vel, m, by = 1, at = null) {
  const x0 = v.x, z0 = v.z;
  move(v, dx, dz);
  const d = Math.hypot(dx, dz);
  if (d > 1e-6) {
    const nx = dx / d, nz = dz / d;
    const closing = (vel.x - (v.vx ?? 0)) * nx + (vel.z - (v.vz ?? 0)) * nz;
    const want = Math.min(KNOCK_MAX, hitSpeed(Math.max(0, closing), m, by));
    const now = (v.kx ?? 0) * nx + (v.kz ?? 0) * nz;
    if (want > now) {
      const add = want - now;
      v.kx = (v.kx ?? 0) + add * nx;
      v.kz = (v.kz ?? 0) + add * nz;
      strand(v);
      if (at) {
        contactOn(v.box, at.x, at.z, cA);
        addSpin(v, spinFor(v.box, cA.x, cA.z, add * nx, add * nz));
      }
      scar(v, add);
    }
  }
  v.touch = HOLD;
  unstick(v);
  return d > 1e-6 ? ((v.x - x0) * dx + (v.z - z0) * dz) / d : 0;
}

// slide on the knock, then drive back into the lane: it can only close on the lane as it drives
// along, at a gentle angle (turned to it), so a car that's stopped stays where it was knocked
export function settle(v, dt) {
  const kv = Math.hypot(v.kx ?? 0, v.kz ?? 0);
  if (kv > 0) {
    move(v, v.kx * dt, v.kz * dt);
    unstick(v);
    const f = Math.max(0, kv - SLIDE * dt) / kv;
    v.kx *= f;
    v.kz *= f;
    if (kv * f < 0.05) v.kx = v.kz = 0;
  }
  if (v.kspin) {
    v.kyaw = (v.kyaw ?? 0) + v.kspin * dt;
    v.kspin = Math.sign(v.kspin) * Math.max(0, Math.abs(v.kspin) - SPIN_SLOW * dt);
  }
  if (kv > 0.3 || Math.abs(v.kspin ?? 0) > 0.2) {
    hitPeers(v);
  }
  // knocked askew, it straightens up as it drives on
  if (v.kyaw && !v.kspin && v.touch <= 0 && !v.stranded) {
    v.kyaw *= Math.exp(-Math.abs(v.speed ?? 0) * STRAIGHTEN * dt);
    if (Math.abs(v.kyaw) < 0.002) v.kyaw = 0;
  }
  if (v.touch > 0) {
    v.touch -= dt;
    return;
  }
  if (v.stranded) return; // (it stays where it was knocked)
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
  const dented = v.dmg || v.wrecked;
  v.ox = v.oz = v.kx = v.kz = v.touch = v.oyaw = v.kspin = v.kyaw = v.dmg = 0;
  v.wrecked = v.stranded = false;
  if (dented) (v.owner?.scar ? (x) => v.owner.scar(x) : scarLook)?.(v);
}
