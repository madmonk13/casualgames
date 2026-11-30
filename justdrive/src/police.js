// The police. Every cop car is driven by the same physics as yours (driving.js), steered by a
// simple chase brain: far off it routes along the street grid toward you, one intersection at
// a time; once it's close and can see you it goes straight for you, aiming a little ahead of
// where you're heading. A cop that gets wedged against something backs out and tries again.
// How many there are and how fast they drive goes up with your wanted level.

import * as THREE from 'three';
import { buildVehicle } from './vehicles.js';
import { Car } from './driving.js';
import { BLOCKS, BLOCK, HALF, ROAD_W, streetAt, nearestStreet, LANE_W, heightAt } from './city.js';
import { addLamp } from './nightlights.js';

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

  // Set one up across the street you're on, two blocks ahead (if you're on a street at all)
  placeBlock(player) {
    const p = player.pos, fx = Math.sin(player.facing), fz = Math.cos(player.facing);
    const alongX = Math.abs(fx) > Math.abs(fz);
    const across = alongX ? p.z : p.x, street = streetAt(nearestStreet(across));
    if (Math.abs(across - street) > ROAD_W / 2) return false; // not on a street
    const dir = Math.sign(alongX ? fx : fz) || 1;
    const along = alongX ? p.x : p.z;
    // the middle of the block of street two intersections on
    const n = Math.round((along + HALF) / BLOCK) + dir * 2;
    const mid = streetAt(Math.max(0, Math.min(BLOCKS, n))) - (dir * BLOCK) / 2;
    if (Math.abs(mid) > HALF || (mid - along) * dir < 50) return false;
    const x = alongX ? mid : street, z = alongX ? street : mid;
    this.block = { x, z, fx: alongX ? dir : 0, fz: alongX ? 0 : dir, age: 0, passed: false };
    // three cars across the road, angled a little, with one tight gap (about 2.2 m, a car's width
    // and a bit) to thread through, on a random side
    const side = Math.random() < 0.5 ? 1 : -1;
    const offs = [-5.8, -1.2, 5.8].map((o) => o * side);
    this.blockCars.forEach((c, k) => {
      const off = offs[k], ang = (k % 2 ? 0.35 : -0.35);
      const cx = alongX ? x : x + off, cz = alongX ? z + off : z;
      const yaw = (alongX ? 0 : Math.PI / 2) + ang;
      const g = c.model.group;
      g.position.set(cx, heightAt(cx, cz), cz);
      g.rotation.set(0, yaw, 0);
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
      if (!b.passed && ahead > 4 && side < ROAD_W) {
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
    for (let tries = 0; tries < 40; tries++) {
      const i = Math.floor(Math.random() * (BLOCKS + 1)), j = Math.floor(Math.random() * (BLOCKS + 1));
      const alongX = Math.random() < 0.5;
      const t = streetAt(Math.floor(Math.random() * BLOCKS)) + 15 + Math.random() * 34;
      const x = alongX ? t : streetAt(i) + (Math.random() < 0.5 ? -1 : 1) * LANE_W / 2;
      const z = alongX ? streetAt(j) + (Math.random() < 0.5 ? -1 : 1) * LANE_W / 2 : t;
      const d = Math.hypot(x - player.pos.x, z - player.pos.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      if (tries < 30 && this.city.lineOfSight(x, z, player.pos.x, player.pos.z)) continue;
      if (this.cops.some((o) => o.active && Math.hypot(o.body.pos.x - x, o.body.pos.z - z) < 12)) continue;
      // facing roughly toward you along its street
      const facing = alongX ? (player.pos.x > x ? Math.PI / 2 : -Math.PI / 2) : (player.pos.z > z ? 0 : Math.PI);
      cop.body.reset(x, z, facing);
      cop.body.pos.y = this.city.groundAt(x, z);
      cop.active = true;
      cop.wp = null;
      cop.stuck = cop.reverse = 0;
      cop.model.group.visible = true;
      return true;
    }
    return false;
  }

  // the next intersection on a grid route from the cop toward the player
  nextWaypoint(cop, player) {
    return this.route(cop.body.pos, player);
  }

  // the next intersection on a grid route from p toward the player (null when already there)
  route(p, player) {
    const ci = nearestStreet(p.x), cj = nearestStreet(p.z);
    const ti = nearestStreet(player.pos.x), tj = nearestStreet(player.pos.z);
    const onX = Math.abs(p.z - streetAt(cj)) < 8; // on an east-west street
    const onZ = Math.abs(p.x - streetAt(ci)) < 8; // on a north-south street
    const fi = (p.x + HALF) / BLOCK, fj = (p.z + HALF) / BLOCK; // grid position, in blocks
    const toward = (f, t) => (t > f ? Math.ceil(f) : t < f ? Math.floor(f) : Math.round(f));
    let ni = ci, nj = cj;
    if (onX && onZ) {
      // at an intersection: one step along whichever way still needs covering
      const di = ti - ci, dj = tj - cj;
      if (di === 0 && dj === 0) return null;
      if (Math.abs(di) >= Math.abs(dj)) ni += Math.sign(di);
      else nj += Math.sign(dj);
    } else if (onX) {
      // part way down an east-west street: on to the intersection at its end that's nearer the player
      ni = toward(fi, ti);
    } else if (onZ) {
      nj = toward(fj, tj);
    }
    // (off the road altogether: head back to the nearest intersection)
    ni = Math.max(0, Math.min(BLOCKS, ni));
    nj = Math.max(0, Math.min(BLOCKS, nj));
    return { x: streetAt(ni), z: streetAt(nj) };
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
      // too far behind, or one too many: take it off the road (out of sight)
      if (d > DESPAWN || (n > want && d > 60)) {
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
    cop.seen = dist < 150 && this.city.lineOfSight(p.x, p.z + 0.01, player.pos.x, player.pos.z);
    // where to go: straight at you when close and in sight, otherwise the next intersection
    let tx, tz;
    if (cop.seen && dist < RAM_RANGE) {
      const lead = Math.min(0.6, dist / 40);
      tx = player.pos.x + player.vel.x * lead;
      tz = player.pos.z + player.vel.z * lead;
      cop.wp = null;
    } else {
      if (!cop.wp || Math.hypot(cop.wp.x - p.x, cop.wp.z - p.z) < WAYPOINT) cop.wp = this.nextWaypoint(cop, player);
      tx = cop.wp ? cop.wp.x : player.pos.x;
      tz = cop.wp ? cop.wp.z : player.pos.z;
    }
    // coming up to an intersection where the route turns: slow down for the corner
    let slow = Infinity;
    if (cop.wp && !(cop.seen && dist < RAM_RANGE)) {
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
    const ahead = heightAt(b.pos.x + Math.sin(b.facing) * 2, b.pos.z + Math.cos(b.facing) * 2);
    const behind = heightAt(b.pos.x - Math.sin(b.facing) * 2, b.pos.z - Math.cos(b.facing) * 2);
    g.rotation.set(-Math.atan2(ahead - behind, 4), b.facing, 0, 'YXZ');
    // the light bar flashes red, blue, red, blue
    const t = (this.clock * 3 + cop.phase) % 1;
    cop.model.red.material.emissive.copy(t < 0.5 ? FLASH_RED : DARK);
    cop.model.blue.material.emissive.copy(t >= 0.5 ? FLASH_BLUE : DARK);
  }

  // is any cop within r of (x, z)?
  nearest(x, z) {
    let best = Infinity;
    for (const c of this.cops) if (c.active) best = Math.min(best, Math.hypot(c.body.pos.x - x, c.body.pos.z - z));
    return best;
  }

  anySeeing() {
    return this.cops.some((c) => c.active && c.seen);
  }
}
