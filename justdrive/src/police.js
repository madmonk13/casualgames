// The police. Every cop car is driven by the same physics as yours (driving.js), steered by a
// simple chase brain: far off it routes along the street grid toward you, one intersection at
// a time; once it's close and can see you it goes straight for you, aiming a little ahead of
// where you're heading. A cop that gets wedged against something backs out and tries again.
// How many there are and how fast they drive goes up with your wanted level.

import * as THREE from 'three';
import { buildVehicle } from './vehicles.js';
import { Car } from './driving.js';
import { BLOCKS, BLOCK, HALF, LIMIT, ROAD_W, streetAt, nearestStreet, LANE_W, heightAt } from './city.js';
import { addLamp } from './nightlights.js';
import { streetClosed } from './traffic.js';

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
      this.blockWait = this.where(player.pos).town && this.placeBlock(player) ? ROADBLOCK_EVERY : 1;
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

  // ---------- beyond the street grid ----------
  // routes: the ways out of town (the tunnel, the highway, the suburb's two streets), each
  // { entry: { i, j } (the intersection it starts from), pts: [{ x, z, y, fx, fz }] (out from town),
  // zone: the place it ends up ('harbor' or 'suburb') }. One can also have:
  // serves(p): it's only the way to take for someone at p where this says so (the north link, to the spur)
  // stub: it only leads onto another route's side (the east link), so it's no way to its zone
  // branches: ways off its side, { x, z, zone or route (what it leads to), near(p): is p down it? }
  // Each zone has nav points to find a way
  // round it by (see addZone).
  setRoutes(routes, harbor) {
    this.routes = routes;
    this.harbor = harbor;
    for (const R of routes) {
      for (const b of R.branches || []) b.i = R.pts.reduce((bi, q, k) => (dist2p(q, b) < dist2p(R.pts[bi], b) ? k : bi), 0);
    }
    this.zones = [];
    // a grid of points over the quay, clear of buildings and containers, joined to their
    // neighbours wherever there's a clear line between, for finding a way round things there
    const b = harbor.bounds, G = 16, nodes = [];
    for (let x = b.x0 + 8; x < b.x1 - 6; x += G) {
      for (let z = b.z0 + 6; z < b.z1 - 6; z += G) if (!this.city.insideBuilding(x, z, 3)) nodes.push({ x, z, nb: [] });
    }
    for (const a of nodes) {
      for (const c of nodes) {
        if (c !== a && Math.abs(c.x - a.x) <= G + 1 && Math.abs(c.z - a.z) <= G + 1 && this.city.lineOfSight(a.x, a.z, c.x, c.z)) a.nb.push(c);
      }
    }
    this.addZone('harbor', nodes, () => true); // (anywhere out of town not otherwise claimed)
  }

  // a place out of town with nav points ({ x, z, nb: [linked points] }); contains(p): is p in it?
  // (zones added later are checked first)
  // byRoad: its nav points are along its roads, and the way's by them until close, even with a clear view
  // (there are fences and barriers, along the roads and the railway, that don't block the view)
  addZone(name, nodes, contains, byRoad = false) {
    this.zones.unshift({ name, nodes, contains, byRoad });
  }

  // a way straight from one zone to another (Harbor Road, from the quay to the suburb): pa, a
  // point in zone a just short of where they meet, pb its counterpart in zone b
  addLink(a, pa, b, pb) {
    (this.links || (this.links = [])).push({ a, pa, b, pb });
  }

  zone(name) {
    return this.zones.find((z) => z.name === name);
  }

  // the nearest nav point in zone that (x, z) can see
  navNear(zone, x, z) {
    const list = this.zone(zone).nodes.map((n) => [(n.x - x) ** 2 + (n.z - z) ** 2, n]).sort((a, b) => a[0] - b[0]);
    for (const [, n] of list) if (this.city.lineOfSight(x, z, n.x, n.z)) return n;
    return list[0]?.[1] ?? null;
  }

  // In a zone: straight to (tx, tz) if it's in sight, otherwise along the shortest way round
  // through the nav points (worked out afresh every couple of seconds, or when it runs out)
  zoneWay(zone, cop, tx, tz) {
    const p = cop.body.pos;
    const byRoad = this.zone(zone).byRoad && Math.hypot(tx - p.x, tz - p.z) > 30, clear = this.city.lineOfSight(p.x, p.z, tx, tz);
    if (clear && !byRoad) {
      cop.nav = null;
      return { x: tx, z: tz, off: true };
    }
    let nav = cop.nav;
    if (!nav || this.clock - nav.t > 2 || nav.i >= nav.path.length) {
      nav = cop.nav = { t: this.clock, path: this.navPath(zone, p.x, p.z, tx, tz), i: 0 };
    }
    // (as near as the roads go: across the grass to it)
    if (clear && nav.path.length <= 2) return { x: tx, z: tz, off: true };
    while (nav.i < nav.path.length - 1 && Math.hypot(nav.path[nav.i].x - p.x, nav.path[nav.i].z - p.z) < 7) nav.i++;
    const n = nav.path[nav.i];
    return n ? { x: n.x, z: n.z, off: true } : { x: tx, z: tz, off: true };
  }

  // the nav points from near (ax, az) to near (bx, bz), breadth-first
  navPath(zone, ax, az, bx, bz) {
    const from = this.navNear(zone, ax, az), to = this.navNear(zone, bx, bz);
    if (!from || !to) return [];
    const prev = new Map([[to, null]]), queue = [to];
    for (let k = 0; k < queue.length && !prev.has(from); k++) {
      for (const n of queue[k].nb) {
        if (prev.has(n)) continue;
        prev.set(n, queue[k]);
        queue.push(n);
      }
    }
    if (!prev.has(from)) return [];
    const path = [];
    for (let n = from; n; n = prev.get(n)) path.push(n);
    return path;
  }

  // where p is: { town } on the street grid, { route, i } on a way out (i its nearest point), or
  // { zone } out at one of the places they lead (the harbor, the suburb)
  where(p) {
    if (!this.routes) return { town: true };
    for (const R of this.routes) {
      let best = Infinity, bi = -1;
      for (let i = 0; i < R.pts.length; i++) {
        const q = R.pts[i], d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < best) [best, bi] = [d, i];
      }
      if (best < R.width + 4 && Math.abs(p.y - R.pts[bi].y) < 4) return { route: R, i: bi };
    }
    if (Math.abs(p.x) <= LIMIT && Math.abs(p.z) <= LIMIT) return { town: true };
    return { zone: this.zones.find((z) => z.contains(p)).name };
  }

  // a point to drive to on route R near point i, in the lane on the right going dir (+1 out, -1 in)
  lanePoint(R, i, dir) {
    const q = R.pts[Math.max(0, Math.min(R.pts.length - 1, i))];
    return { x: q.x - q.fz * dir * R.lane, z: q.z + q.fx * dir * R.lane, off: true };
  }

  nextWaypoint(cop, player) {
    const pw = this.where(player.pos), cw = this.where(cop.body.pos);
    if (pw.town && cw.town) return this.route(cop.body.pos, player);
    const routes = this.routes;
    const toEntry = (R) => {
      const n = { x: streetAt(R.entry.i), z: streetAt(R.entry.j) };
      // at the intersection it leaves from: onto the route; otherwise along the streets to it
      if (Math.hypot(n.x - cop.body.pos.x, n.z - cop.body.pos.z) < 14) return this.lanePoint(R, 1, 1);
      return this.route(cop.body.pos, { pos: n });
    };
    // of the routes to zone (any, without one), the one whose entry (or, from out there, whose far
    // end) is nearest p
    const nearestRoute = (zone, p, far = false) => {
      const at = (R) => (far ? R.pts[R.pts.length - 1] : { x: streetAt(R.entry.i), z: streetAt(R.entry.j) });
      const serves = far ? null : routes.find((R) => R.serves?.(player.pos));
      if (serves) return serves;
      const list = routes.filter((R) => (!zone || R.zone === zone) && !R.stub && (far || !R.serves));
      return list.reduce((a, b) => (dist2p(at(b), p) < dist2p(at(a), p) ? b : a));
    };
    if (cw.town) {
      // out after you, the way you went (or the nearest way to where you are)
      return toEntry(pw.route || nearestRoute(pw.zone, cop.body.pos));
    }
    if (cw.route) {
      const R = cw.route, i = cw.i, end = R.pts.length - 1;
      // you're down a way off its side: along to it, and off down it
      const B = R.branches?.find((b) => (b.route ? pw.route === b.route : pw.zone === b.zone && b.near(player.pos)));
      if (B) {
        if (Math.abs(i - B.i) > 1) return this.lanePoint(R, i + Math.sign(B.i - i) * Math.min(3, Math.abs(B.i - i)), Math.sign(B.i - i));
        return B.route ? this.lanePoint(B.route, B.route.pts.length - 4, -1) : this.zoneWay(B.zone, cop, player.pos.x, player.pos.z);
      }
      // on one that only leads onto another's side, and you're not on it or back in town: on out to that
      if (R.stub && pw.route !== R && !pw.town) return this.lanePoint(R, Math.min(end, i + 3), 1);
      // which way along it: on toward you, back toward town, or on out to where it leads (where
      // you are, or another way into the same place)
      const out = pw.zone === R.zone || (pw.route && pw.route !== R && pw.route.zone === R.zone);
      const goal = pw.town ? -1 : pw.route === R ? pw.i : out ? end + 1 : -1;
      // (just back in town, or only passing the foot of it: by the streets)
      if (pw.town && i <= 1) {
        const n = { x: streetAt(R.entry.i), z: streetAt(R.entry.j) }, p = cop.body.pos;
        return Math.abs(n.x - p.x) < 8 && Math.abs(n.z - p.z) < 8 ? this.route(p, player) : { ...n, off: true };
      }
      if (goal > i + 1 || (out && i >= end - 1)) {
        // (out of the far end before turning for you, or it'd steer into the tunnel's wall)
        if (i + 3 <= end) return this.lanePoint(R, i + 3, 1);
        if (i < end - 1) return this.lanePoint(R, end, 1);
        if (pw.zone) return this.zoneWay(R.zone, cop, player.pos.x, player.pos.z);
        if (pw.route && pw.route !== R) {
          const e = this.lanePoint(pw.route, pw.route.pts.length - 2, -1);
          return this.zoneWay(R.zone, cop, e.x, e.z);
        }
        return { x: player.pos.x, z: player.pos.z, off: true };
      }
      if (goal < i - 1) {
        if (i - 3 < 0) return { x: streetAt(R.entry.i), z: streetAt(R.entry.j) };
        return this.lanePoint(R, i - 3, -1);
      }
      return { x: player.pos.x, z: player.pos.z, off: true };
    }
    // out in a zone: for you if you're here too, else to the end of the way you took (or the
    // nearest way back to town)
    const Z = cw.zone;
    if (pw.zone === Z) return this.zoneWay(Z, cop, player.pos.x, player.pos.z);
    // you're on a route with a way off its side that this cop's down: back up that onto it
    const B = pw.route?.branches?.find((b) => b.zone === Z && b.near(cop.body.pos));
    if (B) return this.zoneWay(Z, cop, B.x, B.z);
    // you're in another place joined straight to this one: across to it (just over the line)
    const L = pw.zone && this.links?.find((l) => (l.a === Z && l.b === pw.zone) || (l.b === Z && l.a === pw.zone));
    if (L) {
      const t = L.a === Z ? L.pb : L.pa;
      return this.zoneWay(Z, cop, t.x, t.z);
    }
    const R = pw.route?.zone === Z ? pw.route : nearestRoute(Z, cop.body.pos, true);
    const e = this.lanePoint(R, R.pts.length - 2, -1);
    return this.zoneWay(Z, cop, e.x, e.z);
  }

  // Put a cop on a way out of town (or at the harbor end of one), out of your sight, when you're
  // not in town yourself
  spawnOut(cop, player) {
    if (!this.routes) return false;
    // out in a zone with nav points of its own (the suburb's streets): half the time, one of those
    const pw0 = this.where(player.pos), Z = pw0.zone && pw0.zone !== 'harbor' ? this.zone(pw0.zone) : null;
    if (Z && Math.random() < 0.6) {
      for (let tries = 0; tries < 30; tries++) {
        const n = Z.nodes[Math.floor(Math.random() * Z.nodes.length)];
        const d = Math.hypot(n.x - player.pos.x, n.z - player.pos.z);
        if (d < SPAWN_MIN || d > SPAWN_MAX * 1.5) continue;
        if (tries < 24 && this.city.lineOfSight(n.x, n.z, player.pos.x, player.pos.z)) continue;
        if (this.cops.some((o) => o.active && Math.hypot(o.body.pos.x - n.x, o.body.pos.z - n.z) < 12)) continue;
        cop.body.reset(n.x, n.z, Math.atan2(player.pos.x - n.x, player.pos.z - n.z));
        cop.body.pos.y = n.y == null ? this.city.groundAt(n.x, n.z) : this.city.surfaceAt(n.x, n.z, n.y + 0.5); // (up on the spur's deck, not under it)
        cop.active = true;
        cop.wp = cop.nav = null;
        cop.stuck = cop.reverse = 0;
        cop.model.group.visible = true;
        return true;
      }
    }
    for (let tries = 0; tries < 40; tries++) {
      const R = this.routes[Math.floor(Math.random() * this.routes.length)];
      const i = Math.floor(Math.random() * R.pts.length), q = R.pts[i];
      const d = Math.hypot(q.x - player.pos.x, q.z - player.pos.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX * 1.5) continue;
      if (tries < 30 && this.city.lineOfSight(q.x, q.z, player.pos.x, player.pos.z) && Math.abs(q.y - player.pos.y) < 4) continue;
      if (this.cops.some((o) => o.active && Math.hypot(o.body.pos.x - q.x, o.body.pos.z - q.z) < 12)) continue;
      // facing along the route toward you, in that direction's lane
      const pw = this.where(player.pos);
      const dir = pw.route === R ? (pw.i > i ? 1 : -1) : pw.zone === R.zone ? 1 : -1;
      const lp = this.lanePoint(R, i, dir);
      cop.body.reset(lp.x, lp.z, Math.atan2(q.fx * dir, q.fz * dir));
      cop.body.pos.y = this.city.surfaceAt(lp.x, lp.z, q.y + 0.5);
      cop.active = true;
      cop.wp = null;
      cop.stuck = cop.reverse = 0;
      cop.model.group.visible = true;
      return true;
    }
    return false;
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
      // not down a block the traffic doesn't use (the highway's ramp): go the other way round
      if (streetClosed(ci, cj, ni, nj)) {
        [ni, nj] = [ci, cj];
        if (Math.abs(di) >= Math.abs(dj)) nj += dj ? Math.sign(dj) : cj < BLOCKS ? 1 : -1;
        else ni += di ? Math.sign(di) : ci < BLOCKS ? 1 : -1;
      }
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
      // too far behind, or one too many, or into the river after you: take it off the road (out of sight)
      const p = cop.body.pos;
      if (d > DESPAWN || (n > want && d > 60) || this.river?.inWater(p.x, p.z, p.y)) {
        cop.active = false;
        cop.model.group.visible = false;
        n--;
      }
    }
    for (const cop of this.cops) {
      if (n >= want) break;
      if (!cop.active && (this.where(player.pos).town ? this.spawn(cop, player) : this.spawnOut(cop, player))) n++;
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

    // a level crossing ahead with its lights on: wait at the line like everyone else (it's how a
    // train can shake them off)
    const hold = cop.reverse > 0 ? Infinity : this.rail?.hold(p.x, p.z, p.y, Math.sin(b.facing), Math.cos(b.facing), b.speed, 8) ?? Infinity;
    if (hold < 60) {
      const ok = Math.sqrt(2 * 7 * Math.max(0, hold - 1.5));
      if (b.speed > ok) throttle = -1;
      else if (hold < 4) throttle = b.speed > 0.3 ? -1 : 0;
      cop.stuck = 0;
    }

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

const dist2p = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
