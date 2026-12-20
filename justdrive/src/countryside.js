// The country round the town, seen from the highway and the harbor road. The town stands on a
// hilly plateau (3 to 16 m up); outside it a grassy bank comes down to a flat plain of farm fields
// with hedgerows, woods and farmsteads. The plain runs east to a beach and the sea (the highway's
// coast road runs along it, with wind turbines offshore) and south to the shore by the harbor.
//
// None of it is drivable: it's scenery. It's all a handful of meshes (the land, the farm
// buildings, and instanced trees and turbines), built once.

import * as THREE from 'three';
import { worldDetail } from './look.js';
import { Builder, HALF, LIMIT, EDGE_DEPTH, ROAD_W, CURB, BLOCKS, streetAt, heightAt, BANK_RUN, WEST, VERGE, YARD_FIELD, RAIL_Z, RAIL_HW, groundAO } from './city.js';
import { railDist } from './rail.js';
import { HX, HEADLAND, HARBOR_ROAD_Z } from './harbor.js';
import { harborRoadDist } from './harborroad.js';
import { linkDist } from './links.js';
import { RIVER_BAND, riverFieldPieces } from './river.js';
import { mulberry32 } from './rng.js';
import { HILL } from './ring.js';

const TILE = 160; // the trees are drawn in squares this big...
const TREES_SEEN = 540; // ...as far off as this (the fog's solid by 520)
const PLAIN = -0.4; // the plain's height (the highway's PLAIN)
const SEA_Y = -0.8; // just under the harbor's water, so the two don't fight where they overlap
const RUN = BANK_RUN; // how far the bank round the town reaches out
const COAST = 470; // the beach's water line, east of the coast road
const BEACH = 16;
const SHORE_S = HARBOR_ROAD_Z - 40; // the shore south of the harbor road
const LAND = 1900; // how far the land reaches (past the fog and the camera's far plane)
const A = LIMIT + EDGE_DEPTH; // the back of the wall of buildings round the edge of town
const HARBOR_HW = HX + HEADLAND - 2; // the harbor's headlands cover the south bank between ±this

const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

export class Countryside {
  constructor(scene, highway) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const r = mulberry32(777);
    const C = (hex) => new THREE.Color(hex);
    const UP = [0, 1, 0];
    const land = new Builder();

    // ---------- the bank round the town ----------
    // Its top edge follows the town's ground exactly: the town's outer strip of pavement has a
    // vertex at every street edge and is straight between them, so the bank's top is too.
    const edge = HALF + ROAD_W / 2;
    const cuts = [-A, -edge];
    for (let i = 0; i <= BLOCKS; i++) cuts.push(streetAt(i) - ROAD_W / 2, streetAt(i) + ROAD_W / 2);
    cuts.push(edge, A);
    const U = [...new Set(cuts.filter((u) => u >= -A && u <= A))].sort((a, b) => a - b);
    // side: [fixed axis value, along x?, outward direction]
    const sides = [
      { at: (u) => [u, A], dir: [0, 1] }, // north
      { at: (u) => [u, -A], dir: [0, -1], south: true },
      { at: (u) => [A, u], dir: [1, 0] }, // east
      { at: (u) => [-A, u], dir: [-1, 0] }, // west
    ];
    for (const sd of sides) {
      const h = U.map((u) => heightAt(...sd.at(u)) + CURB);
      sd.top = (u) => {
        let k = 0;
        while (k < U.length - 2 && U[k + 1] < u) k++;
        return lerp(h[k], h[k + 1], (u - U[k]) / (U[k + 1] - U[k]));
      };
    }
    this.sides = sides;
    const T = [0, 0.2, 0.4, 0.6, 0.8, 1];
    const GRASS = [C(0x74ad57), C(0x6ca652), C(0x7bb35c)];
    // (from 10 m in from the top, level: the ground behind the edge buildings, which you can drive
    // along now: ring.js. A little under the town's, so where that's there too, in the gaps between
    // the buildings, the two don't flicker through each other)
    // (the east and west sides' strips stop 10 m short of the corners, where the north and south's are)
    const IN = A - 10, cl = (v) => Math.max(-IN, Math.min(IN, v));
    const ray = (x, z, dx, dz, top, inward = true) => [...(inward ? [[x - dx * 10, top - 0.08, dx ? cl(z) : z - dz * 10]] : []), ...T.map((t) => [x + dx * RUN * t, lerp(top, PLAIN, ease(t)), z + dz * RUN * t])];
    const sweep = (a, b) => {
      for (let k = 0; k < a.length - 1; k++) land.face(a[k], a[k + 1], b[k + 1], b[k], UP, GRASS[(k + Math.floor(r() * 2)) % 3]);
    };
    for (const sd of sides) {
      // every 10 m or so along the side, keeping each street-edge vertex
      const us = [];
      for (let k = 0; k < U.length - 1; k++) {
        const n = Math.max(1, Math.ceil((U[k + 1] - U[k]) / 10));
        for (let j = 0; j < n; j++) us.push(U[k] + ((U[k + 1] - U[k]) * j) / n);
      }
      us.push(A);
      if (sd.south) us.push(-HARBOR_HW, HARBOR_HW), us.sort((a, b) => a - b);
      const eastWest = sd.dir[0] < 0; // (on the west, the metro comes out of the bank: rail.js fills in over its tunnel)
      if (eastWest) us.push(RAIL_Z - RAIL_HW, RAIL_Z + RAIL_HW), us.sort((a, b) => a - b);
      for (let k = 0; k < us.length - 1; k++) {
        const u0 = us[k], u1 = us[k + 1];
        if (u1 - u0 < 1e-6) continue;
        if (sd.south && (u0 + u1) / 2 > -HARBOR_HW && (u0 + u1) / 2 < HARBOR_HW) continue; // inside the harbor's land
        if (eastWest && Math.abs((u0 + u1) / 2 - RAIL_Z) < RAIL_HW) continue; // the railway's cutting (rail.js)
        const [x0, z0] = sd.at(u0), [x1, z1] = sd.at(u1);
        sweep(ray(x0, z0, ...sd.dir, sd.top(u0)), ray(x1, z1, ...sd.dir, sd.top(u1)));
      }
    }
    // the corners: a quarter round, fanned out from the corner
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const x = sx * A, z = sz * A, top = heightAt(x, z) + CURB;
      const a0 = Math.atan2(0, sx), a1 = Math.atan2(sz, 0);
      let d = a1 - a0;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      let prev = null;
      for (let k = 0; k <= 6; k++) {
        const a = a0 + (d * k) / 6;
        const cur = ray(x, z, Math.cos(a), Math.sin(a), top, false); // (the sides' strips meet here already)
        if (prev) sweep(prev, cur);
        prev = cur;
      }
    }

    // ---------- the plain: a patchwork of fields ----------
    const FIELDS = [0x7fb85a, 0x6fae55, 0x8cc063, 0x5f9c48, 0xa9c97a, 0xd9c26a, 0xc9b25a, 0x9a7a55, 0x87a24f].map(C);
    const lines = (a, b) => {
      const out = [a];
      for (let v = a + 70 + r() * 60; v < b - 40; v += 70 + r() * 60) out.push(v);
      out.push(b);
      return out;
    };
    const fx = lines(-LAND, COAST - BEACH), fz = lines(SHORE_S + BEACH, LAND);
    this.fieldLines = { fx, fz };
    this.ploughed = new Set(); // the bare earth and stubble ones, "i,j"
    // (cut round the suburb's land, which has its own lawns)
    const W0 = WEST.x0, W1 = -A - RUN, Z0 = WEST.z0, Z1 = WEST.z1;
    for (let i = 0; i < fx.length - 1; i++) {
      for (let j = 0; j < fz.length - 1; j++) {
        const f = Math.floor(r() * FIELDS.length), col = FIELDS[f];
        if (f >= 5 && f <= 7) this.ploughed.add(`${i},${j}`);
        // (and round Maple Brook, which has its own banks: river.js)
        for (const [x0, x1, z0, z1] of riverFieldPieces(fx[i], fx[i + 1], fz[j], fz[j + 1])) {
          if (x1 <= W0 || x0 >= W1 || z1 <= Z0 || z0 >= Z1) {
            land.flat(x0, z0, x1, z1, PLAIN, col);
            continue;
          }
          if (x0 < W0) land.flat(x0, z0, W0, z1, PLAIN, col);
          if (x1 > W1) land.flat(W1, z0, x1, z1, PLAIN, col);
          const a = Math.max(x0, W0), b = Math.min(x1, W1);
          if (z0 < Z0) land.flat(a, z0, b, Z0, PLAIN, col);
          if (z1 > Z1) land.flat(a, Z1, b, z1, PLAIN, col);
        }
      }
    }

    // ---------- the beach and the sea ----------
    const SAND = C(0xe2d3a4), WET = C(0xbfae82);
    land.flat(COAST - BEACH, SHORE_S, COAST, LAND, PLAIN, SAND); // east
    for (const [x0, x1, z0, z1] of riverFieldPieces(-LAND, COAST - BEACH, SHORE_S, SHORE_S + BEACH)) land.flat(x0, z0, x1, z1, PLAIN, SAND); // south
    // down into the water
    land.face([COAST, PLAIN, LAND], [COAST, PLAIN, SHORE_S], [COAST + 8, SEA_Y - 0.5, SHORE_S - 8], [COAST + 8, SEA_Y - 0.5, LAND], UP, WET);
    land.face([-LAND, PLAIN, SHORE_S], [COAST, PLAIN, SHORE_S], [COAST + 8, SEA_Y - 0.5, SHORE_S - 8], [-LAND, SEA_Y - 0.5, SHORE_S - 8], UP, WET);
    const landMesh = new THREE.Mesh(land.geometry(), worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.4, 0.5));
    landMesh.receiveShadow = true;
    this.group.add(landMesh);
    // the sea all round the land (not under it, where the metro's cutting dips below sea level)
    const seaB = new Builder(), S = LAND + 1000;
    for (const [x0, z0, x1, z1] of [[COAST, -S, S, S], [-S, -S, COAST, SHORE_S], [-S, SHORE_S, -LAND, S], [-LAND, LAND, COAST, S]]) seaB.flat(x0, z0, x1, z1, SEA_Y);
    const sea = new THREE.Mesh(seaB.geometry(), new THREE.MeshLambertMaterial({ color: 0x2f6f9a }));
    sea.receiveShadow = true;
    this.group.add(sea);

    // ---------- where things can't go ----------
    const route = highway.pts.filter((p) => !p.town);
    const clear = (x, z, m) => {
      const t = m ? A + RUN + m : A; // (farms keep off the bank too)
      if (Math.abs(x) < t && Math.abs(z) < t) return false; // the town
      if (x > WEST.x0 - VERGE - 12 - m && x < WEST.x1 && z > WEST.z0 - VERGE - 12 - m && z < WEST.z1 + VERGE + 12 + m) return false; // the suburb's land (and the fields inside its fence)
      if (x > YARD_FIELD.x0 - 12 - m && x < YARD_FIELD.x1 + 12 + m && z > 0 && z < YARD_FIELD.z1 + 12 + m) return false; // the stunt yard's field
      if (Math.abs(x) < HARBOR_HW + 10 + m && z < -A + 4) return false; // the harbor and its land
      if (x > COAST - BEACH - m || z < SHORE_S + BEACH + m || Math.abs(x) > LAND - 20 || z > LAND - 20) return false; // the beach
      for (const p of route) if (Math.abs(p.x - x) < 30 + m && Math.abs(p.z - z) < 30 + m) return false; // the highway
      if (harborRoadDist(x, z) < 24 + m) return false; // Harbor Road
      if (linkDist(x, z) < 22 + m) return false; // the east link and the north spur
      if (x > RIVER_BAND[0] - 6 - m && x < RIVER_BAND[1] + 6 + m) return false; // the river
      if (railDist(x, z) < RAIL_HW + 10 + m) return false; // the railway
      return true;
    };

    // ---------- farmsteads ----------
    const farm = new Builder();
    farm.ao = (x, y) => groundAO(y - PLAIN);
    const WALLS = [C(0xf1ead8), C(0xe8dcc0), C(0xd9d4c8)], BARN = [C(0xa63a2e), C(0x8f3328), C(0x7a6a58)], ROOF = [C(0x4a4f57), C(0x5a3e33), C(0x3f4a55)];
    const gable = (x0, z0, x1, z1, y0, y1, ridge, roof, wall) => {
      farm.box(x0, y0, z0, x1, y1, z1, { color: wall, top: false });
      const alongX = x1 - x0 > z1 - z0;
      if (alongX) {
        const zm = (z0 + z1) / 2;
        farm.face([x0, y1, z0 - 0.4], [x1, y1, z0 - 0.4], [x1, ridge, zm], [x0, ridge, zm], [0, 1, -1], roof);
        farm.face([x0, y1, z1 + 0.4], [x1, y1, z1 + 0.4], [x1, ridge, zm], [x0, ridge, zm], [0, 1, 1], roof);
        for (const x of [x0, x1]) farm.face([x, y1, z0], [x, y1, z1], [x, ridge, zm], [x, ridge, zm], [x === x0 ? -1 : 1, 0, 0], wall);
      } else {
        const xm = (x0 + x1) / 2;
        farm.face([x0 - 0.4, y1, z0], [x0 - 0.4, y1, z1], [xm, ridge, z1], [xm, ridge, z0], [-1, 1, 0], roof);
        farm.face([x1 + 0.4, y1, z0], [x1 + 0.4, y1, z1], [xm, ridge, z1], [xm, ridge, z0], [1, 1, 0], roof);
        for (const z of [z0, z1]) farm.face([x0, y1, z], [x1, y1, z], [xm, ridge, z], [xm, ridge, z], [0, 0, z === z0 ? -1 : 1], wall);
      }
    };
    const trees = [];
    let farms = 0;
    for (let tries = 0; farms < 34 && tries < 2000; tries++) {
      const x = -LAND + r() * (LAND + COAST), z = SHORE_S + r() * (LAND - SHORE_S);
      if (!clear(x, z, 40)) continue;
      farms++;
      const y = PLAIN - 0.2, flip = r() < 0.5;
      const box = (dx0, dz0, dx1, dz1) => (flip ? [x + dz0, z + dx0, x + dz1, z + dx1] : [x + dx0, z + dz0, x + dx1, z + dz1]);
      // the house, and a barn beside it
      const [hx0, hz0, hx1, hz1] = box(-12, -4, -2, 4);
      gable(hx0, hz0, hx1, hz1, y, y + 5.2, y + 8.2, ROOF[Math.floor(r() * 3)], WALLS[Math.floor(r() * 3)]);
      const [bx0, bz0, bx1, bz1] = box(4, -7, 20, 6);
      gable(bx0, bz0, bx1, bz1, y, y + 6.5, y + 11, ROOF[1], BARN[Math.floor(r() * 3)]);
      // a silo
      if (r() < 0.6) {
        const [sx, , , sz] = box(23, 0, 0, 3);
        farm.box(sx - 2, y, sz - 2, sx + 2, y + 14, sz + 2, { color: C(0xc9cdd2) });
      }
      // trees round it
      for (let k = 0; k < 7; k++) {
        const a = r() * Math.PI * 2, d = 26 + r() * 14;
        trees.push([x + Math.cos(a) * d, z + Math.sin(a) * d, 1.4 + r() * 0.8]);
      }
    }
    const farmMesh = new THREE.Mesh(farm.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    farmMesh.castShadow = farmMesh.receiveShadow = true;
    this.group.add(farmMesh);

    // ---------- trees: hedgerows, woods, and some on the bank ----------
    for (let i = 1; i < fx.length - 1; i++) {
      if (r() < 0.45) continue;
      for (let z = fz[0]; z < LAND; z += 8 + r() * 10) trees.push([fx[i] + (r() - 0.5) * 2, z, 1.1 + r() * 0.7]);
    }
    for (let j = 1; j < fz.length - 1; j++) {
      if (r() < 0.45) continue;
      for (let x = -LAND; x < fx[fx.length - 1]; x += 8 + r() * 10) trees.push([x, fz[j] + (r() - 0.5) * 2, 1.1 + r() * 0.7]);
    }
    for (let w = 0; w < 26; w++) {
      const cx = -LAND + r() * (LAND + COAST), cz = SHORE_S + r() * (LAND - SHORE_S), rad = 30 + r() * 50;
      for (let k = 0; k < rad * 1.2; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
        trees.push([cx + Math.cos(a) * d, cz + Math.sin(a) * d, 1.3 + r() * 1.1]);
      }
    }
    for (let k = 0; k < 90; k++) {
      // on the bank, thicker towards its foot (not too thick: you can drive round it, ring.js)
      const sd = sides[Math.floor(r() * 4)], u = (r() * 2 - 1) * A, t = 0.15 + Math.sqrt(r()) * 0.8;
      const [x, z] = sd.at(u);
      trees.push([x + sd.dir[0] * RUN * t, z + sd.dir[1] * RUN * t, 1.2 + r() * 0.8]);
    }
    // (and only a third of the rest that'd be on the ring, inside its fence: room to drive, ring.js)
    const RING = A + RUN + 10;
    let n = 0;
    const onHill = (x, z) => x > HILL.x0 - 25 && x < HILL.x1 + 3 && Math.abs(z - HILL.z) < HILL.hw + HILL.sh + 3; // (the hump, and the way down to it)
    const kept = trees.filter(([x, z]) => clear(x, z, 0) && !onHill(x, z) && (Math.max(Math.abs(x), Math.abs(z)) > RING || n++ % 3 === 0));
    this.trees = kept; // (on the ring they're solid: ring.js)
    // a trunk and its crown as one shape (the trunk's colour undoes the crown's tint, near enough),
    // in tiles TILE metres square, an instanced mesh each: the ones out of view, or out in the fog
    // (update), aren't drawn
    const treeGeo = mergeBoxes([
      new THREE.CylinderGeometry(0.15, 0.22, 2.4, 5, 1, true).translate(0, 1.0, 0),
      new THREE.IcosahedronGeometry(1.6, 0).translate(0, 3.4, 0),
    ]);
    {
      const pos = treeGeo.getAttribute('position'), col = new Float32Array(pos.count * 3);
      const trunkEnd = 5 * 2 * 3; // the trunk's vertices come first
      for (let k = 0; k < pos.count; k++) col.set(k < trunkEnd ? [1.1, 0.35, 0.65] : [1, 1, 1], k * 3);
      treeGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const treeMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const tiles = new Map();
    for (const [x, z, sc] of kept) {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * Math.PI * 2);
      m.compose(p.set(x, (this.bankAt(x, z) ?? PLAIN) - 0.1, z), q, s.set(sc, sc * (0.85 + r() * 0.4), sc));
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push({ m: m.clone(), c: new THREE.Color().setHSL(0.25 + r() * 0.1, 0.45, 0.26 + r() * 0.1) });
    }
    this.treeTiles = [...tiles.values()].map((list) => {
      const im = new THREE.InstancedMesh(treeGeo, treeMat, list.length);
      list.forEach((t, k) => {
        im.setMatrixAt(k, t.m);
        im.setColorAt(k, t.c);
      });
      im.castShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
      return im;
    });
    this.treeCount = kept.length;

    // ---------- wind turbines out at sea ----------
    const N = 7, TOWER = 72, BLADE = 30;
    const tower = mergeBoxes([
      new THREE.CylinderGeometry(1.1, 2.0, TOWER, 10).translate(0, TOWER / 2, 0),
      new THREE.CylinderGeometry(4, 4, 3, 12).translate(0, 1.5, 0), // its foot, at the waterline
      new THREE.BoxGeometry(9, 3.4, 3.4).translate(1.5, TOWER + 1.2, 0), // the nacelle
    ]);
    const blade = new THREE.BoxGeometry(0.5, BLADE, 1.6).translate(0, BLADE / 2 + 1, 0);
    const rotorGeo = mergeBoxes([
      new THREE.SphereGeometry(1.5, 10, 8),
      ...[0, 1, 2].map((k) => blade.clone().rotateX((k * 2 * Math.PI) / 3)),
    ]);
    const white = new THREE.MeshLambertMaterial({ color: 0xeef0f2 });
    this.towers = new THREE.InstancedMesh(tower, white, N);
    this.rotors = new THREE.InstancedMesh(rotorGeo, white, N);
    this.turbines = [];
    for (let k = 0; k < N; k++) {
      const x = COAST + 200 + (k % 2) * 90, z = 420 - k * 170;
      this.turbines.push({ x, z, a: r() * Math.PI * 2, w: 0.9 + r() * 0.3 });
      this.towers.setMatrixAt(k, m.makeTranslation(x, SEA_Y - 1, z));
    }
    this.towers.castShadow = true;
    for (const im of [this.towers, this.rotors]) {
      im.computeBoundingSphere();
      im.frustumCulled = false;
      this.group.add(im);
    }
    this.update(0, null);
  }

  // what the ground is out on the plain (roads aside): 'grass', or 'dirt' on a ploughed field or the beach
  fieldAt(x, z) {
    if (x > COAST - BEACH || z < SHORE_S + BEACH) return 'dirt';
    if ((this.bankAt(x, z) ?? Infinity) > PLAIN) return 'grass'; // (the bank, or inside it)
    if (x > WEST.x0 && x < -A - RUN && z > WEST.z0 && z < WEST.z1) return 'grass'; // Maple Grove's lawns
    const { fx, fz } = this.fieldLines, at = (list, v) => list.findIndex((a) => a > v) - 1;
    return this.ploughed.has(`${at(fx, x)},${at(fz, z)}`) ? 'dirt' : 'grass';
  }

  // the bank's height at (x, z), or null inside the town or the harbor's land; PLAIN past its foot
  bankAt(x, z) {
    if (Math.abs(x) < A && Math.abs(z) < A) return null;
    const cx = Math.max(-A, Math.min(A, x)), cz = Math.max(-A, Math.min(A, z));
    const d = Math.hypot(x - cx, z - cz);
    if (d >= RUN) return PLAIN;
    let top;
    if (Math.abs(cx) === A && Math.abs(cz) === A) top = heightAt(cx, cz) + CURB;
    else if (Math.abs(cz) === A) {
      if (cz < 0 && Math.abs(cx) < HARBOR_HW) return null;
      top = this.sides[cz > 0 ? 0 : 1].top(cx);
    } else top = this.sides[cx > 0 ? 2 : 3].top(cz);
    return lerp(top, PLAIN, ease(d / RUN));
  }

  // the turbines turn, and the trees round at (the camera) show
  update(dt, at) {
    if (at) {
      for (const t of this.treeTiles) {
        const b = t.boundingSphere;
        t.visible = Math.hypot(b.center.x - at.x, b.center.z - at.z) - b.radius < TREES_SEEN;
      }
    }
    const m = TM, r = TR;
    this.turbines.forEach((t, k) => {
      t.a += dt * t.w;
      // the hub sits at the nacelle's west end, the rotor turning in the north-south plane
      m.makeTranslation(t.x - 3.6, SEA_Y - 1 + 72 + 1.2, t.z).multiply(r.makeRotationX(t.a));
      this.rotors.setMatrixAt(k, m);
    });
    this.rotors.instanceMatrix.needsUpdate = true;
  }
}

const TM = new THREE.Matrix4(), TR = new THREE.Matrix4();

// several geometries as one (position and normal only)
function mergeBoxes(geos) {
  const parts = geos.map((g) => g.toNonIndexed());
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const total = parts.reduce((n, g) => n + g.getAttribute(name).array.length, 0);
    const arr = new Float32Array(total);
    let o = 0;
    for (const g of parts) {
      arr.set(g.getAttribute(name).array, o);
      o += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}
