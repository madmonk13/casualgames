// The harbor, south of town. Street TUNNEL_STREET carries on out through a portal in the wall of
// buildings at the edge of town, into a straight tunnel under a grassy embankment, and comes out
// on the quay: warehouses along the cliff, a maze of stacked containers, gantry cranes at the
// water's edge, three piers (a lighthouse on the long middle one) and a ship tied up alongside.
//
// It all lives in the same world as the city, just further south: the tunnel and the quay are
// "areas" the city knows about (city.addArea), so the ground, the car physics, the camera and the
// police work there unchanged. What keeps it cheap is that only one side is shown at a time:
// main.js hides the harbor while you're in town and parks the traffic while you're down here.

import * as THREE from 'three';
import { keepDry, worldDetail } from './look.js';
import { Builder, HALF, LIMIT, ROAD_W, LANE_W, CURB, EDGE_DEPTH, TUNNEL_X, TUNNEL_HW, TUNNEL_H, heightAt, groundAO } from './city.js';
import { addLamp } from './nightlights.js';
import { mulberry32 } from './rng.js';

const T_LEN = 300; // from the edge of town (z = -LIMIT) to the harbor portal
export const QUAY_Y = 2; // the harbor's ground, flat
export const WATER_Y = QUAY_Y - 2.6;
// the water jump (stunts.js): an opening in the low wall along the water's edge, west of the west pier
export const JUMP_GAP = [-141, -120];
export const HX = 200; // half width of the harbor, cliff to cliff
export const HEADLAND = 60; // how far the land either side of the bay reaches out past its cliffs
// the highway comes in from the east through a cut in the headland, onto the quay between the
// warehouses and the container yard
export const HARBOR_ROAD_Z = -(LIMIT + T_LEN) - 86;
const CUT_HW = 19; // half width of that cut
export const WEST_CUT_HW = 12.5; // and of the one through the west headland, for Harbor Road out to the suburb
// the metro (rail.js) runs along the back of the quay, between the cliff and the warehouses, into
// both side cliffs: the openings left in them for its tunnel mouths
export const HARBOR_RAIL_Z = -(LIMIT + T_LEN) - 12;
const MOUTH_HW = 4.6, MOUTH_Y0 = QUAY_Y - 0.8, MOUTH_Y1 = QUAY_Y + 6.1;
const QD = 220; // from the cliff at the back to the water's edge
const PIER_HW = 8;
const PIERS = [{ x: -110, len: 90 }, { x: 0, len: 150, light: true }, { x: 110, len: 90 }];
const RAIL = 1.0; // the low wall along the water (as high as the seawalls in Just Drive)
const CONT = { L: 12.2, W: 2.44, H: 2.6 }; // a shipping container
const CONT_COLORS = [0xc0392b, 0x2f6fbf, 0x2e8b57, 0xe0a33a, 0x7a3e9d, 0xd8dde2, 0x1f4e79, 0xb5651d, 0x5a6470, 0xe8742a];

export class Harbor {
  constructor(scene, city) {
    this.city = city;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.tunnel = new THREE.Group();
    scene.add(this.tunnel);
    const tx = TUNNEL_X, hc = heightAt(tx, -HALF);
    const zEnd = -(HALF + ROAD_W / 2); // where the city's outer street ends
    const zWall = -(LIMIT + EDGE_DEPTH); // the back of the wall of buildings
    const zH = -(LIMIT + T_LEN); // the harbor portal
    const qz0 = zH - QD; // the water's edge
    Object.assign(this, { tx, zH, qz0, zEnd, mid: (-LIMIT + zH) / 2, bounds: { x0: tx - HX, x1: tx + HX, z0: qz0, z1: zH } });
    // the road: level through the wall of buildings, then one long gentle grade down to the quay
    const roadH = (z) => (z >= zWall ? hc : z <= zH ? QUAY_Y : QUAY_Y + ((hc - QUAY_Y) * (z - zH)) / (zWall - zH));
    this.roadH = roadH;
    const PY = Math.max(hc, QUAY_Y) + TUNNEL_H + 5; // the top of the embankment over the tunnel

    // ---------- where you can drive ----------
    city.addArea({
      x0: tx - TUNNEL_HW, x1: tx + TUNNEL_HW, z0: zH, z1: zEnd,
      height: (x, z) => roadH(z) + (Math.abs(x - tx) > ROAD_W / 2 ? CURB : 0), // (a walkway each side)
      slope: (x, z) => roadH(z),
      ceiling: (x, z) => (z < -LIMIT ? roadH(z) + TUNNEL_H : Infinity),
    });
    city.addArea({ x0: tx - HX, x1: tx + HX, z0: qz0, z1: zH, height: () => QUAY_Y });
    for (const p of PIERS) city.addArea({ x0: tx + p.x - PIER_HW, x1: tx + p.x + PIER_HW, z0: qz0 - p.len, z1: qz0, height: () => QUAY_Y });

    const C = (hex) => new THREE.Color(hex);
    const P = (x, z, y) => [x, y, z];
    const UP = [0, 1, 0], DOWN = [0, -1, 0];
    // the tunnel is drawn whichever end you're at (you can see into it from town), the harbor only
    // when you're near it: each has its own solid (lit, shadowed), ground and paint meshes
    const TB = new Builder(), TS = new Builder(), TM = new Builder(); // the tunnel
    const B = new Builder(), S = new Builder(), M = new Builder(); // the harbor
    const G = new Builder(); // the tunnel's lights (unlit, always on)
    B.ao = (x, y) => groundAO(y - QUAY_Y); // (baked shading on the sheds, cliffs and yard, darker toward the quay)
    // something solid: a building (all the way up) or, given a kind, only between y0 and y1
    const wall = (x0, z0, x1, z1, y0 = 0, y1 = 40, kind = 'building') => {
      const s = city.addSolid(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), kind, y1 - y0);
      if (kind !== 'building') {
        s.y0 = y0;
        s.y1 = y1;
      }
      return s;
    };

    keepDry(tx - TUNNEL_HW, zH, tx + TUNNEL_HW, -LIMIT); // (no rain in there)

    // ---------- the tunnel ----------
    const ASPHALT = C(0x55585f), KERB = C(0xc4c2bc), TILE = C(0xd8d2c2), DADO = C(0x6f747c), CEIL = C(0x4b4f56);
    const CONCRETE = C(0xb9b6ad), LAMP = C(0xfff0c8);
    const rx0 = tx - ROAD_W / 2, rx1 = tx + ROAD_W / 2, wx0 = tx - TUNNEL_HW, wx1 = tx + TUNNEL_HW;
    // pieces along z where the grade is straight
    const spans = (a, b) => [[a, Math.max(b, zWall)], [Math.min(a, zWall), b]].filter(([p, q]) => p > q);
    for (const [za, zb] of spans(zEnd, zH)) {
      const ha = roadH(za), hb = roadH(zb);
      TS.face(P(rx0, za, ha), P(rx1, za, ha), P(rx1, zb, hb), P(rx0, zb, hb), UP, ASPHALT);
      // the kerbs, facing the road
      TS.face(P(rx0, za, ha - 0.05), P(rx0, zb, hb - 0.05), P(rx0, zb, hb + CURB), P(rx0, za, ha + CURB), [1, 0, 0], KERB);
      TS.face(P(rx1, za, ha - 0.05), P(rx1, zb, hb - 0.05), P(rx1, zb, hb + CURB), P(rx1, za, ha + CURB), [-1, 0, 0], KERB);
    }
    for (const [za, zb] of spans(zWall, zH)) {
      // the walkways beyond the city's own pavement
      const ha = roadH(za) + CURB, hb = roadH(zb) + CURB;
      TS.face(P(wx0, za, ha), P(rx0, za, ha), P(rx0, zb, hb), P(wx0, zb, hb), UP, KERB);
      TS.face(P(rx1, za, ha), P(wx1, za, ha), P(wx1, zb, hb), P(rx1, zb, hb), UP, KERB);
    }
    for (const [za, zb] of spans(-LIMIT, zH)) {
      const ha = roadH(za), hb = roadH(zb);
      for (const [x, n] of [[wx0, [1, 0, 0]], [wx1, [-1, 0, 0]]]) {
        // tiled walls over a dark dado
        TB.face(P(x, za, ha - 0.2), P(x, zb, hb - 0.2), P(x, zb, hb + 1.1), P(x, za, ha + 1.1), n, DADO);
        TB.face(P(x, za, ha + 1.1), P(x, zb, hb + 1.1), P(x, zb, hb + TUNNEL_H), P(x, za, ha + TUNNEL_H), n, TILE);
      }
      TB.face(P(wx0, za, ha + TUNNEL_H), P(wx1, za, ha + TUNNEL_H), P(wx1, zb, hb + TUNNEL_H), P(wx0, zb, hb + TUNNEL_H), DOWN, CEIL);
      // and its roof, so the tunnel throws a shadow on its own road
      TB.face(P(wx0 - 0.6, za, ha + TUNNEL_H + 0.6), P(wx1 + 0.6, za, ha + TUNNEL_H + 0.6), P(wx1 + 0.6, zb, hb + TUNNEL_H + 0.6), P(wx0 - 0.6, zb, hb + TUNNEL_H + 0.6), UP, CEIL);
    }
    // its walls, thick enough that nothing sees (or drives) through them
    wall(wx0 - 3, -LIMIT, wx0, zH);
    wall(wx1, -LIMIT, wx1 + 3, zH);
    // strip lights down the ceiling, always on
    for (let z = -LIMIT - 4; z > zH + 2; z -= 10) {
      const y = roadH(z) + TUNNEL_H - 0.03;
      for (const x of [tx - 4.2, tx + 4.2]) G.under(x - 0.25, z - 3, x + 0.25, z + 3, y, LAMP);
    }
    // portal frames at both ends (covering where the walls meet the buildings or the cliff)
    const frame = (z, dz, y0) => {
      const zz = [z, z + dz].sort((a, b) => a - b);
      TB.box(wx0 - 1.2, y0 - 0.5, zz[0], wx0, y0 + TUNNEL_H + 1.4, zz[1], { color: CONCRETE });
      TB.box(wx1, y0 - 0.5, zz[0], wx1 + 1.2, y0 + TUNNEL_H + 1.4, zz[1], { color: CONCRETE });
      TB.box(wx0 - 1.2, y0 + TUNNEL_H, zz[0], wx1 + 1.2, y0 + TUNNEL_H + 1.4, zz[1], { color: CONCRETE });
      TB.under(wx0, zz[0], wx1, zz[1], y0 + TUNNEL_H, CONCRETE);
      wall(wx0 - 1.2, zz[0], wx0, zz[1]);
      wall(wx1, zz[0], wx1 + 1.2, zz[1]);
    };
    frame(-LIMIT, 0.6, hc);
    frame(zH, -0.6, QUAY_Y);
    // the harbor's sign over the tunnel mouth, on the town side
    this.sign = signMesh('⚓  HARBOR');
    this.sign.position.set(tx, hc + TUNNEL_H + 0.7, -LIMIT + 0.62);
    this.tunnel.add(this.sign);

    // ---------- the embankment over the tunnel, and the cliffs round the harbor ----------
    const ROCK = C(0x8b8578), GRASS = C(0x6fae55);
    // the top: from the wall of buildings to the cliff edge, and out along both sides of the bay
    S.flat(tx - HX - HEADLAND, zH, tx + HX + HEADLAND, zWall + 2, PY, GRASS);
    const cut0 = HARBOR_ROAD_Z - CUT_HW, cut1 = HARBOR_ROAD_Z + CUT_HW;
    for (const sx of [-1, 1]) {
      const x0 = sx < 0 ? tx - HX - HEADLAND : tx + HX, x1 = sx < 0 ? tx - HX : tx + HX + HEADLAND;
      const x = sx < 0 ? tx - HX : tx + HX, xo = sx < 0 ? tx - HX - HEADLAND : tx + HX + HEADLAND;
      // the east headland has the highway's cut through it, the west one Harbor Road's: everything
      // there comes in two pieces
      const c0 = sx > 0 ? cut0 : HARBOR_ROAD_Z - WEST_CUT_HW, c1 = sx > 0 ? cut1 : HARBOR_ROAD_Z + WEST_CUT_HW;
      const split = (a, b) => [[a, c0], [c1, b]];
      for (const [za, zb] of split(qz0 - 260, zH)) {
        S.flat(x0, za, x1, zb, PY, GRASS);
        // the bay's side cliff, facing in (round the metro's mouth), and the headland behind it, solid
        const face = (z0, z1, y0, y1) => B.face(P(x, z1, y0), P(x, z0, y0), P(x, z0, y1), P(x, z1, y1), [-sx, 0, 0], ROCK);
        const m0 = HARBOR_RAIL_Z - MOUTH_HW, m1 = HARBOR_RAIL_Z + MOUTH_HW;
        if (m0 > za && m1 < zb) {
          face(za, m0, WATER_Y - 2, PY);
          face(m1, zb, WATER_Y - 2, PY);
          face(m0, m1, WATER_Y - 2, MOUTH_Y0);
          face(m0, m1, MOUTH_Y1, PY);
        } else face(za, zb, WATER_Y - 2, PY);
        wall(x0, za, x1, zb === zH ? zH + 2 : zb);
      }
      // and the outside faces of the land, down to the plain
      for (const [za, zb] of split(qz0 - 260, zWall + 2)) {
        B.face(P(xo, zb, -1), P(xo, za, -1), P(xo, za, PY), P(xo, zb, PY), [sx, 0, 0], ROCK);
      }
      {
        // the cut's own rock walls, and its floor either side of the road
        B.face(P(x0, c0, QUAY_Y - 1), P(x1, c0, QUAY_Y - 1), P(x1, c0, PY), P(x0, c0, PY), [0, 0, 1], ROCK);
        B.face(P(x0, c1, QUAY_Y - 1), P(x1, c1, QUAY_Y - 1), P(x1, c1, PY), P(x0, c1, PY), [0, 0, -1], ROCK);
        S.flat(x0, c0, x1, c1, QUAY_Y - 0.06, C(0x7a7f86));
      }
      // the end of each headland, facing the sea
      B.face(P(x0, qz0 - 260, WATER_Y - 2), P(x1, qz0 - 260, WATER_Y - 2), P(x1, qz0 - 260, PY), P(x0, qz0 - 260, PY), [0, 0, -1], ROCK);
    }
    // the cliff at the back of the quay, with the tunnel mouth in it
    const ty = QUAY_Y + TUNNEL_H;
    B.face(P(tx - HX, zH, QUAY_Y - 1), P(wx0 - 1.2, zH, QUAY_Y - 1), P(wx0 - 1.2, zH, PY), P(tx - HX, zH, PY), [0, 0, -1], ROCK);
    B.face(P(wx1 + 1.2, zH, QUAY_Y - 1), P(tx + HX, zH, QUAY_Y - 1), P(tx + HX, zH, PY), P(wx1 + 1.2, zH, PY), [0, 0, -1], ROCK);
    B.face(P(wx0 - 1.2, zH, ty + 1.4), P(wx1 + 1.2, zH, ty + 1.4), P(wx1 + 1.2, zH, PY), P(wx0 - 1.2, zH, PY), [0, 0, -1], ROCK);
    wall(tx - HX, zH, wx0 - 1.2, zH + 6);
    wall(wx1 + 1.2, zH, tx + HX, zH + 6);

    // ---------- the quay, the piers and the water ----------
    const QUAYC = C(0x63676d), APRON = C(0x9a9ea4), RAILC = C(0xd2cdbf), TOPC = C(0xf2c230);
    S.flat(tx - HX, qz0 + 14, tx + HX, zH, QUAY_Y, QUAYC);
    S.flat(tx - HX, qz0, tx + HX, qz0 + 14, QUAY_Y, APRON); // the concrete apron along the water
    // a low wall along the water's edge, open where each pier leaves it
    const rail = (x0, z0, x1, z1) => {
      B.box(Math.min(x0, x1), QUAY_Y, Math.min(z0, z1), Math.max(x0, x1), QUAY_Y + RAIL, Math.max(z0, z1), { color: RAILC });
      B.flat(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), QUAY_Y + RAIL + 0.01, TOPC);
      wall(x0, z0, x1, z1, QUAY_Y - 2, QUAY_Y + RAIL, 'wall');
    };
    const gaps = [...PIERS.map((p) => [tx + p.x - PIER_HW, tx + p.x + PIER_HW]), JUMP_GAP].sort((a, b) => a[0] - b[0]);
    let from = tx - HX;
    for (const [g0, g1] of gaps) {
      rail(from, qz0, g0, qz0 + 0.5);
      from = g1;
    }
    rail(from, qz0, tx + HX, qz0 + 0.5);
    // the quay's face, down into the water
    B.face(P(tx - HX, qz0, WATER_Y - 1), P(tx + HX, qz0, WATER_Y - 1), P(tx + HX, qz0, QUAY_Y), P(tx - HX, qz0, QUAY_Y), [0, 0, -1], ROCK);
    for (const p of PIERS) {
      const x0 = tx + p.x - PIER_HW, x1 = tx + p.x + PIER_HW, z0 = qz0 - p.len;
      S.flat(x0, z0, x1, qz0, QUAY_Y, APRON);
      for (const [x, n] of [[x0, [-1, 0, 0]], [x1, [1, 0, 0]]]) B.face(P(x, qz0, WATER_Y - 1), P(x, z0, WATER_Y - 1), P(x, z0, QUAY_Y), P(x, qz0, QUAY_Y), n, ROCK);
      B.face(P(x0, z0, WATER_Y - 1), P(x1, z0, WATER_Y - 1), P(x1, z0, QUAY_Y), P(x0, z0, QUAY_Y), [0, 0, -1], ROCK);
      rail(x0, z0, x0 + 0.5, qz0);
      rail(x1 - 0.5, z0, x1, qz0);
      rail(x0, z0, x1, z0 + 0.5);
    }
    // the sea, out to the horizon
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 3000).rotateX(-Math.PI / 2).translate(tx, WATER_Y, qz0 - 1500 + 0.01),
      new THREE.MeshLambertMaterial({ color: 0x2f6f9a }),
    );
    water.receiveShadow = true;
    this.group.add(water);

    // ---------- buildings and the yard ----------
    const r = mulberry32(404);
    const ROOF = C(0x7b8088), DOOR = C(0x3b3f46);
    // warehouses along the back, either side of the road down from the tunnel
    const sheds = [[-185, -122, 0x9fb7c9], [-106, -42, 0xc96f4a], [42, 106, 0x8fa39a], [122, 185, 0xd8d2c4]];
    for (const [a, b, hex] of sheds) {
      const x0 = tx + a, x1 = tx + b, z0 = zH - 72, z1 = zH - 24, h = 12 + r() * 4;
      B.box(x0, QUAY_Y - 0.5, z0, x1, QUAY_Y + h, z1, { color: C(hex) });
      B.flat(x0 - 0.3, z0 - 0.3, x1 + 0.3, z1 + 0.3, QUAY_Y + h + 0.02, ROOF);
      // roller doors on the side facing the water
      for (let k = 0; k < 3; k++) {
        const dx = x0 + ((x1 - x0) * (k + 0.5)) / 3;
        B.face(P(dx - 3.2, z0 - 0.05, QUAY_Y), P(dx + 3.2, z0 - 0.05, QUAY_Y), P(dx + 3.2, z0 - 0.05, QUAY_Y + 5.5), P(dx - 3.2, z0 - 0.05, QUAY_Y + 5.5), [0, 0, -1], DOOR);
      }
      wall(x0, z0, x1, z1);
    }
    // the container yard: blocks of stacks two long by three wide, a few missing, with lanes between
    const conts = [];
    const BL = 2 * CONT.L + 0.2, BW = 3 * CONT.W + 0.2;
    for (const side of [-1, 1]) {
      for (let bx = 0; bx < 4; bx++) {
        for (let bz = 0; bz < 4; bz++) {
          if (r() < 0.15) continue;
          const x0 = side < 0 ? tx - 30 - (bx + 1) * (BL + 8) + 8 : tx + 30 + bx * (BL + 8);
          const z0 = zH - 100 - bz * (BW + 9) - BW;
          let top = 0;
          for (let a = 0; a < 2; a++) {
            for (let c = 0; c < 3; c++) {
              const n = 1 + Math.floor(r() * 3);
              top = Math.max(top, n);
              for (let k = 0; k < n; k++) {
                conts.push({ x: x0 + a * (CONT.L + 0.2) + CONT.L / 2, z: z0 + c * CONT.W + CONT.W / 2, y: QUAY_Y + k * CONT.H, color: CONT_COLORS[Math.floor(r() * CONT_COLORS.length)] });
              }
            }
          }
          wall(x0, z0, x0 + BL, z0 + BW);
        }
      }
    }
    const contGeo = new THREE.BoxGeometry(CONT.L, CONT.H - 0.04, CONT.W).translate(0, CONT.H / 2, 0);
    const contMesh = new THREE.InstancedMesh(contGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), conts.length);
    const mtx = new THREE.Matrix4(), col = new THREE.Color();
    conts.forEach((c, k) => {
      contMesh.setMatrixAt(k, mtx.makeTranslation(c.x, c.y, c.z));
      contMesh.setColorAt(k, col.setHex(c.color));
    });
    contMesh.castShadow = contMesh.receiveShadow = true;
    contMesh.computeBoundingSphere();
    this.group.add(contMesh);

    // gantry cranes at the water's edge, straddling the apron
    const CRANE = C(0xe8742a);
    for (const cx of [tx - 58, tx + 58]) {
      const z0 = qz0 + 2, z1 = qz0 + 18, top = QUAY_Y + 28;
      for (const lx of [cx - 9, cx + 8]) {
        for (const lz of [z0, z1 - 1.2]) {
          B.box(lx, QUAY_Y, lz, lx + 1.2, top, lz + 1.2, { color: CRANE });
          wall(lx, lz, lx + 1.2, lz + 1.2, QUAY_Y - 1, top, 'lamp');
        }
        B.box(lx, top, z0, lx + 1.2, top + 1.5, z1, { color: CRANE }); // the beams along each side
      }
      B.box(cx - 9, top + 1.5, z0, cx + 9.2, top + 3, z1, { color: CRANE }); // the deck across the top
      B.box(cx - 2, top + 3, qz0 - 42, cx + 2, top + 5, z1 + 10, { color: CRANE }); // the boom, out over the water
      B.box(cx - 2.5, top - 3, z0 + 2, cx + 2.5, top + 1.5, z0 + 7, { color: C(0xf2f2ee) }); // the cab
    }

    // a lighthouse on the end of the long pier
    const lp = PIERS.find((p) => p.light), lx = tx + lp.x, lz = qz0 - lp.len + 7;
    this.pierEnd = { x: lx, z: lz };
    for (let k = 0; k < 6; k++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(2.6 - k * 0.2, 2.8 - k * 0.2, 3, 16).translate(lx, QUAY_Y + 1.5 + k * 3, lz), new THREE.MeshLambertMaterial({ color: k % 2 ? 0xf2f2ee : 0xd8332a }));
      seg.castShadow = true;
      this.group.add(seg);
    }
    const lampMat = new THREE.MeshLambertMaterial({ color: 0xfff6d8, emissive: 0x332a10 });
    addLamp(lampMat, 0xffe7a8);
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.2, 12).translate(lx, QUAY_Y + 19.1, lz), lampMat);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.8, 12).translate(lx, QUAY_Y + 21.1, lz), new THREE.MeshLambertMaterial({ color: 0x23262e }));
    this.group.add(lantern, cap);
    wall(lx - 2.8, lz - 2.8, lx + 2.8, lz + 2.8);

    // a ship tied up between the middle and east piers
    const HULL = C(0x2b2f36), HULL2 = C(0xb03a2e), BRIDGE = C(0xf2f2ee);
    const sx0 = tx + PIER_HW + 4, sx1 = sx0 + 18, sz0 = qz0 - 128, sz1 = qz0 - 26;
    B.box(sx0, WATER_Y - 3, sz0, sx1, QUAY_Y + 1, sz1, { color: HULL });
    B.box(sx0 - 0.05, WATER_Y - 0.4, sz0 - 0.05, sx1 + 0.05, WATER_Y + 1.2, sz1 + 0.05, { color: HULL2, top: false }); // the boot top at the waterline
    B.box(sx0 + 1, QUAY_Y + 1, sz1 - 18, sx1 - 1, QUAY_Y + 13, sz1 - 6, { color: BRIDGE }); // the bridge, at the stern
    B.box(sx0 + 6, QUAY_Y + 13, sz1 - 15, sx1 - 6, QUAY_Y + 18, sz1 - 10, { color: HULL2 }); // the funnel
    for (let z = sz0 + 8; z < sz1 - 24; z += CONT.L + 0.6) {
      for (let k = 0; k < 2 + Math.floor(r() * 2); k++) {
        const c = C(CONT_COLORS[Math.floor(r() * CONT_COLORS.length)]);
        B.box(sx0 + 1.5, QUAY_Y + 1 + k * CONT.H, z, sx1 - 1.5, QUAY_Y + 1 + (k + 1) * CONT.H - 0.05, z + CONT.L, { color: c });
      }
    }

    // floodlights round the yard (clear of the road along it, HARBOR_ROAD_Z: 86 from the cliff)
    const poles = [[-150, -97], [-60, -99], [60, -99], [150, -99], [-150, -170], [0, -175], [150, -170], [-30, -40], [30, -40]];
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(headMat, 0xffe7a8);
    for (const [px, pz] of poles) {
      const x = tx + px, z = zH + pz;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 18, 8).translate(x, QUAY_Y + 9, z), poleMat);
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 1.2).translate(x, QUAY_Y + 18, z), headMat);
      pole.castShadow = true;
      this.group.add(pole, head);
      wall(x - 0.3, z - 0.3, x + 0.3, z + 0.3, QUAY_Y - 1, QUAY_Y + 18, 'lamp');
    }

    // trees along the top of the embankment
    const trees = [];
    for (let k = 0; k < 46; k++) {
      const onBank = k < 26;
      const x = onBank ? tx - HX + r() * 2 * HX : (k % 2 ? tx - HX - 50 : tx + HX + 10) + r() * 40;
      const z = onBank ? zH + 8 + r() * (zWall - zH - 12) : qz0 - 240 + r() * (zH - qz0 + 230);
      const s = 1 + r() * 0.6;
      if (Math.abs(x - tx) > HX - 1 && Math.abs(z - HARBOR_ROAD_Z) < CUT_HW + 4) continue; // (not in either cut)
      trees.push([x, z, s]);
    }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.26, 2.6, 6).translate(0, 1.3, 0), new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), trees.length);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2, 0).translate(0, 4, 0), new THREE.MeshLambertMaterial({ color: 0x4f8f45, flatShading: true }), trees.length);
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    trees.forEach(([x, z, s], k) => {
      mtx.compose(pos.set(x, PY, z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28), sc.setScalar(s));
      trunk.setMatrixAt(k, mtx);
      crown.setMatrixAt(k, mtx);
    });
    for (const im of [trunk, crown]) {
      im.castShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }

    // ---------- paint: the tunnel road's lines, carried on down to the water ----------
    const WHITE = C(0xf2f2ee), YELLOW = C(0xf2c230);
    const lift = 0.04;
    let PM = TM;
    const stripe = (u0, u1, za, zb, c) => {
      const ha = roadH(za) + lift, hb = roadH(zb) + lift;
      PM.face(P(tx + u0, za, ha), P(tx + u1, za, ha), P(tx + u1, zb, hb), P(tx + u0, zb, hb), UP, c);
    };
    const lineEnd = qz0 + 16;
    const runs = [[zEnd - 1, zWall], [zWall, zH], [zH, lineEnd]];
    for (const [za, zb] of runs) {
      PM = za > zH ? TM : M;
      stripe(-0.3, -0.12, za, zb, YELLOW);
      stripe(0.12, 0.3, za, zb, YELLOW);
      stripe(-2 * LANE_W - 0.15, -2 * LANE_W, za, zb, WHITE);
      stripe(2 * LANE_W, 2 * LANE_W + 0.15, za, zb, WHITE);
      for (let z = za - 2; z > zb + 3; z -= 6) {
        for (const l of [-LANE_W, LANE_W]) stripe(l - 0.08, l + 0.08, z, z - 3, WHITE);
      }
    }
    // a dashed line along the waterfront road
    for (let x = tx - HX + 6; x < tx + HX - 6; x += 6) M.flat(x, qz0 + 21.9, x + 3, qz0 + 22.1, QUAY_Y + lift, WHITE);

    // ---------- meshes ----------
    const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const groundMat = worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.34);
    const paintMat = worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.6);
    const meshes = (group, solidB, groundB, paintB) => {
      const solid = new THREE.Mesh(solidB.geometry(), solidMat);
      solid.castShadow = solid.receiveShadow = true;
      const ground = new THREE.Mesh(groundB.geometry(), groundMat);
      ground.receiveShadow = true;
      const paint = new THREE.Mesh(paintB.geometry(), paintMat);
      paint.receiveShadow = true;
      group.add(solid, ground, paint);
    };
    meshes(this.group, B, S, M);
    meshes(this.tunnel, TB, TS, TM);
    this.tunnel.add(new THREE.Mesh(G.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true })));

    // for the minimap
    this.map = { tx, zEnd, zH, qz0, sheds: sheds.map(([a, b]) => [tx + a, zH - 72, tx + b, zH - 24]), conts, gaps };
    city.landmarks.push({ kind: 'harbor', x: lx, z: lz + 14 });
  }

  // show the harbor when you're near enough to see it
  update(player) {
    // (and from the highway down the coast, where you can see it across the fields)
    this.group.visible = player.z < -HALF + 20 || player.x > LIMIT;
  }

  // the minimap: tx(x), tz(z) map world to screen, k is pixels per metre
  drawMap(ctx, tx, tz, k) {
    const m = this.map;
    const rect = (x0, z0, x1, z1) => ctx.fillRect(tx(x1), tz(z1), (x1 - x0) * k, (z1 - z0) * k);
    ctx.fillStyle = '#4a86b8';
    rect(m.tx - 2000, m.qz0 - 3000, m.tx + 2000, m.qz0);
    ctx.fillStyle = '#7cbf5e';
    rect(m.tx - HX - 60, m.qz0 - 260, m.tx + HX + 60, m.zH + 40);
    ctx.fillStyle = '#4a86b8';
    rect(m.tx - HX, m.qz0 - 260, m.tx + HX, m.qz0); // (the bay, between the headlands)
    ctx.fillStyle = '#9a9ea6';
    rect(m.tx - HX, m.qz0, m.tx + HX, m.zH);
    for (const p of PIERS) rect(m.tx + p.x - PIER_HW, m.qz0 - p.len, m.tx + p.x + PIER_HW, m.qz0);
    if (m.ferry) {
      ctx.fillStyle = '#eef0f2';
      rect(...m.ferry); // (stunts.js)
    }
    ctx.fillStyle = '#5b5f68';
    rect(m.tx - ROAD_W / 2, m.qz0 + 14, m.tx + ROAD_W / 2, m.zEnd);
    ctx.fillStyle = '#6e737c';
    for (const s of m.sheds) rect(...s);
    ctx.fillStyle = '#b5651d';
    for (const c of m.conts) rect(c.x - CONT.L / 2, c.z - CONT.W / 2, c.x + CONT.L / 2, c.z + CONT.W / 2);
  }
}

// a lit sign: white text on dark blue, on a canvas
export function signMesh(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const x = c.getContext('2d');
  const draw = () => {
    x.fillStyle = '#1f3f73';
    x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = '#f2f2ee';
    x.lineWidth = 6;
    x.strokeRect(8, 8, c.width - 16, c.height - 16);
    x.fillStyle = '#ffffff';
    x.font = 'bold 56px Fredoka, system-ui, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, c.width / 2, c.height / 2 + 3);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  document.fonts?.load('bold 56px Fredoka').then(() => {
    draw();
    tex.needsUpdate = true;
  });
  const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x000000, emissiveMap: tex });
  addLamp(mat, 0xffffff);
  return new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), mat);
}
