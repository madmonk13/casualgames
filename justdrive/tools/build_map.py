"""Builds src/mapdata.js, the map of downtown Pittsburgh, from OpenStreetMap data.

    python3 tools/build_map.py tools/osm/downtown.json tools/osm/wide.json [preview.png]

downtown.json and wide.json are Overpass API answers (the queries are in tools/osm/README.md).
OpenStreetMap data is (c) OpenStreetMap contributors, under the ODbL; so is what this makes.

What it does:
- the three rivers, from the water relations, clipped to the view
- each street in STREETS as one centre line (a dual carriageway's two halves averaged), cut at
  the edge of the play area, then joined into a graph: a node wherever two cross or one ends on
  another, and an edge for each piece between nodes
- the city blocks: the faces of that graph, each shrunk back from the kerbs (the sidewalk's edge)
- the buildings: footprints and heights (from height, building:levels, or a guess from size),
  pushed back off the road where they overhang it, each split into convex pieces to collide with
- scenery outside the play area: the buildings across the rivers and past the Crosstown
"""
import json
import math
import os
import sys
from collections import defaultdict

from osmlib import proj, stitch, area, inside, clip, dp, seg_dist, poly_dist, seg_x, length, resample, convex_pieces, centroid

LANE = 3.3  # lane width
PARK = 1.6  # parking strip or shoulder each side of a street
# The play area: everything inside this outline that isn't river. Its edges run down the middle
# of the rivers; on the east it runs just past Grant Street, then north of Liberty Avenue and east of
# 10th Street to the Allegheny. (x is west: see osmlib.proj)
AREA = [
    (1080, 180), (950, 335), (0, 590), (-490, 780), (-628, 370), (-769, 387),
    (-209, -690), (0, -580), (500, -290), (1000, 20),
]
VIEW = [(-2300, -1900), (2300, -1900), (2300, 1900), (-2300, 1900)]

# name: (lanes along the way the OSM line runs, lanes against it, kind). Alleys get no traffic.
STREETS = {
    'Fort Duquesne Boulevard': (2, 2, 'street'),
    'Penn Avenue': (2, 0, 'street'),
    'Liberty Avenue': (2, 2, 'street'),
    'Fort Pitt Boulevard': (3, 0, 'street'),
    'First Avenue': (1, 1, 'street'),
    'Boulevard of the Allies': (2, 2, 'street'),
    'Third Avenue': (2, 0, 'street'),
    'Fourth Avenue': (2, 0, 'street'),
    'Forbes Avenue': (1, 1, 'street'),
    'Fifth Avenue': (2, 0, 'street'),
    'Oliver Avenue': (1, 1, 'street'),
    'Sixth Avenue': (2, 0, 'street'),
    '7th Avenue': (2, 2, 'street'),
    'Stanwix Street': (2, 2, 'street'),
    'Market Street': (1, 0, 'street'),
    'Wood Street': (2, 0, 'street'),
    'Smithfield Street': (2, 0, 'street'),
    'William Penn Place': (1, 1, 'street'),
    'Grant Street': (2, 2, 'street'),
    'Ross Street': (1, 1, 'street'),
    '6th Street': (1, 1, 'street'),
    '7th Street': (1, 1, 'street'),
    '9th Street': (1, 1, 'street'),
    '10th Street': (1, 1, 'street'),
    '11th Street': (2, 2, 'street'),
    'Commonwealth Place': (2, 2, 'street'),
    'Second Avenue': (1, 1, 'street'),
    'Court Place': (1, 0, 'street'),
    'Diamond Street': (1, 0, 'street'),
    'Centre Avenue': (1, 1, 'street'),
    'Cherry Way': (1, 0, 'alley'),
    'Strawberry Way': (1, 0, 'alley'),
    'Exchange Way': (1, 0, 'alley'),
    'Montour Way': (1, 0, 'alley'),
    'Garland Way': (1, 0, 'alley'),
    # the rest of the Triangle's alleys and lanes, so no block's a slab of bare concrete
    'Garrison Place': (1, 0, 'alley'),
    'French Street': (1, 0, 'alley'),
    'Delray Street': (1, 0, 'alley'),
    'Barkers Place': (1, 0, 'alley'),
    'Cecil Way': (1, 0, 'alley'),
    'Chancery Way': (1, 0, 'alley'),
    'Maddock Place': (1, 0, 'alley'),
    'Scott Place': (1, 0, 'alley'),
    'Tito Way': (1, 0, 'alley'),
    'Scrip Way': (1, 0, 'alley'),
    'McCrea Way': (1, 0, 'alley'),
    'Coffey Way': (1, 0, 'alley'),
    'McMasters Way': (1, 0, 'alley'),
    'Graeme Street': (1, 0, 'alley'),
    'Charette Way': (1, 0, 'alley'),
    'Lemon Way': (1, 0, 'alley'),
    # the lower road along the Allegheny, under the Boulevard
    '10th Street Bypass': (1, 1, 'street'),
}
ROAD_CLASSES = {'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'pedestrian', 'primary_link', 'secondary_link', 'tertiary_link'}


def load(path):
    return json.load(open(path))['elements']


def in_area(p):
    return inside(p, AREA)


# ---------- water ----------
def rivers(els):
    outer = []
    for e in els:
        if e['type'] == 'relation' and e['id'] in (2097217, 7937544, 1080):
            outer += [[proj(n) for n in m['geometry']] for m in e['members'] if m['role'] == 'outer' and 'geometry' in m]
    out = []
    for r in stitch(outer):
        if area(r) < 0:
            r = r[::-1]
        c = clip(r, VIEW)
        if len(c) > 2:
            out.append(dp(c, 1.5, True))
    return out


def in_water(p, water):
    return any(inside(p, w) for w in water)


# ---------- street centre lines ----------
def street_ways(els, name):
    ways = []
    for e in els:
        t = e.get('tags', {})
        if t.get('name') != name or t.get('highway') not in ROAD_CLASSES or 'geometry' not in e:
            continue
        if t.get('bridge') == 'yes' or (t.get('layer') not in (None, '0') and t.get('tunnel') is None):
            continue
        ways.append([proj(n) for n in e['geometry']])
    return ways


def unit(a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz) or 1e-9
    return dx / L, dz / L


def chain(ways):
    """the longest run of ways joined end to end without doubling back"""
    key = lambda p: (round(p[0], 1), round(p[1], 1))
    ends = defaultdict(list)
    for i, w in enumerate(ways):
        ends[key(w[0])].append((i, False))
        ends[key(w[-1])].append((i, True))
    best = (0, [])

    def walk(path, pts, used):
        nonlocal best
        L = length(pts)
        if L > best[0]:
            best = (L, pts)
        d0 = unit(pts[-2], pts[-1])
        for i, rev in ends[key(pts[-1])]:
            if i in used:
                continue
            w = ways[i][::-1] if rev else ways[i]
            d1 = unit(w[0], w[1])
            if d0[0] * d1[0] + d0[1] * d1[1] < 0.5:
                continue
            walk(path + [i], pts + w[1:], used | {i})

    for i, w in enumerate(ways):
        for ww in (w, w[::-1]):
            walk([i], ww, {i})
    return best[1]


def centreline(ways):
    """Down the middle of the street. Along a reference run of ways, every few metres, the other
    ways' points beside it: where they're well off to one side it's a dual carriageway, and the
    centre is halfway between the two halves."""
    ref = resample(chain(ways), 4)
    pts = [p for w in ways for p in resample(w, 3)]
    offs = []
    for i, p in enumerate(ref):
        a, b = ref[max(0, i - 1)], ref[min(len(ref) - 1, i + 1)]
        fx, fz = unit(a, b)
        nx, nz = -fz, fx
        side = []
        for q in pts:
            dx, dz = q[0] - p[0], q[1] - p[1]
            along = dx * fx + dz * fz
            if abs(along) > 3:
                continue
            o = dx * nx + dz * nz
            if 5 < abs(o) < 30:
                side.append(o)
        offs.append(sum(side) / len(side) / 2 if len(side) >= 1 else 0)
    # smooth the offsets so the line doesn't kink where a median starts
    sm = []
    for i in range(len(offs)):
        w = offs[max(0, i - 3): i + 4]
        sm.append(sum(w) / len(w))
    out = []
    for i, p in enumerate(ref):
        a, b = ref[max(0, i - 1)], ref[min(len(ref) - 1, i + 1)]
        fx, fz = unit(a, b)
        out.append((p[0] - fz * sm[i], p[1] + fx * sm[i]))
    return dp(out, 0.8)


def clip_line(line, keep):
    """the runs of a polyline where keep(p) holds (split at the crossings, found by bisection)"""
    runs, cur = [], []
    fine = resample(line, 2)
    for p in fine:
        if keep(p):
            cur.append(p)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    return [dp(r, 0.6) for r in runs if length(r) > 15]


# ---------- the street graph ----------
NODE_MERGE = 9  # crossings closer than this are one intersection
SNAP = 20  # a street ending this close to another is extended to meet it


def build_graph(lines):
    """nodes [(x, z)] and edges [{a, b, pts, name, kind, f, r}] (f/r: lanes a->b, b->a)"""
    names = list(lines)
    # every crossing, as (line, distance along it) pairs
    cuts = defaultdict(list)  # line -> [(s, point)]
    pts_all = []

    def at_s(line, i, t):
        s = length(line[: i + 1]) + t * math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1])
        return s

    for ai in range(len(names)):
        A = lines[names[ai]]
        for bi in range(ai + 1, len(names)):
            B = lines[names[bi]]
            for i in range(len(A) - 1):
                for j in range(len(B) - 1):
                    x = seg_x(A[i], A[i + 1], B[j], B[j + 1])
                    if x:
                        t, u, p = x
                        cuts[names[ai]].append((at_s(A, i, t), p))
                        cuts[names[bi]].append((at_s(B, j, u), p))
                        pts_all.append(p)
    # ends near another street: extend to meet it
    for n in names:
        L = lines[n]
        for end in (0, -1):
            p = L[end]
            if any(abs(s - (0 if end == 0 else length(L))) < NODE_MERGE for s, _ in cuts[n]):
                continue
            best = None
            for m in names:
                if m == n:
                    continue
                d, t, q, i = poly_dist(p, lines[m])
                if d < SNAP and (best is None or d < best[0]):
                    best = (d, m, q, i, t)
            if best:
                d, m, q, i, t = best
                if end == 0:
                    L.insert(0, q)
                else:
                    L.append(q)
                M = lines[m]
                cuts[m].append((at_s(M, i, t), q))
                cuts[n].append((0 if end == 0 else length(L), q))
                pts_all.append(q)
    # cluster the crossings into nodes
    nodes = []
    for p in pts_all:
        for k, (q, c) in enumerate(nodes):
            if math.hypot(p[0] - q[0] / c, p[1] - q[1] / c) < NODE_MERGE:
                nodes[k] = ((q[0] + p[0], q[1] + p[1]), c + 1)
                break
        else:
            nodes.append(((p[0], p[1]), 1))
    nodes = [(q[0] / c, q[1] / c) for q, c in nodes]

    def node_of(p):
        best = min(range(len(nodes)), key=lambda k: math.hypot(nodes[k][0] - p[0], nodes[k][1] - p[1]))
        return best if math.hypot(nodes[best][0] - p[0], nodes[best][1] - p[1]) < NODE_MERGE + 2 else None

    edges = []
    for n in names:
        L = lines[n]
        base = n.split('#')[0]
        f, r, kind = STREETS[base]
        stops = sorted({round(s, 2): (s, p) for s, p in cuts[n]}.values())
        # split the line at each stop; the ends of the line are dead ends unless they're stops
        total = length(L)
        marks = [(0.0, L[0], None)] + [(s, p, node_of(p)) for s, p in stops] + [(total, L[-1], None)]
        fine = resample(L, 1.0)
        acc = [0.0]
        for i in range(1, len(fine)):
            acc.append(acc[-1] + math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]))
        # dead-end nodes for line ends that aren't at a crossing
        for k in (0, -1):
            s, p, nd = marks[k]
            if nd is None:
                near = [m for m in marks[1:-1] if abs(m[0] - s) < NODE_MERGE]
                if near:
                    marks[k] = None
                else:
                    nodes.append(p)
                    marks[k] = (s, p, len(nodes) - 1)
        marks = [m for m in marks if m is not None and m[2] is not None]
        marks.sort(key=lambda m: m[0])
        for (s0, p0, n0), (s1, p1, n1) in zip(marks, marks[1:]):
            if n0 == n1 or s1 - s0 < 1:
                continue
            mid = [fine[i] for i in range(len(fine)) if s0 + 2 < acc[i] < s1 - 2]
            pts = [nodes[n0]] + dp(mid, 0.6) + [nodes[n1]] if mid else [nodes[n0], nodes[n1]]
            edges.append({'a': n0, 'b': n1, 'pts': pts, 'name': base, 'kind': kind, 'f': f, 'r': r})
    # drop duplicate edges (two lines between the same pair of nodes) and unused nodes
    seen, out = set(), []
    for e in edges:
        k = (min(e['a'], e['b']), max(e['a'], e['b']), e['name'])
        if k in seen:
            continue
        seen.add(k)
        out.append(e)
    used = sorted({e['a'] for e in out} | {e['b'] for e in out})
    remap = {o: i for i, o in enumerate(used)}
    nodes = [nodes[o] for o in used]
    for e in out:
        e['a'], e['b'] = remap[e['a']], remap[e['b']]
    return nodes, out


def half_width(e):
    if e['kind'] == 'alley':
        return 3.2
    return (e['f'] + e['r']) * LANE / 2 + PARK




# ---------- blocks: what's left of the land once the streets are cut out ----------
RES = 0.5  # metres per pixel
FILLET = 4.5  # kerb radius at corners
SMOOTH = 4  # pixels each side averaged along a traced kerb


def raster(water, nodes, edges):
    import numpy as np
    from PIL import Image, ImageDraw
    xs = [p[0] for p in AREA]
    zs = [p[1] for p in AREA]
    X0, Z1 = min(xs) - 5, max(zs) + 5
    W, H = int((max(xs) + 5 - X0) / RES), int((Z1 - min(zs) + 5) / RES)
    px = lambda p: ((p[0] - X0) / RES, (Z1 - p[1]) / RES)
    land = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(land)
    g.polygon([px(p) for p in AREA], fill=255)
    for w in water:
        g.polygon([px(p) for p in w], fill=0)
    road = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(road)
    for e in edges:
        w = (half_width(e) + FILLET) * 2 / RES
        g.line([px(p) for p in e['pts']], fill=255, width=int(round(w)), joint='curve')
        for p in (e['pts'][0], e['pts'][-1]):
            r = w / 2
            q = px(p)
            g.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=255)
    R = np.array(road) > 0
    # erode by the fillet radius (alternating cross and box steps: about round)
    k = int(round(FILLET / RES))
    for i in range(k):
        S = R.copy()
        S[1:, :] &= R[:-1, :]
        S[:-1, :] &= R[1:, :]
        S[:, 1:] &= R[:, :-1]
        S[:, :-1] &= R[:, 1:]
        if i % 2:
            S[1:, 1:] &= R[:-1, :-1]
            S[:-1, :-1] &= R[1:, 1:]
            S[1:, :-1] &= R[:-1, 1:]
            S[:-1, 1:] &= R[1:, :-1]
        R = S
    L = np.array(land) > 0
    blocks = L & ~R
    return blocks, L, (X0, Z1, W, H)


def trace(mask, frame, min_area=20):
    """outer contours of the mask's pieces, as polygons in metres (counter-clockwise)"""
    import numpy as np
    from PIL import Image, ImageDraw
    X0, Z1, W, H = frame
    done = Image.new('L', (W, H), 0)
    m = mask.copy()
    polys = []
    dirs = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]  # (x, y) clockwise on screen
    while True:
        live = m & ~(np.array(done) > 0)
        idx = np.argmax(live)
        if not live.flat[idx]:
            break
        y0, x0 = divmod(int(idx), W)
        # Moore neighbour tracing from the top-left pixel of the piece
        pts = [(x0, y0)]
        cur, back = (x0, y0), 4  # came from the west
        for _ in range(400000):
            found = False
            for k in range(8):
                d = (back + 1 + k) % 8
                nx, ny = cur[0] + dirs[d][0], cur[1] + dirs[d][1]
                if 0 <= nx < W and 0 <= ny < H and m[ny, nx]:
                    back = (d + 4) % 8
                    cur = (nx, ny)
                    found = True
                    break
            if not found or cur == (x0, y0):
                break
            pts.append(cur)
        ImageDraw.Draw(done).polygon(pts, fill=255, outline=255) if len(pts) > 2 else ImageDraw.Draw(done).point(pts, fill=255)
        if len(pts) > 2:
            poly = [(X0 + (x + 0.5) * RES, Z1 - (y + 0.5) * RES) for x, y in pts]
            # the trace runs along pixel edges, a staircase on any slant: average it out to a
            # straight kerb (over a few metres; the corners are rounded by the fillet anyway)
            if len(poly) > 3 * SMOOTH:
                n = len(poly)
                poly = [(sum(poly[(i + j) % n][0] for j in range(-SMOOTH, SMOOTH + 1)) / (2 * SMOOTH + 1),
                         sum(poly[(i + j) % n][1] for j in range(-SMOOTH, SMOOTH + 1)) / (2 * SMOOTH + 1)) for i in range(n)]
            poly = dp(poly, 0.2, True)
            if area(poly) < 0:
                poly = poly[::-1]
            if len(poly) > 2 and area(poly) > min_area:
                polys.append(poly)
        # anything the polygon fill missed of this piece (thin bits): mark the traced pixels done
        for x, y in pts:
            done.putpixel((x, y), 255)
    return polys


# ---------- buildings ----------
SIDEWALK = 2.4  # buildings stand at least this far back from the kerb
STOREY = 3.7


def metres(v):
    if v is None:
        return None
    v = str(v).strip().replace(',', '.')
    try:
        if v.endswith("'"):
            return float(v[:-1]) * 0.3048
        return float(v.split()[0].replace('m', ''))
    except ValueError:
        return None


def h_of(t, a, seed):
    h = metres(t.get('height'))
    if h:
        return h
    lv = metres(t.get('building:levels'))
    if lv:
        return lv * STOREY + 2
    # a guess from the size of it: downtown's older blocks run 4 to 14 storeys
    r = (math.sin(seed * 12.9898) * 43758.5453) % 1
    if a < 150:
        return 9 + r * 8
    if a < 600:
        return 14 + r * 24
    return 18 + r * 36


def outlines(els, tagkey):
    """(id, tags, ring) for each way or multipolygon with tagkey, rings counter-clockwise"""
    out = []
    for e in els:
        t = e.get('tags', {})
        if tagkey not in t or t.get(tagkey) in ('roof', 'no'):
            continue
        if e['type'] == 'way' and 'geometry' in e:
            r = [proj(n) for n in e['geometry']]
            if len(r) > 3 and r[0] == r[-1]:
                r = r[:-1]
            rings = [r]
        elif e['type'] == 'relation':
            rings = stitch([[proj(n) for n in m['geometry']] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m])
        else:
            continue
        for r in rings:
            r = dp(r, 0.25, True)
            if len(r) < 3:
                continue
            if area(r) < 0:
                r = r[::-1]
            if area(r) > 12:
                out.append((e['id'], t, r))
    return out


def lot_mask(blocks, frame):
    """the blocks shrunk back by SIDEWALK: where buildings may stand"""
    k = int(round(SIDEWALK / RES))
    B = blocks.copy()
    for i in range(k):
        S = B.copy()
        S[1:, :] &= B[:-1, :]
        S[:-1, :] &= B[1:, :]
        S[:, 1:] &= B[:, :-1]
        S[:, :-1] &= B[:, 1:]
        if i % 2:
            S[1:, 1:] &= B[:-1, :-1]
            S[:-1, :-1] &= B[1:, 1:]
        B = S
    return B


def fit_to_lot(r, lot, frame):
    """the footprint as it is if it's all on the lot, otherwise the part of it that is (traced)"""
    import numpy as np
    from PIL import Image, ImageDraw
    X0, Z1, W, H = frame
    px = lambda p: ((p[0] - X0) / RES, (Z1 - p[1]) / RES)
    xs = [px(p)[0] for p in r]
    ys = [px(p)[1] for p in r]
    a0, a1 = max(0, int(min(xs)) - 2), min(W, int(max(xs)) + 3)
    b0, b1 = max(0, int(min(ys)) - 2), min(H, int(max(ys)) + 3)
    if a1 <= a0 or b1 <= b0:
        return []
    im = Image.new('L', (a1 - a0, b1 - b0), 0)
    ImageDraw.Draw(im).polygon([(x - a0, y - b0) for x, y in zip(xs, ys)], fill=255)
    m = np.array(im) > 0
    sub = lot[b0:b1, a0:a1]
    if not (m & ~sub).any():
        return [r]
    inter = m & sub
    if inter.sum() < 40:
        return []
    polys = trace(inter, (X0 + a0 * RES, Z1 - b0 * RES, a1 - a0, b1 - b0), min_area=12)
    # (no slivers: a piece only a few metres thick, where a street ran under the building, would
    # stand as a wall with no depth)
    return [q for q in (dp(p, 0.45, True) for p in polys) if len(q) > 2 and 2 * abs(area(q)) / perimeter(q) > 3]


def perimeter(r):
    return sum(math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]) for i in range(len(r)))


def buildings(els, lot, frame, land_ok):
    blds = outlines(els, 'building')
    parts = outlines(els, 'building:part')
    city = []
    for bid, t, r in blds:
        c = centroid(r)
        if not land_ok(c):
            continue
        a = area(r)
        h = h_of(t, a, bid % 9973)
        mine = [(pt, pr) for _, pt, pr in parts if inside(centroid(pr), r)]
        fitted = fit_to_lot(r, lot, frame)
        if not fitted:
            continue
        b = {'name': t.get('name'), 'h': round(h, 1), 'rings': fitted}
        if mine and len(fitted) == 1 and fitted[0] is r:
            b['parts'] = [{'ring': pr, 'h': round(h_of(pt, area(pr), 1) if (pt.get('height') or pt.get('building:levels')) else h, 1),
                           'min': round(metres(pt.get('min_height')) or (metres(pt.get('building:min_level')) or 0) * STOREY, 1),
                           'roof': pt.get('roof:shape')} for pt, pr in mine]
            b['h'] = max([b['h']] + [p['h'] for p in b['parts']])
        if t.get('roof:shape') and t['roof:shape'] != 'flat':
            b['roof'] = t['roof:shape']
        city.append(b)
    return city


# ---------- parks and scenery ----------
def parks(els, land_ok):
    out = []
    for e in els:
        t = e.get('tags', {})
        if t.get('leisure') not in ('park',) or 'geometry' not in e:
            continue
        r = [proj(n) for n in e['geometry']][:-1]
        if len(r) < 3:
            continue
        if area(r) < 0:
            r = r[::-1]
        if land_ok(centroid(r)) and area(r) > 80:
            out.append({'name': t.get('name'), 'ring': dp(r, 0.5, True)})
    return out


# ---------- open ground: what's left of the blocks once the buildings, lots and lanes are in ----------
def open_ground(lot, land, frame, city, prks, inroads, inlots, water):
    """(riverside, plazas): polygons of the bare ground left on the blocks. Near the rivers it's
    grass (the riverfront parks); elsewhere a paved plaza with trees."""
    import numpy as np
    from PIL import Image, ImageDraw
    X0, Z1, W, H = frame
    px = lambda p: ((p[0] - X0) / RES, (Z1 - p[1]) / RES)
    im = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(im)
    for b in city:
        for r in b['rings']:
            g.polygon([px(p) for p in r], fill=255)
    for p in prks:
        g.polygon([px(q) for q in p['ring']], fill=255)
    for r in inlots:
        g.polygon([px(q) for q in r], fill=255)
    for w, k, r in inroads:
        g.line([px(q) for q in r], fill=255, width=int(round((w + 1.5) * 2 / RES)))
    taken = np.array(im) > 0
    free = lot & ~taken
    # a step back from what's there (and any piece too thin to bother with goes)
    k = int(round(1.5 / RES))
    for i in range(k):
        S = free.copy()
        S[1:, :] &= free[:-1, :]
        S[:-1, :] &= free[1:, :]
        S[:, 1:] &= free[:, :-1]
        S[:, :-1] &= free[:, 1:]
        free = S
    polys = trace(free, frame, min_area=250)
    # by the river: any part of it within this far of the water
    R = int(round(35 / RES))
    D = 35
    offs = [(D, 0), (-D, 0), (0, D), (0, -D), (D * 0.7, D * 0.7), (-D * 0.7, D * 0.7), (D * 0.7, -D * 0.7), (-D * 0.7, -D * 0.7)]
    near = lambda p: any(in_water((p[0] + dx, p[1] + dz), water) for dx, dz in offs)
    river, plaza = [], []
    for q in polys:
        q = dp(q, 0.6, True)
        if len(q) < 3:
            continue
        (river if sum(near(p) for p in q) > len(q) * 0.25 else plaza).append(q)
    return river, plaza


# ---------- the raised highways: the ramps over the Point and the Parkway along the Mon ----------
LAYER_Y = 7.0  # metres up per OSM layer


def ramps(els_list, water):
    """[(half width, [(x, z, y)...])]: the highways up on their piers inside town, each rising off
    the ground where it meets one that isn't (and ending up there where the data has it end)"""
    flat_ends, raised, seen = [], [], set()
    for els in els_list:
        for e in els:
            if e.get('type') != 'way' or 'geometry' not in e or e['id'] in seen:
                continue
            seen.add(e['id'])
            t = e.get('tags', {})
            hw = t.get('highway', '')
            base = hw[:-5] if hw.endswith('_link') else hw
            if base not in ('motorway', 'trunk', 'primary') or t.get('tunnel'):
                continue
            if base == 'primary' and not hw.endswith('_link'):
                continue
            pts = [proj(n) for n in e['geometry']]
            try:
                layer = int(t.get('layer') or 0)
            except ValueError:
                layer = 0
            if layer <= 0 and t.get('bridge') != 'yes':
                flat_ends += [pts[0], pts[-1]]
                continue
            w = BG_HW.get(base, 6) * (0.6 if hw.endswith('_link') else 1)
            raised.append((w, max(1, layer), pts))
    # each end's height: on the ground where it meets a road that is, else its layer's (where two
    # raised ones meet, the higher: so a chain of them runs on without a step)
    key = lambda p: (round(p[0] / 4), round(p[1] / 4))
    end_h = {}
    for w, layer, pts in raised:
        for p in (pts[0], pts[-1]):
            k = key(p)
            end_h[k] = max(end_h.get(k, 0), layer * LAYER_Y)
    for f in flat_ends:
        if key(f) in end_h:
            end_h[key(f)] = 0
    out = []
    keep = lambda p: in_area(p) and not in_water(p, water)
    for w, layer, pts in raised:
        top = layer * LAYER_Y
        h0, h1 = end_h[key(pts[0])], end_h[key(pts[-1])]
        fine = resample(pts, 6)
        L = [0]
        for i in range(1, len(fine)):
            L.append(L[-1] + math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]))
        if L[-1] < 1:
            continue
        # from each end's height to its own level over 90 m (or straight from one end's to the
        # other's, if it's shorter than that)
        ramp = min(90, L[-1] / 2)
        ys = []
        for s_ in L:
            a_ = h0 + (top - h0) * min(1, s_ / ramp)
            b_ = h1 + (top - h1) * min(1, (L[-1] - s_) / ramp)
            ys.append(a_ if s_ < L[-1] - s_ else b_)
        run = []
        for (x, z), y in zip(fine, ys):
            if keep((x, z)):
                run.append((round(x, 1), round(z, 1), round(y, 2)))
            elif run:
                if len(run) > 2:
                    out.append((w, run))
                run = []
        if len(run) > 2:
            out.append((w, run))
    return out


def backdrop_grid(scen, roads, rnd, xs, zs, hw, hgt, fill=0.75, inset=6, frame=None, skip=None, claimed=None):
    """a made-up district past the edge, for the view: a street grid (xs, zs, in the grid's own
    frame: frame(s, d) -> (x, z) turns it into the city's) and its blocks built up the way a real
    one is, a row of buildings along each street front, each its own width, depth, setback and
    height, side by side or with a gap between, the yards behind left open (rather than two or three
    identical slabs to a block). hgt(x, z) -> a height for each (a falsy one: none there);
    skip(p): no building with a corner there (the play area, the water); claimed: the outlines of
    the districts laid before, which this one's streets and buildings keep out of (and this one's
    own is added), so two grids at an angle never cross each other. Into scen [(h, ring)] and
    roads [(hw, 0, pts)]."""
    T = frame or (lambda a, b: (a, b))
    skip = skip or (lambda p: False)
    fill **= 0.6  # (fill was for whole slabs: lots this size, a few more of them built on)
    prior = list(claimed) if claimed is not None else []
    taken = lambda p: any(inside(p, o) for o in prior)
    for line in [[(x, zs[0]), (x, zs[-1])] for x in xs] + [[(xs[0], z), (xs[-1], z)] for z in zs]:
        pts = [T(*p) for p in line]
        if prior:
            roads.extend((hw, 0, run) for run in clip_line(pts, lambda p: not taken(p)))
        else:
            roads.append((hw, 0, pts))
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            ax, bx = sorted((xs[i], xs[i + 1]))
            az, bz = sorted((zs[j], zs[j + 1]))
            ax, bx, az, bz = ax + hw + inset, bx - hw - inset, az + hw + inset, bz - hw - inset
            if bx - ax < 10 or bz - az < 10:
                continue
            long_x = bx - ax >= bz - az
            L, S = (bx - ax, bz - az) if long_x else (bz - az, bx - ax)
            mid = T((ax + bx) / 2, (az + bz) / 2)
            tall = hgt(*mid) or 0
            tall = tall > 40
            far = math.hypot(*mid) > 1300
            # lots along the front: towers wide, houses and shops narrower (and wider far off,
            # where nobody can count them)
            wr = (22, 42) if tall else (12, 28)
            if far:
                wr = (wr[0] * 1.3, wr[1] * 1.3)
            # (and on a big block, deeper: warehouses, garages, a school, not a thin row round an empty middle)
            deep = (34 if tall else 24) if S < 80 else S * 0.42
            two = S >= 2 * 10 + 6
            rows = []
            for side in ((0, 1) if two else (0,)):
                d = min(deep, S * rnd.uniform(0.3, 0.46)) if two else S
                rows.append((side, d))
            for side, d in rows:
                u = 0.0
                while u < L - 6:
                    w = rnd.uniform(*wr)
                    if L - u - w < wr[0] * 0.6:
                        w = L - u
                    u0, u1 = u, min(L, u + w)
                    # side by side (a hair apart) more often than not; else an alley or a drive
                    u = u1 + (0.15 if rnd.random() < 0.6 else rnd.uniform(3, 7))
                    if rnd.random() > fill or u1 - u0 < 6:
                        continue
                    back = rnd.uniform(0, 4 if tall else 2)
                    dd = d * (1 if not two else rnd.uniform(0.7, 1)) - back
                    if dd < 6:
                        continue
                    v0, v1 = (back, back + dd) if side == 0 else (S - back - dd, S - back)
                    lr = rect(ax + u0, az + v0, ax + u1, az + v1) if long_x else rect(ax + v0, az + u0, ax + v1, az + u1)
                    r = [T(*p) for p in lr]
                    c = centroid(r)
                    if skip(c) or any(skip(p) for p in r) or taken(c) or any(taken(p) for p in r):
                        continue
                    h = hgt(c[0], c[1])
                    if h:
                        scen.append((round(h, 1), r))
    if claimed is not None:
        claimed.append([T(xs[0], zs[0]), T(xs[-1], zs[0]), T(xs[-1], zs[-1]), T(xs[0], zs[-1])])


def rect(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


SCENERY_R = 1900  # buildings out to this far from the middle of downtown


def scenery(els, play_ok, water):
    out = []
    seen = set()
    for bid, t, r in outlines(els, 'building'):
        if bid in seen:
            continue
        seen.add(bid)
        c = centroid(r)
        a = area(r)
        d = math.hypot(c[0], c[1])
        # (a light skyline: the small stuff only close in; far off, only what stands out)
        if play_ok(c) or d > SCENERY_R or a < 60 or (d > 900 and a < 200) or (d > 1400 and h_of(t, a, bid % 9973) < 25):
            continue
        if in_water(c, water):
            continue
        r = dp(r, 0.8 if a > 400 else 1.2, True)
        if len(r) < 3:
            continue
        out.append({'h': round(h_of(t, a, bid % 9973), 1), 'ring': r, 'name': t.get('name')})
    return out


# Streets and parking lots past the edge of town, to draw on the hills (not to drive): half widths
BG_HW = {'motorway': 7.5, 'trunk': 6.5, 'primary': 6, 'secondary': 5.5, 'tertiary': 4.5, 'residential': 3.8,
         'unclassified': 3.8, 'living_street': 3.2, 'service': 2.6, 'busway': 3.5}


def background(els_list, water, on_block=None, inner=False, fit=None):
    """[(half width, kind 0 road / 1 highway, polyline)] outside the play area, and parking lots;
    or (inner) the ones inside it that aren't streets of the game's own: on the blocks' concrete"""
    roads, lots, seen = [], [], set()
    if inner:
        out_ok = on_block
    else:
        out_ok = lambda p: not in_area(p) and not in_water(p, water) and abs(p[0]) < 2250 and abs(p[1]) < 1850
    for els in els_list:
        for e in els:
            if e.get('type') != 'way' or 'geometry' not in e or e['id'] in seen:
                continue
            seen.add(e['id'])
            t = e.get('tags', {})
            pts = [proj(n) for n in e['geometry']]
            if t.get('amenity') == 'parking' and pts[0] == pts[-1] and t.get('parking') not in ('underground', 'multi-storey'):
                r = dp(pts[:-1], 1.0, True)
                if len(r) > 2 and out_ok(centroid(r)) and abs(area(r)) > 150:
                    r = r if area(r) > 0 else r[::-1]
                    lots.extend(fit(r) if fit else [r])  # (inside town: kept off the streets and pavements)
                continue
            hw = t.get('highway', '')
            base = hw[:-5] if hw.endswith('_link') else hw
            if base not in BG_HW or t.get('tunnel') or t.get('bridge') or t.get('area') == 'yes' or t.get('covered') == 'yes' or (t.get('layer') or '0').lstrip('-').isdigit() and int(t.get('layer') or 0) != 0:
                continue
            w = BG_HW[base] * (0.6 if hw.endswith('_link') else 1) * (1.6 if base == 'motorway' and t.get('oneway') != 'yes' else 1)
            if not inner and (base == 'service' or (BG_HW[base] < 4.5 and math.hypot(*centroid(pts)) > 1100)):
                continue  # (out on the hills only the streets that read from downtown)
            for run in clip_line(pts, out_ok):
                run = dp(run, 0.8)
                if len(run) > 1:
                    roads.append((round(w, 1), 1 if base in ('motorway', 'trunk') else 0, run))
    return roads, lots


def flat(ring, nd=1):
    return [round(v, nd) for p in ring for v in p]


def tidy_backdrop(scen, roads, lands):
    """the view past the edge, made over separately in pieces (grids at angles, laid across each
    other and over town): the roads only where they're off the town's land, and none of the
    buildings standing in a road or in each other. (scen [{h, ring}], roads [(hw, kind, pts)])"""
    boxes = []
    for l in lands:
        xs, zs = [p[0] for p in l], [p[1] for p in l]
        boxes.append((min(xs), min(zs), max(xs), max(zs), l))

    def on_land(x, z):
        return any(x0 <= x <= x1 and z0 <= z <= z1 and inside((x, z), l) for x0, z0, x1, z1, l in boxes)

    kept = []
    for hw, kind, pts in roads:
        # samples every 2 m or so, marked where they're a bend of the road's own
        S, side = [(tuple(pts[0]), True)], []
        for a, b in zip(pts, pts[1:]):
            n = max(1, math.ceil(math.dist(a, b) / 2))
            L = math.dist(a, b) or 1
            nx, nz = -(b[1] - a[1]) / L * (hw + 1), (b[0] - a[0]) / L * (hw + 1)
            if not side:
                side.append((nx, nz))
            S += [((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n), k == n) for k in range(1, n + 1)]
            side += [(nx, nz)] * n
        # (off the town's land, the road's whole width: at a slant to the edge, a road stopped where
        # its middle line meets it still has a corner reaching on over the sidewalk)
        off = [not (on_land(*p) or on_land(p[0] + sx, p[1] + sz) or on_land(p[0] - sx, p[1] - sz)) for (p, _), (sx, sz) in zip(S, side)]
        cur = []
        for i, ((p, bend), out_) in enumerate(zip(S, off)):
            if not out_:
                if len(cur) > 1:
                    kept.append((hw, kind, cur))
                cur = []
                continue
            # (a run keeps its ends and the bends between)
            if not cur or bend or i == len(S) - 1 or not off[i + 1]:
                cur.append(p)
        if len(cur) > 1:
            kept.append((hw, kind, cur))
    kept = [(hw, kind, r) for hw, kind, r in kept if length(r) >= 10]
    roads[:] = kept

    # the roads' pieces in a grid, for the buildings' checks
    G = defaultdict(list)
    C = 40
    for hw, kind, r in kept:
        for a, b in zip(r, r[1:]):
            for gx in range(int(math.floor((min(a[0], b[0]) - hw) / C)), int(math.floor((max(a[0], b[0]) + hw) / C)) + 1):
                for gz in range(int(math.floor((min(a[1], b[1]) - hw) / C)), int(math.floor((max(a[1], b[1]) + hw) / C)) + 1):
                    G[(gx, gz)].append((hw, a, b))

    def samples(ring, step=2.0):
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        out = list(ring)
        x = min(xs) + 0.5
        while x < max(xs):
            z = min(zs) + 0.5
            while z < max(zs):
                if inside((x, z), ring):
                    out.append((x, z))
                z += step
            x += step
        return out

    def in_road(p):
        for hw, a, b in G.get((int(math.floor(p[0] / C)), int(math.floor(p[1] / C))), ()):
            if seg_dist(p, a, b)[0] < hw + 0.5:
                return True
        return False

    out, taken = [], defaultdict(list)
    for s in scen:
        r = s['ring']
        S = samples(r)
        if any(in_road(p) or on_land(*p) for p in S):
            continue
        xs, zs = [p[0] for p in r], [p[1] for p in r]
        bb = (min(xs), min(zs), max(xs), max(zs))
        cells = [(gx, gz) for gx in range(int(bb[0] // C), int(bb[2] // C) + 1) for gz in range(int(bb[1] // C), int(bb[3] // C) + 1)]
        others = {id(o): o for c in cells for o in taken[c]}.values()
        if any(o[0][0] < bb[2] and bb[0] < o[0][2] and o[0][1] < bb[3] and bb[1] < o[0][3] and any(inside(p, o[1]) for p in S) for o in others):
            continue
        for c in cells:
            taken[c].append((bb, r))
        out.append(s)
    scen[:] = out


def write_js(path, nodes, edges, blocks, city, prks, water, scen, lands, bg=([], [], [], [], [], [], [])):
    tidy_backdrop(scen, bg[0], lands)
    names = sorted({e['name'] for e in edges} | {b['name'] for b in city if b.get('name')})
    ni = {n: i for i, n in enumerate(names)}
    kinds = {'street': 0, 'alley': 1}
    data = {
        'names': names,
        'area': flat(AREA, 0),
        # the play area's dry land (the area less the rivers): what the streets and blocks sit on
        'land': [flat(l, 1) for l in lands],
        'nodes': flat(nodes, 2),
        # [a, b, lanes a->b, lanes b->a, kind, name, half width, [x, z, ...] from a to b]
        'edges': [[e['a'], e['b'], e['f'], e['r'], kinds[e['kind']], ni[e['name']], round(half_width(e), 2), flat(e['pts'], 2)] for e in edges],
        'blocks': [flat(b, 2) for b in blocks],
        # { h, n?: name, r: [rings], c: [convex pieces of each ring, for collisions], p?: [{r, h, m}] parts }
        'buildings': [],
        'parks': [{'n': p['name'], 'r': flat(p['ring'])} for p in prks],
        'water': [flat(w, 1) for w in water],
        'scenery': [[s['h'], flat(s['ring'], 1)] for s in scen],
        # past the edge of town: [half width, 1 if a highway, [x, z, ...]], and parking lots
        'bgroads': [[w, k, flat(r, 1)] for w, k, r in bg[0]],
        'lots': [flat(r, 1) for r in bg[1]],
        # inside town, on the blocks: the same, for the roads that aren't streets (ramps, service
        # roads, lanes into the lots) and the lots themselves
        'inroads': [[w, k, flat(r, 1)] for w, k, r in bg[2]],
        'inlots': [flat(r, 1) for r in bg[3]],
        # the bare ground left on the blocks: grass by the rivers, paved plazas elsewhere
        'riverside': [flat(r, 1) for r in bg[4]],
        'plazas': [flat(r, 1) for r in bg[5]],
        # the raised highways: [half width, [x, z, y, ...]]
        'ramps': [[w, [v for p in r for v in p]] for w, r in bg[6]],
    }
    for b in city:
        o = {'h': b['h'], 'r': [flat(r) for r in b['rings']], 'c': [[flat(c) for c in convex_pieces(r)] for r in b['rings']]}
        if b.get('name'):
            o['n'] = ni[b['name']]
        if b.get('parts'):
            o['p'] = [{'r': flat(pt['ring']), 'h': pt['h'], 'm': pt['min']} for pt in b['parts']]
        if b.get('roof'):
            o['roof'] = b['roof']
        data['buildings'].append(o)
    with open(path, 'w') as f:
        f.write('// Downtown Pittsburgh, made by tools/build_map.py from OpenStreetMap data.\n')
        f.write('// Map data (c) OpenStreetMap contributors, available under the Open Database License (ODbL):\n')
        f.write('// https://www.openstreetmap.org/copyright\n')
        f.write('// Coordinates are metres from about Wood St and Fifth Ave: x west, z north (as the game has it).\n')
        f.write('export const MAP = ')
        json.dump(data, f, separators=(',', ':'))
        f.write(';\n')


if __name__ == '__main__':
    els = load(sys.argv[1])
    water = rivers(els)
    keep = lambda p: in_area(p) and not in_water(p, water)
    lines = {}
    for name in STREETS:
        ways = street_ways(els, name)
        if not ways:
            print('no ways for', name)
            continue
        c = centreline(ways)
        for k, run in enumerate(clip_line(c, keep)):
            lines[f'{name}#{k}'] = run
    nodes, edges = build_graph(lines)
    print(len(lines), 'street runs', len(nodes), 'nodes', len(edges), 'edges')
    blocks, land, frame = raster(water, nodes, edges)
    bl = trace(blocks, frame)
    print(len(bl), 'blocks')
    lot = lot_mask(blocks, frame)
    X0, Z1, W, H = frame
    def land_ok(p):
        x, y = int((p[0] - X0) / RES), int((Z1 - p[1]) / RES)
        return 0 <= x < W and 0 <= y < H and land[y, x]
    city = buildings(els, lot, frame, land_ok)
    print(len(city), 'buildings', sum(len(b['rings']) for b in city), 'footprints')
    prks = parks(els, land_ok)
    wide = load(sys.argv[2])
    play_ok = lambda p: in_area(p)
    scen = scenery(els + wide, play_ok, water)  # (downtown's own east of Grant Street, too)
    print(len(prks), 'parks', len(scen), 'scenery buildings')
    out = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].endswith('.js') else os.path.join(os.path.dirname(__file__), '..', 'src', 'mapdata.js')
    lands = [dp(l, 0.8, True) for l in trace(land, frame, min_area=5000)]
    print(len(lands), 'land pieces', [len(l) for l in lands])
    side = load(os.path.join(os.path.dirname(os.path.abspath(sys.argv[2])), 'side.json'))
    bg = background([wide, side, els], water)
    def on_block(p):
        x, y = int((p[0] - X0) / RES), int((Z1 - p[1]) / RES)
        return 0 <= x < W and 0 <= y < H and bool(blocks[y, x])
    ib = background([els, side], water, on_block, inner=True, fit=lambda r: fit_to_lot(r, lot, frame))
    river, plaza = open_ground(lot, land, frame, city, prks, ib[0], ib[1], water)
    rp = ramps([els, wide], water)
    bg = (bg[0], bg[1], ib[0], ib[1], river, plaza, rp)
    print(len(river), 'riverside', len(plaza), 'plazas', len(rp), 'ramps')
    print(len(bg[0]), 'background roads', len(bg[1]), 'lots;', len(ib[0]), 'roads', len(ib[1]), 'lots in town')
    write_js(out, nodes, edges, bl, city, prks, water, scen, lands, bg)
    print('wrote', out, os.path.getsize(out) // 1024, 'KB')
    if len(sys.argv) > 3 and sys.argv[3].endswith('.json'):
        json.dump({'buildings': [r for b in city for r in b['rings']], 'blocks': bl, 'water': water, 'lines': {f"{e['name']}:{i}": e['pts'] for i, e in enumerate(edges)}, 'nodes': nodes}, open(sys.argv[3], 'w'))
