// Arcade car physics on the flat city. The car has a throttle, real brakes and reverse:
// pull back while moving forward and it brakes, keep pulling once it's stopped and it backs up.
// Steering is a simple bicycle model (turn rate from speed and wheel angle), and the tyres pull
// the velocity round to where the car points; brake hard while turning and they let go, so the
// back steps out into a slide. Buildings, trees and lamps stop you dead (bouncing a little);
// traffic gets shoved. Every hit also costs the car health, as in No Brakes: more the faster
// you were closing on the thing and the harder it is. At zero the car is totaled: the engine
// dies and it rolls to a stop.
// The town is hilly: gravity pulls you along slopes, and over a crest at speed the ground
// drops away faster than you fall, so you fly. Hard landings rattle the food too. In a parking
// garage the ground is whichever deck or ramp you're on (city.surfaceAt), and its walls only
// stand at their own levels (a solid's y0..y1).

import * as THREE from 'three';
import { LIMIT } from './city.js';
import { contactOn, spinFor } from './bump.js';

const ACCEL = 9; // m/s² of pull from a standstill...
const TOP = 40.3; // ...fading to nothing at this speed (with the drag, the coupe tops out at 79 mph)
const BRAKE = 22; // m/s² with the brake pedal down
const REVERSE = 6; // m/s² backing up...
const REV_TOP = 9; // ...up to this speed
const ROLL = 1.6; // coasting slows you this much (m/s²)
const DRAG = 0.0009; // and air drag on top of that
const WHEELBASE = 2.6;
const STEER_MAX = 0.62; // radians of wheel at full lock, at walking pace...
const STEER_FALLOFF = 18; // ...halving by this speed (m/s), so it's stable flat out
const GRIP = 11; // how fast the tyres kill sideways slip
const SLIDE_GRIP = 2.2; // braking hard into a turn: the back lets go
const BUMP = 0.25; // bounce off walls
const AXES = ['x', 'z'], NO_AXES = []; // (for collide(), every frame)
export const GRAVITY = 14;
const AIR_STEER = 0; // steering in the air: this share of what it is on the ground (off for now, to try it: was 0.25)
const LAND_FREE = 4; // landing harder than this (m/s into the ground) rattles the food
export const CAR_HW = 0.92; // half width and half length of the car's footprint
export const CAR_HL = 2.15;
// How a car handles, and the motorcycle: half its width, a shorter wheelbase, so it turns tighter
// and slips through gaps; quicker off the line, a little less grip
// (rear, track, tyre: where the rear wheels are, behind the middle and either side of it, and how
// wide they are, for the skid marks and tyre smoke: a bike has one, down the middle)
// (slideFrom: how fast you must be going for a hard brake into a turn to break the back loose;
// fragile: how much a hit hurts it, against the coupe's 1)
const CAR = { hw: CAR_HW, hl: CAR_HL, accel: ACCEL, top: TOP, wheelbase: WHEELBASE, steer: STEER_MAX, grip: GRIP, slideGrip: SLIDE_GRIP, slideFrom: 9, rear: 1.35, track: 0.82, tyre: 0.24, mass: 1, fragile: 1 };
// Each body style drives its own way, round the coupe's all-rounder. (top: where the engine stops
// pulling; air drag holds each a little under it. Flat out on the level: supercar 88 mph, muscle
// 85, coupe 79, bike 78, roadster 77, hatch and pickup 74)
const STYLE_HANDLING = {
  coupe: {},
  // nimble and grippy: turns in tight, light, but not much at the top end
  hatch: { accel: 9.5, top: 36.9, wheelbase: 2.45, steer: 0.68, grip: 12.5, slideGrip: 2.6, mass: 0.85, fragile: 1.05 },
  // big launch and top speed, heavy, and a loose back end that steps out at the slightest excuse
  muscle: { accel: 10.8, top: 43.2, wheelbase: 2.75, steer: 0.58, grip: 9.5, slideGrip: 1.5, slideFrom: 6, mass: 1.25 },
  // heavy and slow to turn, but it shrugs off knocks and shoves traffic aside
  pickup: { accel: 8, top: 37.7, wheelbase: 2.95, steer: 0.56, grip: 10, slideGrip: 2.4, mass: 1.6, fragile: 0.65 },
  // the fastest and grippiest, and the most fragile
  supercar: { accel: 11.5, top: 44.8, wheelbase: 2.55, steer: 0.62, grip: 13.5, slideGrip: 2.8, slideFrom: 11, mass: 0.95, fragile: 1.4 },
  // light and eager to turn, a touch less top speed
  roadster: { accel: 9.8, top: 38.6, wheelbase: 2.4, steer: 0.68, grip: 11.8, slideGrip: 2.3, mass: 0.8, fragile: 1.1 },
};
export const BIKE_HANDLING = { hw: 0.42, hl: 1.08, accel: 10.5, top: 38.9, wheelbase: 1.45, steer: 0.5, grip: 9, slideGrip: 2.6, slideFrom: 9, fragile: 1, rear: 0.7, track: 0, tyre: 0.14, mass: 0.35 };
const HIT_FREE = 2.5; // closing slower than this is a nudge, not a hit
const ON_RAMP = 0.35; // this close under a ramp's deck with your middle over it, you're on it (see collide)
const CAR_TALL = 1.5; // for walls that only stand at some heights (a garage's)
const KNOCK_SPEED = 7; // hit a lamp post or traffic light faster than this (m/s) and it goes over...
const KNOCK_KEEP = 0.8; // ...and you keep this much of your speed
const KNOCK_HURT = 0.35; // and take this share of the damage hitting it solid would do
// Damage: health starts at MAX_HEALTH and each hit takes HIT_DAMAGE × hardness × (impact − HIT_FREE),
// where the impact is how fast you were closing on it (m/s) along the direction you hit it
export const MAX_HEALTH = 100;
const HIT_DAMAGE = 1.6;
const HARDNESS = { building: 1.3, wall: 1.3, lamp: 0.9, tree: 0.7, cop: 1.1, barrier: 1.2, cone: 0.25 };
const LAND_HURT = 10; // landing harder than this (m/s into the ground) dents the suspension...
const LAND_DAMAGE = 2.5; // ...this much per m/s over
const CONK_DECEL = 7; // engine dead, rolling to a stop
// how heavy traffic is to shove, by type (and you: handling.mass). In a hit the lighter one gives
// more: shoved further and its speed changed more, and the damage goes with how much yours changed
export const VEHICLE_MASS = { motorbike: 0.25, sedan: 1, hatch: 0.9, suv: 1.15, pickup: 1.2, van: 1.3, boxtruck: 2.2, bus: 3, semi: 4, cablecar: 3.5, streetcar: 4.5, train: 40 };
const SLEW_SHARE = 0.35, SLEW_MAX = 3, SLEW_GRIP = 3.5; // a hit off-centre turns you: this much of a free body's spin, at most this fast (rad/s), stopped this quickly by the tyres
const VEHICLE_HURT = 1.15; // (per m/s your speed changes in a hit with a vehicle)
const TRAIN_HARD = 8; // (and a train hits that much harder: a moving one totals you)
export const HIT_BOUNCE = 0.3; // how springy a hit between two vehicles is (0: they stay together)
const PEER = (1 + HIT_BOUNCE) / 2; // the share of the closing speed you lose hitting your own weight

const mtv = { nx: 0, nz: 0, depth: 0 };
const DEAD = { throttle: 0, steer: 0, brake: false, dead: true };
const near = [];

// Separating-axis test between two rotated rectangles on the ground. Each is { x, z, hw, hl, rot }:
// half width across, half length along, rot the yaw (forward axis (sin rot, cos rot)). On overlap
// fills out with the unit normal to push box a out along (away from b) and how far.
export function boxOverlap(a, b, out) {
  if (b.poly) return polyOverlap(a, b, out);
  const dx = b.x - a.x, dz = b.z - a.z;
  let best = Infinity;
  for (const box of [a, b]) {
    const s = Math.sin(box.rot), c = Math.cos(box.rot);
    for (const [lx, lz] of [[c, -s], [s, c]]) {
      const ra = a.hw * Math.abs(Math.cos(a.rot) * lx - Math.sin(a.rot) * lz) + a.hl * Math.abs(Math.sin(a.rot) * lx + Math.cos(a.rot) * lz);
      const rb = b.hw * Math.abs(Math.cos(b.rot) * lx - Math.sin(b.rot) * lz) + b.hl * Math.abs(Math.sin(b.rot) * lx + Math.cos(b.rot) * lz);
      const d = dx * lx + dz * lz;
      const overlap = ra + rb - Math.abs(d);
      if (overlap <= 0) return false;
      if (overlap < best) {
        best = overlap;
        const sg = d > 0 ? -1 : 1;
        out.nx = lx * sg;
        out.nz = lz * sg;
      }
    }
  }
  out.depth = best;
  return true;
}

// A box against a convex polygon (b.poly: [x, z, ...] counter-clockwise, b.axes its edges'
// outward normals): separating axes are the box's two and the polygon's edges'
function polyOverlap(a, b, out) {
  const P = b.poly, A = b.axes;
  const sa = Math.sin(a.rot), ca = Math.cos(a.rot);
  let best = Infinity;
  const test = (lx, lz) => {
    const ra = a.hw * Math.abs(ca * lx - sa * lz) + a.hl * Math.abs(sa * lx + ca * lz);
    const ca0 = a.x * lx + a.z * lz;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i += 2) {
      const d = P[i] * lx + P[i + 1] * lz;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    // push a along +l (out past hi) or -l (out past lo), whichever is shorter
    const up = hi - (ca0 - ra), down = ca0 + ra - lo;
    if (up <= 0 || down <= 0) return false;
    if (up < best) {
      best = up;
      out.nx = lx;
      out.nz = lz;
    }
    if (down < best) {
      best = down;
      out.nx = -lx;
      out.nz = -lz;
    }
    return true;
  };
  if (!test(ca, -sa) || !test(sa, ca)) return false;
  for (let i = 0; i < A.length; i += 2) if (!test(A[i], A[i + 1])) return false;
  out.depth = best;
  return true;
}

export class Car {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.handling = CAR;
    this.reset(0, 0, 0);
  }

  reset(x, z, facing) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.facing = facing; // yaw; forward = (sin, 0, cos)
    this.wheel = 0; // front wheel angle, for the model
    this.slip = 0; // sideways speed, for tyre smoke and squeal
    this.braking = false;
    this.reversing = false;
    this.vy = 0; // vertical speed
    this.yawV = 0; // yaw rate from a hit (rad/s)
    this.topScale = this.topScale ?? 1; // top speed multiplier (the police drive faster as the heat goes up)
    this.airTime = 0;
    this.landing = 0; // how hard the last landing was, until the game reads it
    this.normal = new THREE.Vector3(0, 1, 0); // the ground's up vector under the car
    this.contact = true; // the smoke and sound code expect these
    this.crashed = null;
    this.onOil = false;
    this.lastIn = { x: 0, z: 0, ok: false }; // the last place it was on ground outside town (an area), for collide()
    this.hits = []; // { kind, speed, x, z, vehicle? } since the game last read them
    this.smashed = []; // chimneys (their solids) knocked off since the game last read them
    this.health = MAX_HEALTH;
    this.damageHits = []; // { amount, kind } since the game last read them
  }

  // Damage for closing on something at impact m/s
  static hitDamage(impact, hardness = 1) {
    return HIT_DAMAGE * hardness * Math.max(0, impact - HIT_FREE);
  }

  // Take damage from a hit; at zero health the car is totaled. (The police don't take damage.)
  damage(amount, kind) {
    if (this.crashed || this.isCop || amount <= 0) return;
    amount = Math.min(amount * (this.handling.fragile ?? 1), this.health);
    this.health -= amount;
    this.damageHits.push({ amount, kind });
    if (this.health <= 0.01) {
      this.health = 0;
      this.crashed = { kind, conked: true };
    }
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  // speed along the way the car points (negative backing up)
  get forwardSpeed() {
    return this.vel.x * Math.sin(this.facing) + this.vel.z * Math.cos(this.facing);
  }

  get airborne() {
    return this.airTime > 0.12;
  }

  // how the body style drives: the motorcycle ('bike') or one of the cars (anything else drives as the coupe)
  setStyle(style) {
    this.handling = style === 'bike' ? BIKE_HANDLING : { ...CAR, ...STYLE_HANDLING[style] };
    if (this._box) {
      this._box.hw = this.handling.hw;
      this._box.hl = this.handling.hl;
    }
  }

  get box() {
    const b = this._box || (this._box = { x: 0, z: 0, hw: this.handling.hw, hl: this.handling.hl, rot: 0 });
    b.x = this.pos.x;
    b.z = this.pos.z;
    b.rot = this.facing;
    return b;
  }

  // ctl: { throttle: -1..1 (back = brake, then reverse), steer: -1..1 (positive = right), brake: bool }
  step(dt, ctl, city, traffic) {
    if (this.crashed) ctl = DEAD;
    const v = this.vel;
    let fx = Math.sin(this.facing), fz = Math.cos(this.facing);
    let rx = -fz, rz = fx; // the car's right-hand side
    let vf = v.x * fx + v.z * fz;
    let vl = v.x * rx + v.z * rz;

    // pedals (only while the wheels are on the ground)
    const thr = this.contact ? ctl.throttle : 0;
    this.braking = false;
    if (!this.contact) {
      // flying: just air drag
    } else if (ctl.brake || (thr < -0.05 && vf > 0.6) || (thr > 0.05 && vf < -0.6)) {
      // pressing against the way you're moving is the brake
      const amount = ctl.brake ? 1 : Math.abs(thr);
      const d = BRAKE * amount * dt;
      vf = Math.abs(vf) <= d ? 0 : vf - Math.sign(vf) * d;
      this.braking = true;
    } else if (thr > 0.05) {
      vf += this.handling.accel * thr * Math.max(0, 1 - vf / (this.handling.top * this.topScale)) * dt;
    } else if (thr < -0.05) {
      vf = Math.max(-REV_TOP, vf - REVERSE * -thr * dt);
    } else {
      const d = (ctl.dead ? CONK_DECEL : ROLL) * dt;
      vf = Math.abs(vf) <= d ? 0 : vf - Math.sign(vf) * d;
    }
    vf -= DRAG * vf * Math.abs(vf) * dt;
    this.reversing = vf < -0.3;

    // steering: the wheel angle shrinks with speed, the turn rate grows with it (bicycle model)
    const angle = ctl.steer * this.handling.steer / (1 + Math.abs(vf) / STEER_FALLOFF);
    this.wheel += (angle - this.wheel) * Math.min(1, dt * 12);
    this.facing -= (vf / this.handling.wheelbase) * Math.tan(this.wheel) * dt * (this.contact ? 1 : AIR_STEER);
    // slewed round by a hit off-centre: the tyres soon stop it
    if (this.yawV) {
      this.facing += this.yawV * dt;
      this.yawV *= Math.exp(-dt * (this.contact ? SLEW_GRIP : 0.5));
      if (Math.abs(this.yawV) < 0.01) this.yawV = 0;
    }
    fx = Math.sin(this.facing);
    fz = Math.cos(this.facing);
    rx = -fz;
    rz = fx;

    // grip: a hard brake into a turn at speed breaks the back loose
    const sliding = this.braking && Math.abs(ctl.steer) > 0.4 && Math.abs(vf) > this.handling.slideFrom;
    this.sliding = sliding; // (the game scores these as drifts)
    if (this.contact) vl *= Math.exp(-(sliding ? this.handling.slideGrip : this.handling.grip) * dt);
    // gravity along the slope: downhill speeds you up, uphill slows you down
    if (this.contact) {
      const n = this.normal;
      vf += GRAVITY * (n.x * fx + n.z * fz) * dt;
      vl += GRAVITY * (n.x * rx + n.z * rz) * dt * 0.3;
    }
    this.slip = Math.abs(vl) + (this.braking && Math.abs(vf) > 6 ? 2.6 : 0);
    v.x = fx * vf + rx * vl;
    v.z = fz * vf + rz * vl;

    const p = this.pos;
    p.x += v.x * dt;
    p.z += v.z * dt;
    this.collide(city, traffic);

    // up and down: ballistic, then back on the ground if that's where we'd be (the ground being
    // whatever's under where the car was this step, so you can drive under a deck and onto one)
    const was = p.y;
    this.vy -= GRAVITY * dt;
    p.y += this.vy * dt;
    const ground = city.surfaceAt(p.x, p.z, was, this.normal);
    // the vertical speed you'd have just following the ground
    const follow = -(this.normal.x * v.x + this.normal.z * v.z) / this.normal.y;
    if (p.y <= ground) {
      const into = follow - this.vy; // how hard we hit the ground
      if (this.airTime > 0.3 && into > LAND_FREE) this.landing = Math.max(this.landing, into);
      if (this.airTime > 0.3 && into > LAND_HURT) this.damage((into - LAND_HURT) * LAND_DAMAGE, 'landing');
      p.y = ground; // kerbs are only a step: hop up them
      this.vy = follow;
      this.contact = true;
      this.airTime = 0;
    } else {
      // just off the ground (a gentle crest, a step down off the kerb) still counts as driving;
      // over a sharp crest at speed the ground falls away faster than you do, and you fly
      this.contact = p.y - ground < 0.08;
      this.airTime = this.contact ? 0 : this.airTime + dt;
    }
  }

  // Push the car out of whatever it overlaps (mtv from boxOverlap) and bounce it off; (ovx, ovz)
  // is the other thing's velocity. Returns how fast you were closing on it.
  pushOut(m, ovx = 0, ovz = 0, bounce = BUMP) {
    const p = this.pos, v = this.vel;
    p.x += m.nx * m.depth;
    p.z += m.nz * m.depth;
    const rvx = v.x - ovx, rvz = v.z - ovz;
    const vn = rvx * m.nx + rvz * m.nz;
    if (vn >= 0) return 0;
    // keep most of the slide along the wall, lose the speed into it
    const tx = (rvx - vn * m.nx) * 0.85, tz = (rvz - vn * m.nz) * 0.85;
    v.x = ovx + tx - bounce * vn * m.nx;
    v.z = ovz + tz - bounce * vn * m.nz;
    return -vn;
  }

  // pushed out of a vehicle moving at (ovx, ovz), along m.nx/nz by m.depth; k (0..1): how much
  // of the hit you take (mass / (mass + yours)). Your speed into it changes by (1 + bounce)·k of
  // it, as in a hit between two masses. Returns the impact as the closing speed that'd change your
  // speed as much in a hit with a car your own weight (so the damage is in the same terms).
  // A hit off your middle (other: the other's footprint, for where you touched) slews you round too.
  hitVehicle(m, ovx, ovz, k, other = null) {
    const p = this.pos, v = this.vel;
    p.x += m.nx * m.depth;
    p.z += m.nz * m.depth;
    const rvx = v.x - ovx, rvz = v.z - ovz;
    const vn = rvx * m.nx + rvz * m.nz;
    if (vn >= 0) return 0;
    const keep = 1 - 0.15 * k, after = 1 - (1 + HIT_BOUNCE) * k;
    const x0 = v.x, z0 = v.z;
    v.x = ovx + (rvx - vn * m.nx) * keep + vn * after * m.nx;
    v.z = ovz + (rvz - vn * m.nz) * keep + vn * after * m.nz;
    if (other) {
      const c = contactOn(this.box, other.x, other.z);
      this.yawV = Math.max(-SLEW_MAX, Math.min(SLEW_MAX, this.yawV + spinFor(this.box, c.x, c.z, v.x - x0, v.z - z0) * SLEW_SHARE));
    }
    return (-vn * (1 + HIT_BOUNCE) * k) / PEER;
  }

  collide(city, traffic) {
    const p = this.pos, v = this.vel;
    // off the edge of an area, out beyond town (over a fence, off a jump): it stops there, at the
    // edge, as at a wall, rather than being pushed back onto the edge of town from wherever it is
    const inArea = city.areaAt(p.x, p.z);
    let held = false;
    const lim0 = LIMIT - this.handling.hw;
    const last = this.lastIn; // (one object, reused: this runs every frame)
    if (inArea) {
      last.x = p.x;
      last.z = p.z;
      last.ok = true;
    } else if (Math.abs(p.x) <= lim0 && Math.abs(p.z) <= lim0) last.ok = false; // (in town)
    else if (last.ok && (Math.abs(p.x) > lim0 || Math.abs(p.z) > lim0) && Math.hypot(p.x - this.lastIn.x, p.z - this.lastIn.z) < 20) {
      const nx = p.x - this.lastIn.x, nz = p.z - this.lastIn.z, l = Math.hypot(nx, nz) || 1;
      p.x = this.lastIn.x;
      p.z = this.lastIn.z;
      const into = (v.x * nx + v.z * nz) / l;
      if (into > 0) {
        v.x -= (nx / l) * into * (1 + BUMP);
        v.z -= (nz / l) * into * (1 + BUMP);
      }
      held = true;
    }
    // the edge of town (except where the road carries on out of it: the tunnel, the harbor)
    for (const axis of inArea || held ? NO_AXES : AXES) {
      const lim = LIMIT - this.handling.hw;
      if (Math.abs(p[axis]) > lim) {
        const into = v[axis] * Math.sign(p[axis]);
        p[axis] = Math.sign(p[axis]) * lim;
        if (into > 0) {
          v[axis] *= -BUMP;
          if (into > HIT_FREE) {
            this.hits.push({ kind: 'wall', speed: into, x: p.x, z: p.z });
            this.damage(Car.hitDamage(into, HARDNESS.wall), 'wall');
          }
        }
      }
    }
    const car = this.box;
    for (const s of city.solidsNear(p.x, p.z, 4, near)) {
      if (s.down) continue; // knocked over already
      if (s.y1 !== undefined && (p.y >= s.y1 || p.y + CAR_TALL <= s.y0)) continue; // above it or under it
      if (s.over) {
        // part of a ramp: on it (or just over it), you're driving it, not hitting it
        const top = s.over(p.x, p.z);
        if (top !== null && p.y >= top - ON_RAMP) continue;
      }
      if (!boxOverlap(car, s.box, mtv)) continue;
      if (s.smash) {
        // a chimney, across a roof: bricks everywhere, and you drive on through it unhurt
        s.smash.hit();
        if (!this.isCop) this.smashed.push(s);
        continue;
      }
      if (s.knock) {
        // a lamp post or traffic light, hit hard: it goes over and you carry on, a bit slower
        const into = -(v.x * mtv.nx + v.z * mtv.nz);
        if (into > KNOCK_SPEED) {
          city.knockDown(s, -mtv.nx, -mtv.nz);
          v.x *= KNOCK_KEEP;
          v.z *= KNOCK_KEEP;
          this.hits.push({ kind: 'lamp', speed: Math.min(6, into * 0.4), x: s.box.x, z: s.box.z });
          this.damage(Car.hitDamage(into, HARDNESS.lamp) * KNOCK_HURT, 'lamp');
          continue;
        }
      }
      const impact = this.pushOut(mtv);
      car.x = p.x;
      car.z = p.z;
      if (impact > HIT_FREE) {
        this.hits.push({ kind: s.kind, speed: impact, x: p.x - mtv.nx * this.handling.hw, z: p.z - mtv.nz * this.handling.hw });
        this.damage(Car.hitDamage(impact, HARDNESS[s.kind] ?? 1), s.kind);
      }
    }
    if (!traffic) return;
    for (const veh of traffic.vehicles) {
      if (Math.abs(veh.x - p.x) > 14 || Math.abs(veh.z - p.z) > 14) continue;
      // (not one parked out of sight, nor one on the street under the highway's deck, or over you)
      if (!veh.group.visible || Math.abs(veh.group.position.y - p.y) > 2.5) continue;
      const vb = veh.box;
      if (!boxOverlap(car, vb, mtv)) continue;
      const mass = VEHICLE_MASS[veh.type] ?? 1, me = this.handling.mass;
      const before = v.clone();
      const ovx = (veh.vx ?? 0) + (veh.kx ?? 0), ovz = (veh.vz ?? 0) + (veh.kz ?? 0); // (how it was moving, knocks and all)
      // split the push between you by mass (the lighter one moves more); if it's up against
      // something it can't go, you take the rest, and the hit's as if it were immovable
      const depth = mtv.depth, theirs = depth * (me / (mass + me));
      const moved = traffic.shove(veh, -mtv.nx * theirs, -mtv.nz * theirs, before, mass, me, p) ?? theirs;
      const pinned = veh.train || moved < theirs * 0.5;
      mtv.depth = depth - moved;
      const impact = this.hitVehicle(mtv, ovx, ovz, pinned ? 1 : mass / (mass + me), veh.box);
      car.x = p.x;
      car.z = p.z;
      if (impact > HIT_FREE) {
        this.hits.push({ kind: 'traffic', speed: impact, x: (p.x + veh.x) / 2, z: (p.z + veh.z) / 2, vehicle: veh });
        // (a train's as hard as ever: by the speed you hit it at)
        if (veh.train) this.damage(Car.hitDamage((impact * PEER) / (1 + HIT_BOUNCE), TRAIN_HARD), 'traffic');
        // (the damage goes with how much your own speed changed: a motorbike barely, a car of your
        // weight about as much as a tree, a bus like a wall)
        else this.damage(Car.hitDamage(impact * PEER * VEHICLE_HURT), 'traffic');
      }
    }
  }
}
