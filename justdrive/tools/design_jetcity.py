"""Builds cities/jetcity/mapdata.js for Jet City: Seattle, loosely, from the waterfront up to Queen Anne and
across to Capitol Hill, laid out by hand for driving, not for accuracy.

    python3 tools/design_jetcity.py [out.js] [preview.png]

The plan (x is west in the game, z north; metres from 4th Avenue and Madison):
- downtown: avenues running north-south (Alaskan Way along the water, then Western, 1st to 9th,
  and on east up Capitol Hill to Broadway), cross streets east-west from Yesler up to Denny, the
  ground stepping up from the water toward First Hill and Capitol Hill
- south of Yesler: Pioneer Square, the International District, and the two stadiums by the water
- north of Denny: Seattle Center (the Space Needle, the arena) with the avenues stopping either side
  of it, Lower Queen Anne, and Queen Anne Hill rising steeply up to McGraw; Elliott Avenue swinging
  round the shore below it
- South Lake Union, out to Lake Union's south shore along Valley Street, and Westlake Avenue up
  its west shore
- Elliott Bay to the west, the lake to the north-east; the Olympics and Mount Rainier on the
  horizon (environment.js)
The hills: every crossing of the grid's lines has a height (MAP.terrain), each block of street
between two is one straight grade, roads level kerb to kerb and intersections level, as in Just
Drive. Every street ends at another: no dead ends.
"""
import json
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw

import build_map as bm
from osmlib import area, inside, dp, centroid

RES = bm.RES


def norm(v):
    l = math.hypot(*v)
    return (v[0] / l, v[1] / l)


def rect(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def ellipse(cx, cz, rx, rz, n=24, rot=0.0):
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, z = rx * math.cos(a), rz * math.sin(a)
        out.append((cx + x * math.cos(rot) - z * math.sin(rot), cz + x * math.sin(rot) + z * math.cos(rot)))
    return out


# ---------- the streets ----------
STREETS = {}  # name: (lanes along, lanes against, kind)
LINES = {}  # name#k: [(x, z)...]


def street(name, pts, f=1, r=1, kind='street'):
    STREETS[name] = (f, r, kind)
    k = 0
    while f'{name}#{k}' in LINES:
        k += 1
    LINES[f'{name}#{k}'] = [tuple(map(float, p)) for p in pts]
    return LINES[f'{name}#{k}']


# the cross streets (east-west), south to north
Z_ATLANTIC, Z_HOLGATE, Z_RB, Z_DEARBORN, Z_KING, Z_JACKSON = -1090, -980, -860, -710, -560, -460
Z_YESLER, Z_DENNY, Z_MERCER, Z_VALLEY, Z_MCGRAW = -260, 1180, 1540, 1760, 2210
ZS = [(Z_ATLANTIC, 'S Atlantic Street'), (Z_HOLGATE, 'S Holgate Street'), (Z_RB, 'S Royal Brougham Way'),
      (Z_DEARBORN, 'S Dearborn Street'), (Z_KING, 'S King Street'), (Z_JACKSON, 'S Jackson Street'),
      (-360, 'S Main Street'), (Z_YESLER, 'Yesler Way'), (-170, 'Cherry Street'), (-80, 'Columbia Street'),
      (10, 'Madison Street'), (100, 'Seneca Street'), (190, 'University Street'), (280, 'Union Street'),
      (370, 'Pike Street'), (460, 'Pine Street'), (550, 'Stewart Street'), (640, 'Virginia Street'),
      (730, 'Lenora Street'), (820, 'Blanchard Street'), (910, 'Bell Street'), (1000, 'Battery Street'),
      (1090, 'Wall Street'), (Z_DENNY, 'Denny Way'), (1270, 'Thomas Street'), (1360, 'Harrison Street'),
      (1450, 'Republican Street'), (Z_MERCER, 'Mercer Street'), (1630, 'Roy Street'), (Z_VALLEY, 'Valley Street'),
      (1850, 'W Galer Street'), (1940, 'W Highland Drive'), (2030, 'W Garfield Street'), (2120, 'W Lee Street'),
      (Z_MCGRAW, 'W McGraw Street')]
BIG_Z = {'Denny Way': (2, 2), 'Mercer Street': (2, 2), 'S Jackson Street': (2, 2), 'Pine Street': (2, 2)}

# the avenues (north-south), west to east: [x, south part, middle (Yesler to Denny), north part]
X_ALASKAN, X_ELLIOTT, X_BROADWAY = 720, 880, -800
X_WESTLAKE = -140
XS = [
    (660, None, None, '2nd Avenue W'),
    (560, 'Occidental Avenue S', 'Western Avenue', '1st Avenue W'),
    (460, '1st Avenue S', '1st Avenue', 'Queen Anne Avenue N'),
    (360, '2nd Avenue S', '2nd Avenue', '2nd Avenue N'),
    (260, '3rd Avenue S', '3rd Avenue', '3rd Avenue N'),
    (160, '4th Avenue S', '4th Avenue', '4th Avenue N'),
    (60, '5th Avenue S', '5th Avenue', '5th Avenue N'),
    (-40, '6th Avenue S', '6th Avenue', 'Aurora Avenue N'),
    (X_WESTLAKE, '7th Avenue S', '7th Avenue', 'Westlake Avenue N'),
    (-240, '8th Avenue S', '8th Avenue', '8th Avenue N'),
    (-340, 'Maynard Avenue S', '9th Avenue', '9th Avenue N'),
    (-440, '10th Avenue S', 'Boren Avenue', 'Fairview Avenue N'),
    (-560, '12th Avenue S', 'Summit Avenue', 'Minor Avenue N'),
    (-680, 'Rainier Avenue S', 'Harvard Avenue', 'Eastlake Avenue E'),
    (X_BROADWAY, 'Broadway', 'Broadway', 'Broadway E'),
]
BIG_X = {'Alaskan Way': (2, 2), 'Aurora Avenue N': (2, 2), '5th Avenue': (2, 2), '5th Avenue N': (2, 2),
         'Elliott Avenue': (2, 2), '10th Avenue W': (1, 1)}

# Seattle Center: a park of its own between 1st and 4th, Denny and Mercer (no streets through it)
CENTER = (460, 160, Z_DENNY, Z_MERCER)  # x west, x east, z south, z north

# the waterfront: Alaskan Way along the bay, then Elliott Avenue swinging round below Queen Anne
ELLIOTT = [(X_ALASKAN, 1130), (X_ELLIOTT, 1290), (X_ELLIOTT, Z_MERCER)]
street('Alaskan Way', [(X_ALASKAN, Z_ATLANTIC), (X_ALASKAN, 1130)], *BIG_X['Alaskan Way'])
street('Elliott Avenue', ELLIOTT, *BIG_X['Elliott Avenue'])
street('10th Avenue W', [(X_ELLIOTT, Z_MERCER), (X_ELLIOTT, Z_MCGRAW)], *BIG_X['10th Avenue W'])


def elliott_x(z):
    """where Elliott Avenue (or 10th Avenue W) is at z, north of Alaskan Way's end"""
    if z >= 1290:
        return X_ELLIOTT
    return X_ALASKAN + (z - 1130) * (X_ELLIOTT - X_ALASKAN) / (1290 - 1130)


def west_end(z):
    """where a cross street starts at the west: on Alaskan Way, or on Elliott past its end"""
    return X_ALASKAN if z < 1130 else elliott_x(z)


for x, s_name, m_name, n_name in XS:
    pieces = []
    if s_name:
        # (south of Yesler: from the south edge, or King for the two the stadiums sit across)
        z0 = Z_KING if x in (460, 360) else Z_ATLANTIC
        pieces.append((s_name, z0, Z_YESLER))
    if m_name:
        pieces.append((m_name, Z_YESLER, Z_DENNY))
    if n_name:
        # (north of Denny: up to McGraw, or to the lake's shore for those east of Westlake; round
        # Seattle Center for the two that would cross it)
        top = Z_MCGRAW if x >= X_WESTLAKE else Z_VALLEY
        pieces.append((n_name, Z_MERCER if x in (360, 260) else Z_DENNY, top))
    # (one street, where the name carries on)
    merged = []
    for name, a, b in pieces:
        if merged and merged[-1][0] == name and merged[-1][2] == a:
            merged[-1] = (name, merged[-1][1], b)
        else:
            merged.append((name, a, b))
    for name, a, b in merged:
        f, r = BIG_X.get(name, (1, 1))
        street(name, [(x, a), (x, b)], f, r)

for z, name in ZS:
    f, r = BIG_Z.get(name, (1, 1))
    w = west_end(z)
    e = X_BROADWAY if z <= Z_VALLEY else X_WESTLAKE
    if name in ('S Holgate Street', 'S Dearborn Street'):
        w = 260  # (east of the stadiums only)
    if CENTER[2] < z < CENTER[3]:
        street(name, [(w, z), (CENTER[0], z)], f, r)
        street(name, [(CENTER[1], z), (e, z)], f, r)
    else:
        street(name, [(w, z), (e, z)], f, r)

bm.STREETS = STREETS

# ---------- the water and the play area ----------
# Elliott Bay: everything west of this shore
BAY_SHORE = [(750, -2600), (750, 1100), (950, 1270), (950, 1700), (1350, 2100), (1350, 3400)]
BAY = BAY_SHORE + [(6000, 3400), (6000, -2600)]
# Lake Union: north of Valley Street and east of Westlake, out past the edges
LAKE_SHORE = [(-180, 3400), (-180, 1790), (-1350, 1790), (-1350, 3400)]
LAKE = LAKE_SHORE
WATER = [BAY, LAKE]
SHORES = [BAY_SHORE, LAKE_SHORE]
EDGE_E, EDGE_S, EDGE_N = X_BROADWAY - 30, Z_ATLANTIC - 30, Z_MCGRAW + 30
AREA = [(1150, EDGE_N), (1150, EDGE_S), (EDGE_E, EDGE_S), (EDGE_E, EDGE_N)]
bm.AREA = AREA

# ---------- the parks, the stadiums ----------
STADIUMS = [
    {'name': 'Lumen Field', 'kind': 'bowl', 'x': 410, 'z': -700, 'rx': 55, 'rz': 70, 'rot': 0.0},
    {'name': 'T-Mobile Park', 'kind': 'ball', 'x': 410, 'z': -985, 'rx': 52, 'rz': 46, 'rot': math.pi / 2},
]
PARKS = [
    {'name': 'Seattle Center', 'ring': None, 'spot': (310, 1360)},
    {'name': 'Westlake Park', 'ring': None, 'spot': (110, 415)},
    {'name': 'Occidental Square', 'ring': None, 'spot': (510, -310)},
    {'name': 'Denny Park', 'ring': None, 'spot': (-290, 1225)},
    {'name': 'Cal Anderson Park', 'ring': None, 'spot': (-740, 505)},
    {'name': 'Kerry Park', 'ring': None, 'spot': (310, 1695)},
    {'name': 'Lake Union Park', 'ring': None, 'spot': (-190, 1695)},
] + [{'name': s['name'], 'ring': ellipse(s['x'], s['z'], s['rx'] * 1.45, s['rz'] * 1.45, 28, s['rot'])} for s in STADIUMS]

# ---------- the hills ----------
HILLS = [
    # (x, z, radius, height): steep where Seattle is (Queen Anne's south face and the climb up
    # Capitol Hill throw you at speed), the waterfront and the lake shore flat
    (420, 2000, 240, 92),  # Queen Anne Hill
    (-1000, 650, 330, 82),  # Capitol Hill (its top past Broadway)
    (-450, -60, 200, 48),  # First Hill
    (60, 220, 380, 30),  # downtown, up from the water
    (-950, -1050, 280, 50),  # Beacon Hill, past the edge
    (1900, 2300, 400, 70),  # Magnolia, across the water
]


def shore_dist(p):
    best = 1e9
    for shore in SHORES:
        for a, b in zip(shore, shore[1:]):
            dx, dz = b[0] - a[0], b[1] - a[1]
            t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)))
            best = min(best, math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t))
    return best


def wet(p):
    return any(inside(p, w) for w in WATER)


def hill_h(x, z, rnd):
    h = sum(hh * math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (2 * r * r)) for hx, hz, r, hh in HILLS)
    if wet((x, z)):
        return 0.0
    # (down to the water's level along the shores: flat within 110 m, so the waterfront, its
    # walls and the lake shore are all at 0; and the stadiums' flats south of King)
    sm = lambda v: v * v * (3 - 2 * v)
    t = sm(min(1.0, max(0.0, (shore_dist((x, z)) - 110) / 120)))
    s = sm(min(1.0, max(0.0, (z - Z_KING + 40) / 160)))
    h = h * t * (s if x > 0 else 1.0)
    return round(max(0.0, h + (rnd.uniform(-1, 1) * 1.2 if h > 4 else 0)), 2)


def terrain(rnd):
    """the grid the ground's height is laid on: the lines of the streets (with more each side to
    carry the hills on past the edge), each with its half width, and the height at each crossing"""
    hw = lambda big, n: bm.half_width({'kind': 'street', 'f': big.get(n, (1, 1))[0], 'r': big.get(n, (1, 1))[1]})
    xs = [(-2600, 0.0), (-1550, 0.0), (-1150, 0.0)] + [(x, hw(BIG_X, m or n)) for x, s, m, n in reversed(XS)]
    xs += [(X_ALASKAN, hw(BIG_X, 'Alaskan Way')), (X_ELLIOTT, hw(BIG_X, '10th Avenue W')), (1400, 0.0), (2600, 0.0)]
    zs = [(-2400, 0.0), (-1500, 0.0)] + [(z, hw(BIG_Z, n)) for z, n in ZS] + [(2500, 0.0), (2850, 0.0), (3400, 0.0)]
    edge = lambda i, L: i == 0 or i == len(L) - 1
    h = [[0.0 if edge(i, xs) or edge(j, zs) else hill_h(x, z, rnd) for j, (z, _) in enumerate(zs)] for i, (x, _) in enumerate(xs)]
    # (and any cell of the grid within 35 m of the water dead flat, all four corners)
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            x0, x1, z0, z1 = xs[i][0], xs[i + 1][0], zs[j][0], zs[j + 1][0]
            near = any(wet(p) for p in ((x0, z0), (x1, z0), (x0, z1), (x1, z1)))
            if not near:
                for shore in SHORES:
                    for a, b in zip(shore, shore[1:]):
                        n = max(1, int(math.dist(a, b) / 10))
                        for k in range(n + 1):
                            q = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
                            if x0 - 35 < q[0] < x1 + 35 and z0 - 35 < q[1] < z1 + 35:
                                near = True
                                break
                        if near:
                            break
                    if near:
                        break
            if near:
                h[i][j] = h[i + 1][j] = h[i][j + 1] = h[i + 1][j + 1] = 0.0
    return {'xs': [x for x, _ in xs], 'zs': [z for z, _ in zs], 'hx': [round(w, 2) for _, w in xs], 'hz': [round(w, 2) for _, w in zs],
            'h': [v for col in h for v in col]}


# ---------- the raster: land, streets, blocks ----------
def frame_of():
    xs = [p[0] for p in AREA]
    zs = [p[1] for p in AREA]
    X0, Z1 = min(xs) - 5, max(zs) + 5
    return X0, Z1, int((max(xs) + 5 - X0) / RES), int((Z1 - min(zs) + 5) / RES)


def mask_of(polys, frame):
    X0, Z1, W, H = frame
    im = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(im)
    for r in polys:
        g.polygon([((p[0] - X0) / RES, (Z1 - p[1]) / RES) for p in r], fill=255)
    return np.array(im) > 0


def wet_mask(frame):
    return mask_of(WATER, frame)


def raster(edges, frame):
    X0, Z1, W, H = frame
    px = lambda p: ((p[0] - X0) / RES, (Z1 - p[1]) / RES)
    L = mask_of([AREA], frame) & ~wet_mask(frame)
    road = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(road)
    for e in edges:
        w = (bm.half_width(e) + bm.FILLET) * 2 / RES
        g.line([px(p) for p in e['pts']], fill=255, width=int(round(w)), joint='curve')
        for p in (e['pts'][0], e['pts'][-1]):
            r = w / 2
            q = px(p)
            g.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=255)
    R = np.array(road) > 0
    k = int(round(bm.FILLET / RES))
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
    B = L & ~R
    # (the strip of land outside the outermost streets runs round three sides of town, the lake
    # closing the fourth: cut it across in a few places, or its outline would take in every block)
    for (ax, az), (bx, bz) in [((260, EDGE_S - 5), (260, Z_ATLANTIC)), ((EDGE_E - 5, Z_YESLER), (X_BROADWAY, Z_YESLER)),
                               ((460, Z_MCGRAW), (460, EDGE_N + 5)), ((X_ALASKAN, 370), (800, 370)),
                               ((X_ALASKAN, EDGE_S - 5), (X_ALASKAN, Z_ATLANTIC)), ((X_ELLIOTT, Z_MCGRAW), (X_ELLIOTT, EDGE_N + 5))]:
        g = ImageDraw.Draw(cut := Image.new('L', (W, H), 0))
        g.line([px((ax, az)), px((bx, bz))], fill=255, width=2)
        B &= ~(np.array(cut) > 0)
    return B, L


# ---------- the buildings ----------
BRICK = [0xb9775e, 0xc98a6e, 0xa8644e, 0xd8c0a4, 0x9a5a48, 0xc6a487]
STONE = [0xd8c0a4, 0xc6c3bb, 0xe6d8c4, 0xe9e2d6, 0xa9a49c, 0xcfc6b4]
GLASS = [0x8aa0b4, 0x6e7c8c, 0x9aa7b0, 0x7c8a8a, 0x7f98ab, 0x5f6f80, 0x9fb3bf, 0x6f8796]
STUCCO = [0xf2ead8, 0xe9dcc2, 0xdfd3bf, 0xd8d8cc]
# the Craftsman houses up Queen Anne and Capitol Hill: sage, slate, moss, rust and cream
CRAFT = [0x7d957a, 0x8a9a8c, 0x5f6f7a, 0xc9b48a, 0x9b5f4a, 0xe8e1d0, 0x7a8b9c, 0xa8b49a, 0x4f6b5c, 0xd6c6a6, 0x6b7f8f, 0xb8865e]
CHINA = [0xc94a3a, 0xe6c26a, 0xe9dcc2, 0x4f8a64, 0xd8b48a, 0xb8483c, 0xf0e0c0]
SHEDS = [0x9aa3a8, 0x7f8c8d, 0xb7b0a2, 0x8e8a7e, 0xa8644e, 0x6f7f76]


def district(x, z):
    if z < Z_KING:
        return 'sodo'
    if z < Z_YESLER:
        return 'pioneer' if x > 160 else 'idistrict'
    if x > 510 and z < 1130:
        return 'waterfront'  # (Western Avenue and the piers: low, so the skyline steps up from the water)
    if z < 550:
        return 'downtown' if x > -440 else 'capitol'
    if z < Z_DENNY:
        if x < -440:
            return 'capitol'
        return 'belltown' if x > X_WESTLAKE else 'slu'
    if x <= X_WESTLAKE:
        return 'slu'
    return 'lowerqa' if z < 1600 else 'queenanne'


STYLE = {
    # parcel width range, gap between, height range, tints, depth share of the row
    'downtown': ((30, 46), (6, 12), (40, 160), GLASS + STONE[:3], 0.75),
    'pioneer': ((20, 34), (0.5, 3), (14, 30), BRICK + STONE[:2], 0.9),
    'idistrict': ((16, 26), (0.5, 2), (10, 22), CHINA + BRICK[:2], 0.9),
    'sodo': ((34, 52), (8, 16), (8, 16), SHEDS + BRICK[:2], 0.85),
    'waterfront': ((24, 40), (4, 10), (10, 28), BRICK + STONE[:3] + SHEDS[:2], 0.85),
    'belltown': ((22, 36), (2, 6), (18, 60), GLASS + STUCCO[:3] + BRICK[:2], 0.85),
    'slu': ((30, 46), (4, 10), (20, 55), GLASS + BRICK[:3], 0.85),
    'capitol': ((16, 26), (1, 3), (10, 22), BRICK + CRAFT[:4], 0.85),
    'lowerqa': ((18, 28), (1.5, 4), (10, 24), BRICK + STUCCO + CRAFT[:3], 0.85),
    'queenanne': ((12, 18), (1.5, 4), (8, 12), CRAFT, 0.75),
}

# No building narrower than this (metres) at its narrowest, nor with any part thinner than half of
# it: a lot clipped by a street, or cut short at the end of a row, can leave a sliver that stands
# as a slab only a few metres thick
MIN_W = 10


def min_width(r):
    """the ring's narrowest extent: the least, over its edges' directions, of its depth across"""
    best = math.inf
    for i in range(len(r)):
        (ax, az), (bx, bz) = r[i - 1], r[i]
        L = math.hypot(bx - ax, bz - az)
        if L < 1e-6:
            continue
        nx, nz = -(bz - az) / L, (bx - ax) / L
        d = [(x - ax) * nx + (z - az) * nz for x, z in r]
        best = min(best, max(d) - min(d))
    return best


def wide_enough(rings):
    return all(min_width(r) >= MIN_W and 2 * abs(area(r)) / bm.perimeter(r) >= MIN_W / 2 for r in rings)


class Taken:
    """the ground already built on, at half a metre, so no two buildings overlap"""
    S = 0.5

    def __init__(self):
        xs = [p[0] for p in AREA]
        zs = [p[1] for p in AREA]
        self.x0, self.z0 = min(xs) - 10, min(zs) - 10
        self.g = np.zeros((int((max(zs) - self.z0 + 10) / self.S), int((max(xs) - self.x0 + 10) / self.S)), bool)

    def _mask(self, rings):
        pts = [p for r in rings for p in r]
        i0 = int((min(p[0] for p in pts) - self.x0) / self.S) - 1
        j0 = int((min(p[1] for p in pts) - self.z0) / self.S) - 1
        i1 = int((max(p[0] for p in pts) - self.x0) / self.S) + 2
        j1 = int((max(p[1] for p in pts) - self.z0) / self.S) + 2
        im = Image.new('1', (i1 - i0, j1 - j0), 0)
        dr = ImageDraw.Draw(im)
        for r in rings:
            dr.polygon([((x - self.x0) / self.S - i0, (z - self.z0) / self.S - j0) for x, z in r], fill=1)
        return i0, j0, np.array(im, bool)

    def free(self, rings):
        i0, j0, m = self._mask(rings)
        e = m.copy()
        e[1:, :] &= m[:-1, :]
        e[:-1, :] &= m[1:, :]
        e[:, 1:] &= m[:, :-1]
        e[:, :-1] &= m[:, 1:]
        return not (self.g[j0:j0 + m.shape[0], i0:i0 + m.shape[1]] & e).any()

    def take(self, rings):
        i0, j0, m = self._mask(rings)
        self.g[j0:j0 + m.shape[0], i0:i0 + m.shape[1]] |= m


def turned(cx, cz, ux, uz, a0, a1, c0, c1):
    """a rectangle in a frame turned to (ux, uz): a0..a1 along, c0..c1 across"""
    vx, vz = -uz, ux
    P = lambda a, c: (cx + ux * a + vx * c, cz + uz * a + vz * c)
    return [P(a0, c0), P(a1, c0), P(a1, c1), P(a0, c1)]


def lay_out(blocks, lot, frame, rnd, taken):
    """buildings for every block: a row (or two, back to back) of lots along its long side"""
    city = []
    for b in blocks:
        cx, cz = centroid(b)
        if cx > west_end(cz) and cz < Z_MCGRAW:
            continue  # (the strip between the waterfront road and the bay: kept open, for the view)
        d = district(cx, cz)
        best = max(((b[i], b[(i + 1) % len(b)]) for i in range(len(b))), key=lambda e: math.dist(*e))
        ux, uz = norm((best[1][0] - best[0][0], best[1][1] - best[0][1]))
        al = [(p[0] - cx) * ux + (p[1] - cz) * uz for p in b]
        ac = [-(p[0] - cx) * uz + (p[1] - cz) * ux for p in b]
        a0, a1, c0, c1 = min(al), max(al), min(ac), max(ac)
        (wr, gr, hr, tints, depth) = STYLE[d]
        span = c1 - c0
        if span < 22:
            continue
        nr = 1 if span < 60 else max(2, round(span / 42))
        step = span / nr
        rows = [(c0 + step * k + (1.5 if k else 0), c0 + step * (k + 1) - (1.5 if k < nr - 1 else 0)) for k in range(nr)]
        for ri, (r0, r1) in enumerate(rows):
            a = a0 + rnd.uniform(0, gr[1])
            while a < a1 - 6:
                w = rnd.uniform(*wr)
                gap = rnd.uniform(*gr)
                d_row = (r1 - r0) * rnd.uniform(depth, 1.0)
                if len(rows) == 1 or 0 < ri < len(rows) - 1:
                    q0, q1 = (r0 + r1) / 2 - d_row / 2, (r0 + r1) / 2 + d_row / 2
                elif ri == 0:
                    q0, q1 = r0, r0 + d_row
                else:
                    q0, q1 = r1 - d_row, r1
                e = min(a + w, a1)
                r = turned(cx, cz, ux, uz, a, e, q0, q1)
                a = e + gap
                fitted = bm.fit_to_lot(r, lot, frame)
                fitted = [q for q in fitted if inside(centroid(q), b) and abs(area(q)) > 40]
                if not fitted or not taken.free(fitted):
                    continue
                taken.take(fitted)
                if not wide_enough(fitted):
                    continue
                h = rnd.uniform(*hr)
                if d == 'downtown' and rnd.random() < 0.35:
                    h *= 0.4
                thick = min(2 * abs(area(q)) / bm.perimeter(q) for q in fitted) * 2
                h = min(h, max(9.0, 5 * thick))
                city.append({'h': round(h, 1), 'rings': fitted, 't': rnd.choice(tints)})
    return city


# the landmarks: the stoutest near each spot takes the name (and a height)
LANDMARKS = [
    ('Columbia Center', (110, -125), 285),
    ('Seattle Municipal Tower', (10, -35), 220),
    ('Rainier Square Tower', (110, 235), 255),
    ('1201 Third Avenue', (210, 145), 235),
    ('Two Union Square', (-90, 235), 226),
    ('Wells Fargo Center', (210, 55), 175),
    ('Russell Investments Center', (410, 235), 180),
    ('Smith Tower', (410, -215), 142),
    ('Amazon Doppler', (-190, 685), 150),
    ('Westin Seattle', (110, 595), 120),
]


def name_landmarks(city):
    used = set()
    for name, (x, z), h in LANDMARKS:
        best = None
        for i, b in enumerate(city):
            if i in used or len(b['rings']) != 1 or b.get('name'):
                continue
            c = centroid(b['rings'][0])
            dd = math.dist(c, (x, z))
            thick = 4 * abs(area(b['rings'][0])) / bm.perimeter(b['rings'][0])
            score = dd + max(0, 26 - thick) * 20
            if dd < 150 and (best is None or score < best[0]):
                best = (score, i)
        if best:
            used.add(best[1])
            city[best[1]]['name'] = name
            city[best[1]]['h'] = h


NEEDLE = (330, 1420)


def fixed_buildings():
    """the ones laid by hand: the Space Needle and the arena at Seattle Center, Pike Place Market,
    the Spheres"""
    out = []
    # the Space Needle: its shaft (city.js draws the waist, the halo and the saucer on top)
    out.append({'h': 158.0, 'rings': [ellipse(NEEDLE[0], NEEDLE[1], 6.5, 6.5, 12)], 't': 0xe8e6df, 'name': 'Space Needle'})
    # Climate Pledge Arena: low and broad under its swooping roof
    out.append({'h': 18.0, 'rings': [ellipse(230, 1485, 44, 34, 20)], 't': 0xcfd3d4, 'name': 'Climate Pledge Arena'})
    # Pike Place Market: the long hall between 1st and Western at the foot of Pike, its sign on top
    out.append({'h': 13.0, 'rings': [rect(548, 382, 472, 448)], 't': 0xd6c3a0, 'name': 'Pike Place Market'})
    # the Spheres: three glass domes in a cluster by Amazon
    for k, (dx, dz, r) in enumerate([(-75, 700, 15), (-102, 682, 12), (-80, 668, 10)]):
        out.append({'h': 2.0, 'rings': [ellipse(dx, dz, r, r, 16)], 't': 0x9fb8c4, 'name': f'The Spheres {k + 1}'})
    return out


# ---------- past the edge: the rest of the city, for the view ----------
def outside(rnd):
    """(scenery [(h, ring)], background roads [(hw, kind, pts)])"""
    scen, roads = [], []
    play = lambda p: inside(p, AREA)

    def grid(xs_, zs_, hw, hgt, fill=0.75, inset=6):
        for x in xs_:
            roads.append((hw, 0, [(x, zs_[0]), (x, zs_[-1])]))
        for z in zs_:
            roads.append((hw, 0, [(xs_[0], z), (xs_[-1], z)]))
        for i in range(len(xs_) - 1):
            for j in range(len(zs_) - 1):
                ax, bx = sorted((xs_[i], xs_[i + 1]))
                az, bz = sorted((zs_[j], zs_[j + 1]))
                ax += hw + inset
                bx -= hw + inset
                az += hw + inset
                bz -= hw + inset
                if bx - ax < 10 or bz - az < 10:
                    continue
                n = 2 if (bx - ax) * (bz - az) < 6000 else 3
                long_x = bx - ax > bz - az
                for k in range(n):
                    if rnd.random() > fill:
                        continue
                    t0, t1 = k / n, (k + 1) / n - 0.08
                    r = rect(ax + (bx - ax) * t0, az, ax + (bx - ax) * t1, bz) if long_x else rect(ax, az + (bz - az) * t0, bx, az + (bz - az) * t1)
                    c = centroid(r)
                    if play(c) or wet(c) or any(play(p) or wet(p) for p in r):
                        continue
                    h = hgt(c[0], c[1])
                    if h:
                        scen.append((round(h, 1), r))

    # east past Broadway: Capitol Hill and the Central District
    grid([-880 - 110 * i for i in range(0, 12)], [-1700 + 95 * i for i in range(0, 37)], 5,
         lambda x, z: rnd.uniform(9, 16) if z > -400 else rnd.uniform(10, 24), fill=0.8)
    # north past McGraw: the rest of Queen Anne
    grid([1300 - 110 * i for i in range(0, 14)], [2280 + 95 * i for i in range(0, 8)], 5, lambda x, z: rnd.uniform(8, 13), fill=0.8)
    # south past Atlantic: SoDo's warehouses
    grid([700 - 130 * i for i in range(0, 14)], [-1150 - 120 * i for i in range(0, 6)], 6, lambda x, z: rnd.uniform(8, 18), fill=0.7)
    # across the lake: Eastlake and Capitol Hill's north end
    grid([-1400 - 110 * i for i in range(0, 8)], [1700 + 95 * i for i in range(0, 14)], 5, lambda x, z: rnd.uniform(9, 18), fill=0.75)
    # across the bay: Magnolia
    grid([1500 + 110 * i for i in range(0, 8)], [1900 + 95 * i for i in range(0, 12)], 5, lambda x, z: rnd.uniform(8, 12), fill=0.6)
    return scen, roads


def write(out, nodes, edges, blocks, city, water, scen, lands, bg, ter):
    bm.write_js(out, nodes, edges, blocks, city, PARKS, water, [{'h': h, 'ring': r} for h, r in scen], lands, bg)
    s = open(out).read()
    body = s[s.index('export const MAP = ') + len('export const MAP = '):].rstrip().rstrip(';')
    data = json.loads(body)
    for o, b in zip(data['buildings'], city):
        if 't' in b:
            o['t'] = b['t']
        if b.get('hidden'):
            o['k'] = 'hidden'
    data['bridges'] = []
    data['fountain'] = None
    data['inclines'] = []
    data['stadiums'] = [{k: (round(v, 2) if isinstance(v, float) else v) for k, v in s.items()} for s in STADIUMS]
    data['terrain'] = ter
    data['islands'] = []
    data['needle'] = list(NEEDLE)
    with open(out, 'w') as f:
        f.write('// Jet City: Seattle, loosely, laid out by tools/design_jetcity.py.\n')
        f.write('// Coordinates are metres from 4th Avenue and Madison: x west, z north (as the game has it).\n')
        f.write('export const MAP = ')
        json.dump(data, f, separators=(',', ':'))
        f.write(';\n')


def preview(path, frame, land, blocks, city, edges):
    X0, Z1, W, H = frame
    k = 4
    im = Image.new('RGB', (W // k + 1, H // k + 1), (90, 140, 190))
    g = ImageDraw.Draw(im)
    px = lambda p: ((p[0] - X0) / RES / k, (Z1 - p[1]) / RES / k)
    L = Image.fromarray((land[::k, ::k] * 255).astype('uint8'))
    im.paste((70, 72, 78), (0, 0), mask=L)
    for b in blocks:
        g.polygon([px(p) for p in b], fill=(196, 194, 188))
    for p in PARKS:
        if p['ring']:
            g.polygon([px(q) for q in p['ring']], fill=(111, 174, 85))
    for b in city:
        t = b.get('t', 0x777777)
        for r in b['rings']:
            g.polygon([px(p) for p in r], fill=(t >> 16 & 255, t >> 8 & 255, t & 255), outline=(60, 60, 60))
    for e in edges:
        g.line([px(p) for p in e['pts']], fill=(255, 220, 0) if e['kind'] == 'alley' else (20, 20, 20), width=1)
    im = im.transpose(Image.FLIP_LEFT_RIGHT)  # (x is west: flipped, so north is up and east right)
    im.save(path)


if __name__ == '__main__':
    rnd = random.Random(1962)
    nodes, edges = bm.build_graph({k: list(v) for k, v in LINES.items()})
    deg = {}
    for e in edges:
        deg[e['a']] = deg.get(e['a'], 0) + 1
        deg[e['b']] = deg.get(e['b'], 0) + 1
    dead = [nodes[n] for n, d in deg.items() if d < 2]
    print(len(LINES), 'streets', len(nodes), 'nodes', len(edges), 'edges;', len(dead), 'dead ends', [tuple(round(v) for v in p) for p in dead])
    close = [(tuple(round(v) for v in nodes[i]), tuple(round(v) for v in nodes[j])) for i in range(len(nodes)) for j in range(i + 1, len(nodes))
             if math.dist(nodes[i], nodes[j]) < 22]
    print('nodes closer than 22 m:', close)
    frame = frame_of()
    blocks, land = raster(edges, frame)
    bl = bm.trace(blocks, frame)
    for p in PARKS:
        if p['ring'] is None:
            p['ring'] = min(bl, key=lambda r: math.dist(centroid(r), p['spot']))
    for st in STADIUMS:
        next(q for q in PARKS if q['name'] == st['name'])['ring'] = min(bl, key=lambda r: math.dist(centroid(r), (st['x'], st['z'])))
    for p in PARKS:
        pieces = bm.trace(mask_of([p['ring']], frame) & blocks, frame, min_area=200)
        p['ring'] = dp(max(pieces, key=lambda r: abs(area(r))), 0.6, True) if pieces else p['ring']
        p.pop('spot', None)
    print(len(bl), 'blocks')
    lot = bm.lot_mask(blocks, frame)
    taken = Taken()
    fixed = fixed_buildings()
    for b in fixed:
        taken.take(b['rings'])
    lot_parks = lot & ~mask_of([p['ring'] for p in PARKS], frame)
    city = fixed + lay_out(bl, lot_parks, frame, rnd, taken)
    name_landmarks(city)
    for s in STADIUMS:
        city.append({'h': 26, 'rings': [ellipse(s['x'], s['z'], s['rx'] * 1.38, s['rz'] * 1.38, 20, s['rot'])], 'hidden': True})
    print(len(city), 'buildings', [b.get('name') for b in city if b.get('name')])
    lands = [dp(l, 0.8, True) for l in bm.trace(land, frame, min_area=2000)]
    river, plaza = bm.open_ground(lot, land, frame, city, PARKS, [], [], WATER)
    scen, bgroads = outside(rnd)
    ter = terrain(random.Random(7))
    print(len(lands), 'land pieces;', len(river), 'lawns', len(plaza), 'plazas;', len(scen), 'scenery', len(bgroads), 'background roads')
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'cities', 'jetcity', 'mapdata.js')
    water = [dp(w, 0.5, True) for w in WATER]
    write(out, nodes, edges, bl, city, water, scen, lands, (bgroads, [], [], [], river, plaza, []), ter)
    print('wrote', out, os.path.getsize(out) // 1024, 'KB')
    if len(sys.argv) > 2:
        preview(sys.argv[2], frame, land, bl, city, edges)
