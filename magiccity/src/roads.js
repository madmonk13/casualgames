// The street network of downtown Pittsburgh (mapdata.js, made from OpenStreetMap by
// tools/build_map.py): intersections (NODES) and the streets between them (EDGES), each a
// polyline with a number of lanes each way. Everything that needs the streets goes through here:
// the city's paint and furniture, traffic's lanes and turns, the lights, the police's routes, the
// relay's checkpoints and the circuits.

import { MAP } from './mapdata.js';

export const LANE_W = 3.3; // lane width (as in build_map.py)
export const PARK_W = 1.6; // the parking strip or shoulder each side
export const KIND = { street: 0, alley: 1 };

export const NAMES = MAP.names;

// ---------- nodes and edges ----------
// node: { id, x, z, ends: [{ e, end: 0 (the edge starts here) | 1 (it ends here) }], signal }
// edge: { id, a, b, f (lanes a->b), r (lanes b->a), kind, name, hw (half width kerb to kerb),
//         pts: [{ x, z, s }] from a to b, len, clear: [at a, at b] (where its lanes stop short of the node) }
export const NODES = [];
export const EDGES = [];
for (let i = 0; i < MAP.nodes.length; i += 2) NODES.push({ id: i / 2, x: MAP.nodes[i], z: MAP.nodes[i + 1], ends: [] });
MAP.edges.forEach(([a, b, f, r, kind, name, hw, flat], id) => {
  const pts = [];
  let s = 0;
  for (let i = 0; i < flat.length; i += 2) {
    const x = flat[i], z = flat[i + 1];
    if (pts.length) s += Math.hypot(x - pts[pts.length - 1].x, z - pts[pts.length - 1].z);
    pts.push({ x, z, s });
  }
  const e = { id, a, b, f, r, kind, name: NAMES[name], hw, pts, len: s, clear: [0, 0] };
  EDGES.push(e);
  NODES[a].ends.push({ e, end: 0 });
  NODES[b].ends.push({ e, end: 1 });
});

// heading of edge e where it leaves node n (end 0: from a, along it; end 1: from b, back along it)
export function leaving(e, end) {
  const p = e.pts;
  const [a, b] = end === 0 ? [p[0], p[Math.min(1, p.length - 1)]] : [p[p.length - 1], p[Math.max(0, p.length - 2)]];
  // (look a little way along, past any kink right at the node)
  const far = end === 0 ? at(e, Math.min(e.len, 12)) : at(e, Math.max(0, e.len - 12));
  const dx = far.x - a.x, dz = far.z - a.z, l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l, b };
}

// How far back from each node an edge's lanes stop: clear of the other streets' kerbs there, so
// the stop line sits just outside the crossing. (Streets meeting at a slant need more room.)
for (const n of NODES) {
  const legs = n.ends.map(({ e, end }) => ({ e, end, d: leaving(e, end) }));
  for (const L of legs) {
    let need = legs.length === 1 ? 4 : 0;
    for (const M of legs) {
      if (M === L) continue;
      const cos = L.d.x * M.d.x + L.d.z * M.d.z, sin = Math.abs(L.d.x * M.d.z - L.d.z * M.d.x);
      if (sin < 0.26) continue; // carrying straight on: no crossing to clear
      need = Math.max(need, Math.min(32, (M.e.hw + L.e.hw * Math.abs(cos)) / sin + 1.5));
    }
    L.e.clear[L.end] = need;
  }
}
// short edges between close nodes: share what length there is
for (const e of EDGES) {
  const room = e.len - 4;
  if (e.clear[0] + e.clear[1] > room) {
    const k = Math.max(0, room) / (e.clear[0] + e.clear[1]);
    e.clear[0] *= k;
    e.clear[1] *= k;
  }
}
// the intersections with lights: three or more streets (alleys don't count)
for (const n of NODES) n.signal = n.ends.filter(({ e }) => e.kind === KIND.street).length >= 3;

// ---------- along an edge ----------
// the point and heading at distance s from a (clamped), into out = { x, z, fx, fz }
export function at(e, s, out = { x: 0, z: 0, fx: 0, fz: 1 }) {
  const p = e.pts;
  s = Math.max(0, Math.min(e.len, s));
  let i = 1;
  while (i < p.length - 1 && p[i].s < s) i++;
  const A = p[i - 1], B = p[i], L = B.s - A.s || 1e-6, u = (s - A.s) / L;
  out.x = A.x + (B.x - A.x) * u;
  out.z = A.z + (B.z - A.z) * u;
  out.fx = (B.x - A.x) / L;
  out.fz = (B.z - A.z) / L;
  return out;
}

// lanes heading away from a (dir 1) or toward it (dir -1)
export const lanes = (e, dir) => (dir > 0 ? e.f : e.r);
// how far to the right of the way of travel lane k (0: the leftmost) runs from the centre line
export function laneOffset(e, dir, k) {
  const n = lanes(e, dir);
  if (e.f && e.r) return (k + 0.5) * LANE_W; // two-way: our half is to the right of the middle
  return (k - (n - 1) / 2) * LANE_W; // one-way: spread across the middle
}

// The nearest point on any street to (x, z): { e, s, d (distance from the centre line), x, z,
// side (+1: to the right of a->b) }. Uses a grid of cells, built on first use.
const CELL = 40;
let grid = null;
function buildGrid() {
  grid = new Map();
  for (const e of EDGES) {
    for (let i = 0; i < e.pts.length - 1; i++) {
      const A = e.pts[i], B = e.pts[i + 1];
      const x0 = Math.min(A.x, B.x) - 30, x1 = Math.max(A.x, B.x) + 30, z0 = Math.min(A.z, B.z) - 30, z1 = Math.max(A.z, B.z) + 30;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const k = cx * 10007 + cz;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push([e, i]);
        }
      }
    }
  }
}
export function nearestRoad(x, z, filter = null) {
  if (!grid) buildGrid();
  const list = grid.get(Math.floor(x / CELL) * 10007 + Math.floor(z / CELL));
  let best = null;
  const scan = (pairs) => {
    for (const [e, i] of pairs) {
      if (filter && !filter(e)) continue;
      const A = e.pts[i], B = e.pts[i + 1], dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
      const qx = A.x + dx * t, qz = A.z + dz * t, d = Math.hypot(x - qx, z - qz);
      if (!best || d < best.d) {
        const L = Math.sqrt(L2);
        best = { e, s: A.s + t * L, d, x: qx, z: qz, side: Math.sign((x - A.x) * -dz / L + (z - A.z) * dx / L) || 1 };
      }
    }
  };
  if (list) scan(list);
  if (!best) for (const e of EDGES) scan(e.pts.slice(0, -1).map((_, i) => [e, i]));
  return best;
}

// is (x, z) on a street's carriageway (within its kerbs, roughly: the corners are rounder)?
export function onStreet(x, z) {
  const n = nearestRoad(x, z);
  return !!n && n.d < n.e.hw;
}

// ---------- routes ----------
// The shortest way by road from node a to node b (alleys allowed or not), as a list of steps
// { e, dir } (dir 1: a->b along the edge). Dijkstra over the few hundred nodes is quick.
export function route(a, b, { alleys = true, oneWay = false } = {}) {
  if (a === b) return [];
  const dist = new Float64Array(NODES.length).fill(Infinity), prev = new Array(NODES.length).fill(null), done = new Uint8Array(NODES.length);
  dist[a] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < NODES.length; i++) if (!done[i] && dist[i] < best) [u, best] = [i, dist[i]];
    if (u < 0 || u === b) break;
    done[u] = 1;
    for (const { e, end } of NODES[u].ends) {
      if (!alleys && e.kind === KIND.alley) continue;
      const dir = end === 0 ? 1 : -1;
      if (oneWay && !lanes(e, dir)) continue;
      const v = end === 0 ? e.b : e.a, d = best + e.len;
      if (d < dist[v]) {
        dist[v] = d;
        prev[v] = { e, dir, from: u };
      }
    }
  }
  if (!prev[b]) return null;
  const steps = [];
  for (let v = b; v !== a; v = prev[v].from) steps.unshift({ e: prev[v].e, dir: prev[v].dir });
  return steps;
}

// all the nodes' road distances from node a (for picking places a certain way off)
export function distances(a, { alleys = true } = {}) {
  const dist = new Float64Array(NODES.length).fill(Infinity), done = new Uint8Array(NODES.length);
  dist[a] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < NODES.length; i++) if (!done[i] && dist[i] < best) [u, best] = [i, dist[i]];
    if (u < 0) break;
    done[u] = 1;
    for (const { e, end } of NODES[u].ends) {
      if (!alleys && e.kind === KIND.alley) continue;
      const v = end === 0 ? e.b : e.a;
      if (best + e.len < dist[v]) dist[v] = best + e.len;
    }
  }
  return dist;
}

// the node nearest (x, z) along the street it's on: whichever end of that edge is closer by road
export function nodeNear(x, z, filter = null) {
  const n = nearestRoad(x, z, filter);
  if (!n) return 0;
  return n.s < n.e.len / 2 ? n.e.a : n.e.b;
}

// a route's steps as a polyline of { x, z } (the centre lines, joined at the nodes)
export function routeLine(steps, from = null) {
  const out = from ? [{ x: from.x, z: from.z }] : [];
  for (const { e, dir } of steps) {
    const pts = dir > 0 ? e.pts : [...e.pts].reverse();
    for (const p of pts) {
      const q = out[out.length - 1];
      if (!q || Math.hypot(q.x - p.x, q.z - p.z) > 0.5) out.push({ x: p.x, z: p.z });
    }
  }
  return out;
}

// the edge between nodes a and b, if there is one
export function edgeBetween(a, b) {
  for (const { e } of NODES[a].ends) if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e;
  return null;
}
