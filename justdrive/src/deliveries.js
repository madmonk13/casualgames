// The delivery loop. While you have nothing to carry, three orders are up for grabs, each a
// glowing orange column outside a restaurant with what it pays. Pull up in one and stop to
// collect the food; the customer's door then lights up green somewhere across town with a
// timer running. Stop there to deliver: you're paid the fare, plus a tip that shrinks the
// longer you take and the more the food got knocked about. Late orders pay half and no tip.

import * as THREE from 'three';
import { CURB, heightAt, normalAt } from './city.js';

const OFFERS = 3;
const ZONE_R = 5; // stop within this far of a spot's centre...
const STOP_SPEED = 2.5; // ...going slower than this...
const STOP_HOLD = 0.35; // ...for this long
const PICK_MIN = 60, PICK_MAX = 400; // restaurants offered are this far from you
const DROP_MIN = 175, DROP_MAX = 600; // and their customers this far from them (by street)
const BASE_PAY = 3; // dollars per order...
const PAY_PER_M = 0.022; // ...plus this per metre of the trip
const TIME_BASE = 12; // seconds allowed: this...
const TIME_PER_M = 1 / 12; // ...plus a metre every this many seconds
const HIT_COST = 1.4; // food condition lost per m/s of a hit
export const COLORS = { pickup: 0xff8a1e, dropoff: 0x2fd37a };

const route = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
const UP = new THREE.Vector3(0, 1, 0), tmpN = new THREE.Vector3();

// stand a marker on the road at a spot
export function placeMarker(m, spot) {
  // (a spot out of town carries its own height, on flat ground)
  m.group.position.set(spot.x, spot.y ?? heightAt(spot.x, spot.z), spot.z);
  m.pad.quaternion.setFromUnitVectors(UP, spot.y != null ? UP : normalAt(spot.x, spot.z, tmpN));
}

function labelTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { c, tex };
}

export function drawLabel(l, top, bottom, color) {
  const ctx = l.c.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(20, 24, 34, 0.82)';
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 112, 22);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px Fredoka, system-ui, sans-serif';
  ctx.fillText(top, 128, 52, 220);
  ctx.font = '600 24px Fredoka, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(bottom, 128, 95, 220);
  l.tex.needsUpdate = true;
}

// A marker: a soft glowing column, a ring on the road and a floating label
export function makeMarker(scene, color) {
  const group = new THREE.Group();
  const colGeo = new THREE.CylinderGeometry(ZONE_R * 0.75, ZONE_R * 0.75, 40, 24, 1, true).translate(0, 20, 0);
  // fade the column out toward the top
  const n = colGeo.attributes.position.count, alpha = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = 1 - colGeo.attributes.position.getY(i) / 40;
    alpha[i * 3] = alpha[i * 3 + 1] = alpha[i * 3 + 2] = t;
  }
  colGeo.setAttribute('color', new THREE.BufferAttribute(alpha, 3));
  const column = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({
    color, vertexColors: true, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(ZONE_R - 0.5, ZONE_R, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
  ring.position.y = 0.12;
  const fill = new THREE.Mesh(new THREE.CircleGeometry(ZONE_R - 0.5, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }));
  fill.position.y = 0.1;
  // the ring and its fill lie on the road, tilted to match the slope
  const pad = new THREE.Group();
  pad.add(ring, fill);
  const label = labelTexture();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: label.tex, depthTest: false, fog: false }));
  sprite.scale.set(7, 3.5, 1);
  sprite.position.y = 9;
  sprite.renderOrder = 10;
  group.add(column, pad, sprite);
  group.visible = false;
  scene.add(group);
  return { group, pad, ring, fill, sprite, column, label, color: `#${new THREE.Color(color).getHexString()}` };
}

// The guide arrow that floats by the car, pointing where you're going: a solid cone and shaft,
// readable from any angle (shared with the relay)
export function makeArrow(scene, color) {
  const head = new THREE.ConeGeometry(0.62, 1.1, 16).rotateX(Math.PI / 2).translate(0, 0, 0.75);
  const shaft = new THREE.CylinderGeometry(0.24, 0.24, 1.1, 12).rotateX(Math.PI / 2).translate(0, 0, -0.3);
  const mat = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.45 });
  const arrow = new THREE.Group();
  arrow.add(new THREE.Mesh(head, mat), new THREE.Mesh(shaft, mat));
  for (const m of arrow.children) m.renderOrder = 10; // (drawn after the rest, for the in-car view: see placeArrow)
  arrow.rotation.order = 'YXZ';
  arrow.visible = false;
  scene.add(arrow);
  return arrow;
}

// Put the arrow where it can be seen, turning it toward target (x, z). From behind the car it
// floats over the roof, nose tipped down to show its length to the camera. From the driver's
// seat, where the roof's in the way, it hangs smaller out in front of the windscreen, a little
// above the horizon, and shows through anything in between (a lorry ahead won't hide it).
export function placeArrow(arrow, car, target, time, dt, inside) {
  const p = car.pos, fx = Math.sin(car.facing), fz = Math.cos(car.facing);
  const bob = Math.sin(time * 3) * 0.08;
  if (inside) arrow.position.set(p.x + fx * 7, p.y + 1.5 + bob * 0.5, p.z + fz * 7);
  else arrow.position.set(p.x + fx * 0.4, p.y + 2.7 + bob, p.z + fz * 0.4);
  arrow.scale.setScalar(inside ? 0.55 : 1.1);
  arrow.rotation.x = inside ? 0.3 : 0.55;
  const mat = arrow.children[0].material;
  if (mat.depthTest === inside) {
    mat.depthTest = !inside;
    mat.needsUpdate = true;
  }
  const want = Math.atan2(target.x - p.x, target.z - p.z);
  let d = want - arrow.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  arrow.rotation.y += d * Math.min(1, dt * 10);
}

export class Deliveries {
  constructor(scene, city) {
    this.city = city;
    this.restaurants = city.spots.filter((s) => s.restaurant);
    this.homes = city.spots.filter((s) => !s.restaurant);
    this.offerMarkers = Array.from({ length: OFFERS }, () => makeMarker(scene, COLORS.pickup));
    this.dropMarker = makeMarker(scene, COLORS.dropoff);
    this.arrow = makeArrow(scene, COLORS.pickup);
    this.arrowMat = this.arrow.children[0].material;
    this.events = []; // { type: 'pickup' | 'delivered' | 'late' | 'bump', ... } since the game last read them
    this.reset({ x: 0, z: 0 });
  }

  reset(from) {
    this.order = null; // { from, to, pay, limit, left, condition }
    this.offers = [];
    this.hold = 0;
    this.makeOffers(from);
    this.arrow.visible = false;
  }

  // ---------- for resuming a shift after a reload: the order in progress, if any ----------
  snapshot() {
    const o = this.order, at = (s) => ({ x: s.x, z: s.z });
    return o ? { from: at(o.from), to: at(o.to), pay: o.pay, limit: o.limit, left: o.left, condition: o.condition, late: o.late } : null;
  }

  // (carrying on from car: with that order back on, or fresh offers)
  restore(d, car) {
    const find = (list, p) => list.find((s) => Math.abs(s.x - p.x) < 0.5 && Math.abs(s.z - p.z) < 0.5);
    const from = d && find(this.restaurants, d.from), to = d && find(this.homes, d.to);
    if (!from || !to) {
      this.reset(car);
      return;
    }
    this.order = { from, to, pay: d.pay, limit: d.limit, left: d.left, condition: d.condition, late: d.late };
    this.offers = [];
    this.hold = 0;
    for (const m of this.offerMarkers) m.group.visible = false;
    this.dropMarker.group.visible = true;
    placeMarker(this.dropMarker, to);
    drawLabel(this.dropMarker.label, 'Drop-off', from.name, this.dropMarker.color);
  }

  hide() {
    for (const m of this.offerMarkers) m.group.visible = false;
    this.dropMarker.group.visible = false;
    this.arrow.visible = false;
  }

  makeOffers(from) {
    const used = new Set();
    this.offers = [];
    for (let n = 0; n < OFFERS; n++) {
      let pick = null;
      for (let tries = 0; tries < 60 && !pick; tries++) {
        const r = this.restaurants[Math.floor(Math.random() * this.restaurants.length)];
        const d = route(r, from);
        if (used.has(r) || d < PICK_MIN || d > PICK_MAX * (1 + tries / 30)) continue;
        pick = r;
      }
      if (!pick) continue;
      used.add(pick);
      let to = null;
      for (let tries = 0; tries < 80 && !to; tries++) {
        const h = this.homes[Math.floor(Math.random() * this.homes.length)];
        const d = route(h, pick);
        if (d >= DROP_MIN && d <= DROP_MAX) to = h;
      }
      if (!to) continue;
      const dist = route(pick, to);
      const pay = Math.round((BASE_PAY + dist * PAY_PER_M) * 4) / 4;
      this.offers.push({ from: pick, to, pay, limit: Math.round(TIME_BASE + dist * TIME_PER_M), dist });
    }
    this.offerMarkers.forEach((m, k) => {
      const o = this.offers[k];
      m.group.visible = !!o;
      if (!o) return;
      placeMarker(m, o.from);
      drawLabel(m.label, `$${o.pay.toFixed(2)}`, o.from.name, m.color);
    });
    this.dropMarker.group.visible = false;
  }

  // the spot the arrow points at: your customer, or the nearest offer
  target(car) {
    if (this.order) return this.order.to;
    let best = null, bd = Infinity;
    for (const o of this.offers) {
      const d = Math.hypot(o.from.x - car.pos.x, o.from.z - car.pos.z);
      if (d < bd) {
        bd = d;
        best = o.from;
      }
    }
    return best;
  }

  // Food took a knock: only matters while you're carrying it
  bump(speed) {
    if (!this.order) return;
    const lost = Math.min(this.order.condition, speed * HIT_COST);
    if (lost < 1) return;
    this.order.condition -= lost;
    this.events.push({ type: 'bump', lost });
  }

  // stopped in a zone at (spot)?
  stoppedAt(spot, car, dt) {
    const d = Math.hypot(spot.x - car.pos.x, spot.z - car.pos.z);
    return d < ZONE_R && car.speed < STOP_SPEED;
  }

  update(dt, car, time) {
    // markers bob and pulse
    const pulse = 0.85 + Math.sin(time * 4) * 0.15;
    for (const m of [...this.offerMarkers, this.dropMarker]) {
      if (!m.group.visible) continue;
      m.sprite.position.y = 9 + Math.sin(time * 2) * 0.4;
      m.ring.scale.setScalar(pulse);
    }

    if (this.order) {
      const o = this.order;
      o.left -= dt;
      if (o.left <= 0 && !o.late) {
        o.late = true;
        this.events.push({ type: 'late' });
      }
      if (this.stoppedAt(o.to, car)) this.hold += dt;
      else this.hold = 0;
      if (this.hold >= STOP_HOLD) {
        this.hold = 0;
        const frac = o.late ? 0 : Math.max(0, o.left / o.limit);
        const pay = o.late ? o.pay / 2 : o.pay;
        const tip = o.late ? 0 : Math.round(o.pay * (0.1 + 0.5 * frac) * (o.condition / 100) * 4) / 4;
        this.events.push({ type: 'delivered', pay, tip, frac, late: !!o.late, condition: o.condition, name: o.from.name });
        this.order = null;
        this.makeOffers(car.pos);
      }
    } else {
      let hit = null;
      for (const o of this.offers) if (this.stoppedAt(o.from, car)) hit = o;
      if (hit) this.hold += dt;
      else this.hold = 0;
      if (hit && this.hold >= STOP_HOLD) {
        this.hold = 0;
        this.order = { ...hit, left: hit.limit, condition: 100, late: false };
        for (const m of this.offerMarkers) m.group.visible = false;
        this.dropMarker.group.visible = true;
        placeMarker(this.dropMarker, hit.to);
        drawLabel(this.dropMarker.label, 'Drop-off', hit.from.name, this.dropMarker.color);
        this.events.push({ type: 'pickup', name: hit.from.name, pay: hit.pay, limit: hit.limit });
      }
    }

    // the arrow over the car points to where you're going
    const t = this.target(car);
    this.arrow.visible = !!t;
    if (t) {
      const color = this.order ? COLORS.dropoff : COLORS.pickup;
      this.arrowMat.color.setHex(color);
      this.arrowMat.emissive.setHex(color);
      placeArrow(this.arrow, car, t, time, dt, this.inside);
    }
  }

  // how far to the target, as the crow flies
  distance(car) {
    const t = this.target(car);
    return t ? Math.hypot(t.x - car.pos.x, t.z - car.pos.z) : 0;
  }

  // are we sitting in a zone but still moving too fast? (for a "stop here" hint)
  inZoneMoving(car) {
    const spots = this.order ? [this.order.to] : this.offers.map((o) => o.from);
    return spots.some((s) => Math.hypot(s.x - car.pos.x, s.z - car.pos.z) < ZONE_R && car.speed >= STOP_SPEED);
  }
}
