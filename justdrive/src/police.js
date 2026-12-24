// The police. Every cop car is driven by the same physics as yours (driving.js), steered by a
// simple chase brain: far off it routes along the streets toward you (roads.js), one
// intersection at a time, by the shortest way (one-way streets or not: they're the police); once it's close and can see you it goes straight for you, aiming a little ahead of
// where you're heading. A cop that gets wedged against something backs out and tries again.
// How many there are and how fast they drive goes up with your wanted level.

import * as THREE from 'three';
import { buildVehicle } from './vehicles.js';
import { Car } from './driving.js';
import { WATER_Y, heightAt } from './city.js';
import { addLamp } from './nightlights.js';
import { NODES, EDGES, KIND, at, nearestRoad, distances, leaving } from './roads.js';

const SPAWN_MIN = 60, SPAWN_MAX = 130; // new cops turn up this far from you...
const DESPAWN = 260; // ...and one left this far behind is sent round again
const RAM_RANGE = 45; // closer than this with you in sight, a cop drives straight at you
const WAYPOINT = 9; // close enough to an intersection to pick the next one
const STUCK_TIME = 1.1; // crawling this long with the pedal down means it's wedged...
const REVERSE_TIME = 1.0; // ...so it backs up for this long
const MAX_COPS = 7;
// Roadblocks: from ROADBLOCK_LEVEL stars, every so often three police cars park across the
// street a couple of blocks ahead of you, with one tight gap. Thread it, crash through, or
// find a way round (an alley). Getting past one scores a bonus.
const ROADBLOCK_LEVEL = 3;
const ROADBLOCK_EVERY = 18; // seconds between roadblocks...
const ROADBLOCK_LIFE = 45; // ...and how long one stays put

// cops on the road at each wanted level (1-5 stars), and how fast they drive against you
export const COPS_AT = [0, 2, 3, 4, 6, MAX_COPS];
const PACE_AT = [0, 0.86, 0.92, 0.97, 1.02, 1.07];

const lightRed = new THREE.MeshLambertMaterial({ color: 0xff2a2a, emissive: 0x550000 });
const lightBlue = new THREE.MeshLambertMaterial({ color: 0x2a6aff, emissive: 0x000055 });
const lightOff = new THREE.MeshLambertMaterial({ color: 0x333a44 });
addLamp(lightRed, 0x550000);
addLamp(lightBlue, 0x000055);
const FLASH_RED = new THREE.Color(0xff3030), FLASH_BLUE = new THREE.Color(0x3a7aff), DARK = new THREE.Color(0x000000);

// A police car: a white sedan with a black bonnet stripe, POLICE on the doors and a light bar
function buildCop() {
  const v = buildVehicle('sedan', 0xf4f4f0);
  const top = v.spec.H;
  const bar = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.35), lightOff);
  const red = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3), lightRed);
  const blue = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3), lightBlue);
  red.position.set(0.33, 0.12, 0);
  blue.position.set(-0.33, 0.12, 0);
  bar.add(base, red, blue);
  bar.position.set(0, top + 0.02, -0.2);
  v.group.add(bar);
  // a black band along each side
  const band = new THREE.Mesh(new THREE.BoxGeometry(v.spec.W + 0.12, 0.32, v.spec.L * 0.5), new THREE.MeshLambertMaterial({ color: 0x1d2230 }));
  band.position.set(0, 0.66, 0.1); // its top stays below the body's top
  v.group.add(band);
  // each cop gets its own light materials so they can flash out of step
  red.material = lightRed.clone();
  blue.material = lightBlue.clone();
  return { ...v, red, blue };
}

export class Police {
  constructor(scene, city) {
    this.scene = scene;
    this.city = city;
    this.cops = [];
    this.hits = []; // { cop, speed, x, z } bumps between you and a cop since the game last read them
    this.clock = 0;
    this.block = null; // the current roadblock: { cars, x, z, fx, fz, age, passed }
    this.blockWait = ROADBLOCK_EVERY;
    this.passed = []; // roadblocks got past since the game last read them
    this.blockCars = Array.from({ length: 3 }, () => {
      const model = buildCop();
      model.group.visible = false;
      scene.add(model.group);
      return { model, solid: { kind: 'cop', box: { x: 0, z: 0, hw: model.spec.W / 2, hl: model.spec.L / 2, rot: 0 } } };
    });
    for (let n = 0; n < MAX_COPS; n++) {
      const model = buildCop();
      const cop = { model, body: new Car(), active: false, wp: null, stuck: 0, reverse: 0, seen: false, phase: Math.random() };
      cop.body.isCop = true;
      model.group.visible = false;
      scene.add(model.group);
      this.cops.push(cop);
    }
  }

  reset() {
    for (const c of this.cops) {
      c.active = false;
      c.model.group.visible = false;
    }
    this.hits.length = 0;
    this.clearBlock();
    this.blockWait = ROADBLOCK_EVERY;
  }

  // ---------- roadblocks ----------
  clearBlock() {
    if (!this.block) return;
    for (const c of this.blockCars) {
      c.model.group.visible = false;
      const at = this.city.dynamic.indexOf(c.solid);
      if (at >= 0) this.city.dynamic.splice(at, 1);
    }
    this.block = null;
  }

  // Set one up across the street you're on, an intersection or two ahead (if you're on a street at all)
  placeBlock(player) {
    const p = player.pos, hx = Math.sin(player.facing), hz = Math.cos(player.facing);
    const n = nearestRoad(p.x, p.z, (e) => e.kind === KIND.street);
    if (!n || n.d > n.e.hw) return false; // not on a street
    // which way along it you're going, and on from its end the way that's most nearly straight on
    let e = n.e, s = n.s, dir = Math.sign(at(e, s).fx * hx + at(e, s).fz * hz) || 1;
    let ahead = dir > 0 ? e.len - s : s, spot = null;
    for (let hops = 0; hops < 3 && !spot; hops++) {
      const node = NODES[dir > 0 ? e.b : e.a];
      const inX = dir > 0 ? at(e, e.len).fx : -at(e, 0).fx, inZ = dir > 0 ? at(e, e.len).fz : -at(e, 0).fz;
      let best = null, bc = 0.5;
      for (const q of node.ends) {
        if (q.e === e || q.e.kind !== KIND.street) continue;
        const d = leaving(q.e, q.end), c = d.x * inX + d.z * inZ;
        if (c > bc) [best, bc] = [q, c];
      }
      if (!best) return false;
      e = best.e;
      dir = best.end === 0 ? 1 : -1;
      if (e.len > 30 && ahead + e.len / 2 >= 50) spot = e;
      else ahead += e.len;
    }
    if (!spot) return false;
    const mid = at(spot, spot.len / 2), fx = mid.fx * dir, fz = mid.fz * dir;
    const x = mid.x, z = mid.z, rx = -fz, rz = fx;
    this.block = { x, z, fx, fz, hw: spot.hw, age: 0, passed: false };
    // three cars across the road, angled a little, with one tight gap (about 2.2 m, a car's width
    // and a bit) to thread through, on a random side
    const side = Math.random() < 0.5 ? 1 : -1, w = spot.hw;
    const offs = [-0.86 * w, -0.18 * w, 0.86 * w].map((o) => o * side);
    this.blockCars.forEach((c, k) => {
      const off = offs[k], ang = k % 2 ? 0.35 : -0.35;
      const cx = x + rx * off, cz = z + rz * off;
      const yaw = Math.atan2(rx, rz) + ang;
      const g = c.model.group;
      // (on the ground, tipped to the hill along the way it's facing)
      const fx2 = Math.sin(yaw), fz2 = Math.cos(yaw);
      g.position.set(cx, heightAt(cx, cz), cz);
      g.rotation.set(-Math.atan2(heightAt(cx + fx2 * 2, cz + fz2 * 2) - heightAt(cx - fx2 * 2, cz - fz2 * 2), 4), yaw, 0, 'YXZ');
      g.visible = true;
      Object.assign(c.solid.box, { x: cx, z: cz, rot: yaw });
      this.city.dynamic.push(c.solid);
    });
    return true;
  }

  updateBlock(dt, level, player) {
    if (this.block) {
      const b = this.block, p = player.pos;
      b.age += dt;
      const ahead = (p.x - b.x) * b.fx + (p.z - b.z) * b.fz, side = Math.abs((p.x - b.x) * b.fz - (p.z - b.z) * b.fx);
      if (!b.passed && ahead > 4 && side < b.hw * 2) {
        b.passed = true;
        this.passed.push(b);
      }
      // flash the lights
      for (const c of this.blockCars) {
        const t = (this.clock * 3) % 1;
        c.model.red.material.emissive.copy(t < 0.5 ? FLASH_RED : DARK);
        c.model.blue.material.emissive.copy(t >= 0.5 ? FLASH_BLUE : DARK);
      }
      if (b.age > ROADBLOCK_LIFE || ahead > 80 || Math.hypot(p.x - b.x, p.z - b.z) > 260) this.clearBlock();
      return;
    }
    if (level < ROADBLOCK_LEVEL) return;
    this.blockWait -= dt;
    if (this.blockWait <= 0 && player.speed > 8) {
      this.blockWait = this.placeBlock(player) ? ROADBLOCK_EVERY : 1;
    }
  }

  get active() {
    return this.cops.filter((c) => c.active);
  }

  // Put a cop on a street out of your sight, between SPAWN_MIN and SPAWN_MAX away
  spawn(cop, player) {
    const P = player.pos;
    for (let tries = 0; tries < 40; tries++) {
      const e = STREETS[Math.floor(Math.random() * STREETS.length)];
      const s = Math.random() * e.len, q = at(e, s);
      const side = Math.random() < 0.5 ? -1 : 1, off = Math.min(e.hw - 2, 2);
      const x = q.x - q.fz * side * off, z = q.z + q.fx * side * off;
      const d = Math.hypot(x - P.x, z - P.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      if (tries < 30 && this.city.lineOfSight(x, z, P.x, P.z)) continue;
      if (this.city.insideBuilding(x, z, 2)) continue;
      if (this.cops.some((o) => o.active && Math.hypot(o.body.pos.x - x, o.body.pos.z - z) < 12)) continue;
      // facing along its street, whichever way's more toward you
      const toward = (P.x - x) * q.fx + (P.z - z) * q.fz > 0 ? 1 : -1;
      cop.body.reset(x, z, Math.atan2(q.fx * toward, q.fz * toward));
      cop.body.pos.y = this.city.groundAt(x, z);
      cop.active = true;
      cop.wp = null;
      cop.stuck = cop.reverse = 0;
      cop.model.group.visible = true;
      return true;
    }
    return false;
  }

  // everything's downtown
  where() {
    return { town: true };
  }

  nextWaypoint(cop, player) {
    return this.route(cop.body.pos, player);
  }

  // every node's distance by road to where the player is (worked out again when they've moved on)
  toPlayer(player) {
    const n = nearestRoad(player.pos.x, player.pos.z);
    if (!n) return null;
    const key = `${n.e.id},${Math.round(n.s / 10)}`;
    if (this.toKey === key) return this.toDist;
    const da = distances(n.e.a), db = distances(n.e.b), D = new Float64Array(NODES.length);
    for (let i = 0; i < D.length; i++) D[i] = Math.min(da[i] + n.s, db[i] + n.e.len - n.s);
    this.toKey = key;
    this.toDist = D;
    this.toEdge = n;
    return D;
  }

  // the next intersection on the way from p toward the player (null when on their street already)
  route(p, player) {
    const D = this.toPlayer(player), here = nearestRoad(p.x, p.z);
    if (!D || !here) return null;
    if (here.e === this.toEdge.e) return null;
    // at (or nearly at) an intersection: on down whichever street out of it leads there soonest
    for (const node of [NODES[here.e.a], NODES[here.e.b]]) {
      if (Math.hypot(node.x - p.x, node.z - p.z) > WAYPOINT + 2) continue;
      let best = null, bd = Infinity;
      for (const { e, end } of node.ends) {
        const other = end === 0 ? e.b : e.a;
        const d = e === this.toEdge.e ? (end === 0 ? this.toEdge.s : e.len - this.toEdge.s) : e.len + D[other];
        if (d < bd) [best, bd] = [{ e, other }, d];
      }
      if (!best) return null;
      if (best.e === this.toEdge.e) return null;
      const o = NODES[best.other];
      return { x: o.x, z: o.z };
    }
    // part way along a street: to whichever end is the shorter way round
    const e = here.e, viaA = here.s + D[e.a], viaB = e.len - here.s + D[e.b];
    const n = NODES[viaA <= viaB ? e.a : e.b];
    return { x: n.x, z: n.z };
  }

  // level: wanted stars (1-5); player: the player's Car; traffic: the Traffic
  update(dt, level, player, traffic, chasing) {
    this.clock += dt;
    const want = chasing ? COPS_AT[level] : 0;
    let n = 0;
    for (const cop of this.cops) {
      if (!cop.active) continue;
      n++;
      const d = Math.hypot(cop.body.pos.x - player.pos.x, cop.body.pos.z - player.pos.z);
      // too far behind, or one too many, or into the river after you: take it off the road (out of sight)
      const p = cop.body.pos;
      if (d > DESPAWN || (n > want && d > 60) || p.y < Math.min(WATER_Y + 3, -0.6)) {
        cop.active = false;
        cop.model.group.visible = false;
        n--;
      }
    }
    for (const cop of this.cops) {
      if (n >= want) break;
      if (!cop.active && this.spawn(cop, player)) n++;
    }

    for (const cop of this.cops) {
      if (!cop.active) continue;
      this.drive(cop, dt, level, player, traffic);
    }
    this.separate();
  }

  drive(cop, dt, level, player, traffic) {
    const b = cop.body, p = b.pos;
    const dx = player.pos.x - p.x, dz = player.pos.z - p.z, dist = Math.hypot(dx, dz);
    cop.seen = dist < 150 && this.city.lineOfSight(p.x, p.z + 0.01, player.pos.x, player.pos.z, player.pos.y) && !this.hidden(player, p);
    // where to go: straight at you when close and in sight, otherwise the next intersection
    let tx, tz;
    // (only on your own level: a cop in the street can't ram you on the highway over it)
    const sameLevel = Math.abs(player.pos.y - p.y) < 3;
    if (cop.seen && dist < RAM_RANGE && sameLevel) {
      const lead = Math.min(0.6, dist / 40);
      tx = player.pos.x + player.vel.x * lead;
      tz = player.pos.z + player.vel.z * lead;
      cop.wp = null;
    } else {
      // (off the grid the waypoint follows you, so it's picked afresh every step)
      if (!cop.wp || cop.wp.off || Math.hypot(cop.wp.x - p.x, cop.wp.z - p.z) < WAYPOINT) cop.wp = this.nextWaypoint(cop, player);
      tx = cop.wp ? cop.wp.x : player.pos.x;
      tz = cop.wp ? cop.wp.z : player.pos.z;
    }
    // coming up to an intersection where the route turns: slow down for the corner
    let slow = Infinity;
    if (cop.wp && !(cop.seen && dist < RAM_RANGE && sameLevel) && !cop.wp.off) {
      const after = this.route(cop.wp, player);
      const toWp = Math.hypot(cop.wp.x - p.x, cop.wp.z - p.z);
      if (after) {
        const a1 = Math.atan2(cop.wp.x - p.x, cop.wp.z - p.z), a2 = Math.atan2(after.x - cop.wp.x, after.z - cop.wp.z);
        const turn = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
        if (turn > 0.6 && toWp < 30) slow = 8 + toWp * 0.35;
      }
    }
    let diff = Math.atan2(tx - p.x, tz - p.z) - b.facing;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    let steer = THREE.MathUtils.clamp(-diff * 2.2, -1, 1);
    // ease off for a sharp turn, otherwise floor it
    let throttle = (Math.abs(diff) > 1.1 && b.speed > 11) || b.speed > slow ? -0.7 : 1;

    // right on a car that's barely moving: pull up and box it in rather than shove it down the street
    if (cop.seen && dist < 5.5 && player.speed < 5) throttle = b.speed > 1 ? -1 : 0;

    // wedged against something: back up, wheel the other way, then go again
    if (cop.reverse > 0) {
      cop.reverse -= dt;
      throttle = -1;
      steer = -steer;
    } else if (throttle > 0 && b.speed < 1.2 && dist > 6) {
      cop.stuck += dt;
      if (cop.stuck > STUCK_TIME) {
        cop.reverse = REVERSE_TIME;
        cop.stuck = 0;
      }
    } else cop.stuck = 0;

    b.topScale = PACE_AT[level] ?? 1;
    // physics in the same fixed steps as the player's car
    cop.acc = (cop.acc || 0) + dt;
    while (cop.acc >= 1 / 120) {
      b.step(1 / 120, { throttle, steer, brake: false }, this.city, traffic);
      cop.acc -= 1 / 120;
    }
    b.hits.length = 0;
    this.pose(cop, dt);
  }

  // cops don't drive through each other
  separate() {
    const list = this.active;
    for (let a = 0; a < list.length; a++) {
      for (let c = a + 1; c < list.length; c++) {
        const A = list[a].body.pos, B = list[c].body.pos;
        const dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz);
        if (d > 4 || d < 1e-3) continue;
        const push = (4 - d) / 2;
        A.x -= (dx / d) * push;
        A.z -= (dz / d) * push;
        B.x += (dx / d) * push;
        B.z += (dz / d) * push;
      }
    }
  }

  pose(cop, dt) {
    const b = cop.body, g = cop.model.group;
    g.position.copy(b.pos);
    const ahead = this.city.surfaceAt(b.pos.x + Math.sin(b.facing) * 2, b.pos.z + Math.cos(b.facing) * 2, b.pos.y);
    const behind = this.city.surfaceAt(b.pos.x - Math.sin(b.facing) * 2, b.pos.z - Math.cos(b.facing) * 2, b.pos.y);
    g.rotation.set(-Math.atan2(ahead - behind, 4), b.facing, 0, 'YXZ');
    // the light bar flashes red, blue, red, blue
    const t = (this.clock * 3 + cop.phase) % 1;
    cop.model.red.material.emissive.copy(t < 0.5 ? FLASH_RED : DARK);
    cop.model.blue.material.emissive.copy(t >= 0.5 ? FLASH_BLUE : DARK);
  }

  // Up on a garage's decks you're out of sight of any cop who isn't up there with you
  hidden(player, from) {
    const g = this.city.garageAt(player.pos.x, player.pos.z);
    if (!g || player.pos.y < g.levels[1] - 1.5) return false;
    return this.city.garageAt(from.x, from.z) !== g || Math.abs(from.y - player.pos.y) > 2.5;
  }

  // how far the nearest cop is from (x, z) (and, given y, counting the height between you: a cop
  // in the street isn't on you when you're three decks up)
  nearest(x, z, y = null) {
    let best = Infinity;
    for (const c of this.cops) {
      if (!c.active) continue;
      const p = c.body.pos;
      best = Math.min(best, Math.hypot(p.x - x, p.z - z, y === null ? 0 : (p.y - y) * 2));
    }
    return best;
  }

  anySeeing() {
    return this.cops.some((c) => c.active && c.seen);
  }
}

// the streets cops turn up on (not the alleys)
const STREETS = EDGES.filter((e) => e.kind === KIND.street && e.len > 20);
