"""Builds cities/fogcity/mapdata.js for Fog City: San Francisco's north-east corner and its bay, laid out by
hand, loosely after the real map (for driving, not for accuracy).

    python3 tools/design_fogcity.py [out.js] [preview.png]

The plan (x is west in the game, z north):
- the grid north of Market: north-south streets from Front to Van Ness, east-west ones from Eddy
  up to North Point, square to each other, with the hills on it: Nob Hill in the middle, Russian
  Hill to the north-west (and the crooked block of Lombard down its east side), Telegraph Hill to
  the north-east with Coit Tower on top
- Market Street cutting across it on the slant from the Ferry Building, and Columbus Avenue
  across North Beach
- South of Market: a grid of its own square to Market (Mission, Howard, Folsom; 1st to 7th), the
  ballpark by the water at the end of 2nd and King
- the Embarcadero right round the waterfront, from the ballpark past the Ferry Building and up
  to Fisherman's Wharf, where it turns west as Jefferson Street to Aquatic Park
- the Bay Bridge out from the Embarcadero to an island of its own; the Golden Gate, Alcatraz and
  the far shores are the backdrop's
The hills: every crossing of the grid's lines has a height (MAP.terrain), each block of street
between two is one straight grade, the roads are level kerb to kerb and the intersections level,
as in Just Drive. Every street ends at another: no dead ends.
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


def add(*vs):
    return (sum(v[0] for v in vs), sum(v[1] for v in vs))


def mul(v, k):
    return (v[0] * k, v[1] * k)


def seg_hit(p, d, a, b):
    """where the ray p + t d crosses segment ab: (t, point) or None"""
    ex, ez = b[0] - a[0], b[1] - a[1]
    den = d[0] * ez - d[1] * ex
    if abs(den) < 1e-12:
        return None
    t = ((a[0] - p[0]) * ez - (a[1] - p[1]) * ex) / den
    s = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den
    if t > 1e-6 and -1e-9 <= s <= 1 + 1e-9:
        return t, (p[0] + d[0] * t, p[1] + d[1] * t)
    return None


def hit(p, d, poly):
    """the first point the ray from p along d meets the polyline (or None)"""
    best = None
    for a, b in zip(poly, poly[1:]):
        h = seg_hit(p, d, a, b)
        if h and (best is None or h[0] < best[0]):
            best = h
    return best[1] if best else None


def rect(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def ellipse(cx, cz, rx, rz, n=24, rot=0.0):
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, z = rx * math.cos(a), rz * math.sin(a)
        out.append((cx + x * math.cos(rot) - z * math.sin(rot), cz + x * math.sin(rot) + z * math.cos(rot)))
    return out


def offset_line(poly, d):
    """a polyline moved d metres to its left (mitred)"""
    def lnorm(a, b):
        n = norm((b[0] - a[0], b[1] - a[1]))
        return (-n[1], n[0])
    ns = [lnorm(a, b) for a, b in zip(poly, poly[1:])]
    out = []
    for i, p in enumerate(poly):
        if i == 0:
            n = ns[0]
        elif i == len(poly) - 1:
            n = ns[-1]
        else:
            m = norm((ns[i - 1][0] + ns[i][0], ns[i - 1][1] + ns[i][1]))
            c = m[0] * ns[i][0] + m[1] * ns[i][1]
            n = (m[0] / c, m[1] / c)
        out.append((p[0] + n[0] * d, p[1] + n[1] * d))
    return out


# ---------- the streets ----------
STREETS = {}  # name: (lanes along, lanes against, kind)
LINES = {}  # name#k: [(x, z)...]
BRIDGES = []


def street(name, pts, f=1, r=1, kind='street'):
    STREETS[name] = (f, r, kind)
    k = 0
    while f'{name}#{k}' in LINES:
        k += 1
    LINES[f'{name}#{k}'] = [tuple(map(float, p)) for p in pts]
    return LINES[f'{name}#{k}']


def bridge(name, pts, f=2, r=2, **kw):
    street(name, pts, f, r)
    BRIDGES.append({'name': name, 'pts': pts, 'f': f, 'r': r, **kw})


# Market Street: from the Ferry Building (F) south-west across the grid; SoMa's frame is square to it
F = (-560.0, 140.0)
U = norm((780.0, -235.0))  # along Market, away from the Ferry Building
N = (U[1], -U[0])  # square to it, into SoMa (south and a little east)


def soma(s, d):
    """a point in SoMa's frame: s along Market from the Ferry Building, d square to it"""
    return add(F, mul(U, s), mul(N, d))


def market_z(x):
    return F[1] + (x - F[0]) * U[1] / U[0]


# the waterfront: land on the left of this, west round to the north
SHORE = [soma(900, 580), soma(-20, 580), soma(-20, 120), soma(-80, 90), soma(-80, -70), soma(-20, -95),
         (-505, 470), (-330, 790), (-120, 1060), (120, 1265), (330, 1345), (980, 1345), (1030, 1405), (1600, 1405)]
# (x is west, so a line's left is its right on the map: inland is a negative offset)
EMB = offset_line(SHORE[5:11], -20)  # the Embarcadero, 20 m in from the water (to Jefferson's corner)
JEFF = offset_line(SHORE[9:14], -20)[1:]  # Jefferson Street along the north shore, on from there
# (down SoMa's waterfront it runs along s = 0, straight past the Ferry Building's pier)
EMB = [soma(0, 560), soma(0, 100), soma(0, -60)] + EMB[1:]
JEFF[0] = EMB[-1]
JEFF = [p for p in JEFF if p[0] < 1210] + [(1210, JEFF[-1][1])]  # (to Van Ness)
WATERFRONT = EMB + JEFF[1:]  # (what the streets run up to)

# the grid north of Market: x of each north-south street, z of each east-west one
XS = [(-260, 'Front Street'), (-150, 'Battery Street'), (0, 'Sansome Street'), (110, 'Montgomery Street'),
      (220, 'Kearny Street'), (330, 'Grant Avenue'), (440, 'Stockton Street'), (550, 'Powell Street'),
      (660, 'Mason Street'), (770, 'Taylor Street'), (880, 'Jones Street'), (990, 'Leavenworth Street'),
      (1100, 'Hyde Street'), (1210, 'Van Ness Avenue')]
ZS = [(-310, 'Eddy Street'), (-215, "O'Farrell Street"), (-95, 'Geary Street'), (0, 'Sutter Street'),
      (95, 'Pine Street'), (190, 'California Street'), (285, 'Clay Street'), (380, 'Washington Street'),
      (475, 'Jackson Street'), (570, 'Broadway'), (665, 'Green Street'), (760, 'Union Street'),
      (855, 'Filbert Street'), (950, 'Lombard Street'), (1045, 'Chestnut Street'), (1140, 'Bay Street'),
      (1235, 'North Point Street')]
X_VN = 1210
Z_JEFF = JEFF[1][1]
MARKET_LINE = [(F[0], F[1]), (F[0] + 3000 * U[0], F[1] + 3000 * U[1])]
BIG_X = {'Van Ness Avenue': (2, 2), 'Montgomery Street': (2, 1), 'Kearny Street': (1, 2)}
BIG_Z = {'Geary Street': (2, 2), 'Broadway': (2, 2), 'Bay Street': (2, 2), 'Pine Street': (2, 0)}

# Telegraph Hill: no grid over its top, a road over it instead, and Coit Tower in a park
TELEGRAPH = (55.0, 890.0)
# (the streets left off over it, between the cross streets either side: Sansome and Montgomery
# from Union to Chestnut, Filbert and Lombard from Battery to Kearny)
HILL_GAP = {'Sansome Street': (760, 1045), 'Montgomery Street': (760, 1045), 'Filbert Street': (-150, 220), 'Lombard Street': (-150, 220)}


def cut_by_hill(pts, name):
    if name not in HILL_GAP:
        return [pts]
    (ax, az), (bx, bz) = pts
    g0, g1 = HILL_GAP[name]
    if ax == bx:  # north-south
        return [q for q in ([(ax, az), (ax, g0)], [(ax, g1), (bx, bz)]) if q[1][1] - q[0][1] > 5]
    lo, hi = sorted((ax, bx))
    return [q for q in ([(lo, az), (g0, az)], [(g1, az), (hi, az)]) if q[1][0] - q[0][0] > 5]


MARKET = [soma(0, 0), (1210, market_z(1210))]  # (to Van Ness)
street('Market Street', MARKET, 2, 2)
street('The Embarcadero', EMB, 2, 2)
street('Jefferson Street', JEFF, 1, 1)

# north-south streets: from Market up to the Embarcadero or Jefferson
ROW_Z = [z for z, _ in ZS]
COL_X = [x for x, _ in XS]
for x, name in XS:
    z0 = market_z(x)
    # (where it would meet Market or the waterfront just short of a cross street, it stops there)
    near = [z for z in ROW_Z if 0 < z - z0 < 28]
    if near:
        z0 = near[0]
    top = hit((x, z0 + 1), (0, 1), WATERFRONT)
    near = [z for z in ROW_Z if 0 < top[1] - z < 28]
    if near:
        top = (x, near[-1])
    if name == 'Front Street':
        top = (x, 570)  # (it ends at Broadway)
    f, r = BIG_X.get(name, (1, 1))
    for piece in cut_by_hill([(x, z0), top], name):
        street(name, piece, f, r)

# east-west streets: from the Embarcadero (or Market) west to Van Ness
for z, name in ZS:
    # (whichever it meets first heading east: the waterfront, or Market)
    east = max((q for q in (hit((X_VN, z), (-1, 0), WATERFRONT), hit((X_VN, z), (-1, 0), MARKET_LINE)) if q), key=lambda q: q[0])
    near = [x for x in COL_X if 0 < x - east[0] < 28]
    if near and hit((X_VN, z), (-1, 0), WATERFRONT) == east:
        east = (near[0], z)  # (the waterfront just past a cross street: it stops at that)
    f, r = BIG_Z.get(name, (1, 1))
    if name == 'Lombard Street':
        # the crooked block, down Russian Hill between Hyde and Leavenworth: an alley of its own
        for piece in cut_by_hill([east, (990, z)], name):
            street(name, piece, f, r)
        street(name, [(1100, z), (X_VN, z)], f, r)
        bends = [(1100, z), (1092, z), (1082, z + 13), (1068, z - 13), (1054, z + 13), (1040, z - 13), (1026, z + 13), (1012, z - 13), (998, z), (990, z)]
        street('The Crooked Street', bends, 1, 1, 'alley')
        continue
    for piece in cut_by_hill([east, (X_VN, z)], name):
        street(name, piece, f, r)

# Columbus Avenue: on the slant across North Beach, from Jackson up to Taylor, crossing every street
# halfway along a block (so never close to a corner)
street('Columbus Avenue', [(275, 475), (770, 475 + 95 / 110 * 495)], 1, 1)
# up and over Telegraph Hill: from Kearny and Lombard round past Coit Tower and down to Sansome and Union
TH = [(220, 950), (170, 975), (120, 970), (85, 945), (60, 905), (40, 860), (20, 820), (0, 790), (0, 760)]
street('Telegraph Hill Boulevard', TH, 1, 1)

# South of Market: along Market, and square to it
SOMA_D = [(130, 'Mission Street', (2, 2)), (260, 'Howard Street', (2, 1)), (390, 'Folsom Street', (1, 2))]
SOMA_S = [(200, 'Beale Street'), (365, '1st Street'), (520, '2nd Street'), (792, '3rd Street'), (1010, '4th Street'),
          (1230, '5th Street'), (1450, '6th Street'), (1660, '7th Street')]
S_EMB = 0  # (the Embarcadero runs down SoMa's waterfront along s = 0)
D_KING = 560
for d, name, (f, r) in SOMA_D:
    street(name, [soma(S_EMB, d), soma(1660, d)], f, r)
street('King Street', [soma(S_EMB, D_KING), soma(792, D_KING)], 2, 2)
for s, name in SOMA_S:
    d1 = D_KING if s in (520, 792) else 390
    big = s in (792, 1010)
    street(name, [soma(s, 0), soma(s, d1)], 2 if big else 1, 2 if big else 1)

# the Bay Bridge: out from the Embarcadero at Folsom to the island
ISLE_S0, ISLE_S1, ISLE_D0, ISLE_D1 = -700, -1110, 200, 580
a = soma(S_EMB, 390)
b = soma(ISLE_S0 - 20, 390)
bridge('Bay Bridge', [a, b], 2, 2, kind='suspension')
ISLAND = [soma(ISLE_S0, ISLE_D0 - 20), soma(ISLE_S1, ISLE_D0 - 20), soma(ISLE_S1, ISLE_D1 + 20), soma(ISLE_S0, ISLE_D1 + 20)]
IS0, IS1, ID0, ID1 = ISLE_S0 - 20, ISLE_S1 + 20, ISLE_D0, ISLE_D1
street('Avenue of the Palms', [soma(IS0, ID0), soma(IS0, ID1)], 1, 1)
street('Avenue M', [soma(IS1, ID0), soma(IS1, ID1)], 1, 1)
street('Clipper Cove Way', [soma(IS0, ID0), soma(IS1, ID0)], 1, 1)
street('Gateview Avenue', [soma(IS0, ID1), soma(IS1, ID1)], 1, 1)
street('Avenue D', [soma((IS0 + IS1) / 2, ID0), soma((IS0 + IS1) / 2, ID1)], 1, 1)
street('9th Street', [soma(IS0, 390), soma(IS1, 390)], 1, 1)

bm.STREETS = STREETS

# ---------- the play area ----------
EDGE_W = X_VN + 28  # past Van Ness: the barrier
# (past 7th the edge runs along Market's far side, the whole street and its sidewalk in town:
# not down the middle of it)
MARKET_SIDE = 15
AREA = [(EDGE_W, 1500), soma((EDGE_W - F[0] - N[0] * MARKET_SIDE) / U[0], MARKET_SIDE)]
AREA += [soma(1660 + 28, MARKET_SIDE), soma(1660 + 28, 390 + 26), soma(792 + 26, 390 + 26), soma(792 + 26, D_KING + 26)]
AREA += [soma(900, 700), soma(-1300, 900), soma(-1300, -200), (-1100, 1500)]
bm.AREA = AREA
WATER_POLY = SHORE + [(3000, 1405), (3000, 6000), (-6000, 6000), (-6000, -4000), soma(900, 4000), soma(900, 700)]
WATER = [WATER_POLY]
ISLANDS = [ISLAND]

# ---------- the parks, the stadium ----------
STADIUMS = [
    # the ballpark, open toward the water at the end of 2nd and King
    {'name': 'Oracle Park', 'kind': 'ball', 'rx': 52, 'rz': 46},
]
_c = soma((S_EMB + 520) / 2 + 30, (390 + D_KING) / 2)
STADIUMS[0].update({'x': _c[0], 'z': _c[1], 'rot': math.atan2(U[1], U[0]) + math.pi / 2})
PARKS = [
    {'name': 'Union Square', 'ring': None, 'spot': (495, -47)},
    {'name': 'Portsmouth Square', 'ring': None, 'spot': (275, 332)},
    {'name': 'Washington Square', 'ring': None, 'spot': (495, 807)},
    {'name': 'Huntington Park', 'ring': None, 'spot': (715, 237)},
    {'name': 'Civic Center Plaza', 'ring': None, 'spot': (1155, -335)},
    {'name': 'Pioneer Park', 'ring': ellipse(TELEGRAPH[0], TELEGRAPH[1], 112, 112, 28)},
    {'name': 'Aquatic Park', 'ring': [(EDGE_W, Z_JEFF + 8), (1000, Z_JEFF + 8), (1000, 1420), (EDGE_W, 1420)]},
] + [{'name': s['name'], 'ring': ellipse(s['x'], s['z'], s['rx'] * 1.45, s['rz'] * 1.45, 28, s['rot'])} for s in STADIUMS]


# ---------- the hills ----------
HILLS = [
    # (x, z, radius, height): steep, as the real ones are (grades of 15-25% between the crests,
    # enough to throw you at speed)
    (720, 240, 230, 74),  # Nob Hill
    (1150, 930, 175, 80),  # Russian Hill
    (TELEGRAPH[0], TELEGRAPH[1], 120, 76),  # Telegraph Hill
    (1150, 520, 160, 34),  # Pacific Heights' near end
    (1650, 600, 260, 62),  # and Pacific Heights itself, past Van Ness
]


def shore_dist(p):
    best = 1e9
    for a, b in zip(SHORE, SHORE[1:]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)))
        best = min(best, math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t))
    return best


def hill_h(x, z, rnd):
    h = sum(hh * math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (2 * r * r)) for hx, hz, r, hh in HILLS)
    if inside((x, z), WATER_POLY):
        return 0.0
    # (down to the water's level along the waterfront, and to Market's: dead flat within 200 m
    # of the water and 60 m of Market, so with the grid's lines a block apart everything within
    # 50 m or so of either is at 0, the bank walls and the bridges with it)
    sm = lambda v: v * v * (3 - 2 * v)
    t = sm(min(1.0, max(0.0, (shore_dist((x, z)) - 140) / 110)))
    m = sm(min(1.0, max(0.0, (z - market_z(x) - 60) / 140)))
    h = h * t * m
    return round(max(0.0, h + (rnd.uniform(-1, 1) * 1.2 if h > 4 else 0)), 2)


def terrain(rnd):
    """the grid the ground's height is laid on: the lines of the streets (with one more each side
    to hold it flat past them), each with its half width, and the height at each crossing"""
    hw = lambda big, n: bm.half_width({'kind': 'street', 'f': big.get(n, (1, 1))[0], 'r': big.get(n, (1, 1))[1]})
    xs = [(-900, 0.0)] + [(x, hw(BIG_X, n)) for x, n in XS] + [(1600, 0.0)]
    zs = [(-900, 0.0), (-450, 0.0)] + [(z, hw(BIG_Z, n)) for z, n in ZS] + [(round(Z_JEFF, 1), 4.9), (1600, 0.0)]
    h = [[hill_h(x, z, rnd) if -900 < x <= 1600 and -450 < z < 1600 else 0.0 for z, _ in zs] for x, _ in xs]
    # (and any cell of the grid that comes within 35 m of the water dead flat, all four corners:
    # so the waterfront, its walls and the bridges' feet are all exactly at 0)
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            x0, x1, z0, z1 = xs[i][0], xs[i + 1][0], zs[j][0], zs[j + 1][0]
            near = any(inside(p, WATER_POLY) for p in ((x0, z0), (x1, z0), (x0, z1), (x1, z1)))
            if not near:
                for a, b in zip(SHORE, SHORE[1:]):
                    for k in range(21):
                        q = (a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20)
                        if x0 - 35 < q[0] < x1 + 35 and z0 - 35 < q[1] < z1 + 35:
                            near = True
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
    return mask_of(WATER, frame) & ~mask_of(ISLANDS, frame)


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
    return L & ~R, L


# ---------- the buildings ----------
BRICK = [0xb9775e, 0xc98a6e, 0xa8644e, 0xd8c0a4, 0x9a5a48, 0xc6a487]
STONE = [0xd8c0a4, 0xc6c3bb, 0xe6d8c4, 0xe9e2d6, 0xa9a49c, 0xcfc6b4]
GLASS = [0x8aa0b4, 0x6e7c8c, 0x9aa7b0, 0x7c8a8a, 0xa39a8c, 0x7f98ab, 0x5f6f80]
# the painted wooden houses: pastels, and a few deeper colours among them
PASTEL = [0xf2d0c4, 0xc9dfe6, 0xf3e3b0, 0xd5e6c8, 0xe8cfe0, 0xf6f0e4, 0xbcd3e8, 0xf0c9a0, 0xd9c9ea, 0xa8cbb8, 0xe7b7a8, 0xfae7c8]
STUCCO = [0xf2ead8, 0xe9dcc2, 0xdfd3bf, 0xf4e6cf, 0xe2c7a6, 0xd8d8cc]
CHINA = [0xc94a3a, 0xe6c26a, 0xe9dcc2, 0x4f8a64, 0xd8b48a, 0xb8483c, 0xf0e0c0]
SHEDS = [0x9aa3a8, 0x7f8c8d, 0xb7b0a2, 0x8e8a7e, 0xa8644e]


def soma_coords(x, z):
    dx, dz = x - F[0], z - F[1]
    return dx * U[0] + dz * U[1], dx * N[0] + dz * N[1]


def district(x, z):
    s, d = soma_coords(x, z)
    if s < -300:
        return 'island'
    if z < market_z(x) - 5:
        return 'soma'
    if z > 1150:
        return 'wharf'
    if x < 230 and z < 620:
        return 'fidi'
    if z < 95:
        return 'union'
    if x < 500 and z < 620:
        return 'chinatown'
    if x >= 900 or (x >= 800 and z >= 620):
        return 'heights'
    if z < 620:
        return 'nob'
    return 'northbeach'


STYLE = {
    # parcel width range, gap between, height range, tints, depth share of the row
    'fidi': ((30, 46), (6, 12), (40, 150), GLASS + STONE[:3], 0.75),
    'soma': ((28, 46), (4, 10), (14, 45), BRICK + GLASS[:3] + STONE[:2], 0.85),
    'union': ((20, 34), (1, 4), (16, 40), STONE + BRICK[:3], 0.9),
    'chinatown': ((12, 20), (0.5, 2), (10, 20), CHINA, 0.9),
    'nob': ((24, 40), (3, 8), (18, 48), STONE + STUCCO[:2], 0.85),
    'northbeach': ((11, 17), (0.5, 1.5), (9, 15), STUCCO + PASTEL[:5], 0.85),
    'heights': ((11, 15), (0.6, 1.5), (9, 14), PASTEL, 0.8),
    'wharf': ((30, 48), (8, 16), (7, 13), BRICK + SHEDS, 0.85),
    'island': ((34, 50), (10, 18), (8, 14), SHEDS, 0.8),
}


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
    # (2 * area / perimeter: about the thickness of the thinnest arm, for an L or a T)
    return all(min_width(r) >= MIN_W and 2 * abs(area(r)) / bm.perimeter(r) >= MIN_W / 2 for r in rings)


def lay_out(blocks, lot, frame, rnd, taken):
    """buildings for every block: a row (or two, back to back) of lots along its long side"""
    city = []
    for b in blocks:
        cx, cz = centroid(b)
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
        built = 0
        # rows of about 40 m deep: one, two back to back, or more for a deep block (the inner ones
        # back lots, reached from nowhere: it's only for the look)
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
                if e - (e - w) < 6:
                    continue
                fitted = bm.fit_to_lot(r, lot, frame)
                fitted = [q for q in fitted if inside(centroid(q), b) and abs(area(q)) > 40]
                if not fitted or not taken.free(fitted):
                    continue
                taken.take(fitted)
                h = rnd.uniform(*hr)
                if d == 'fidi' and rnd.random() < 0.35:
                    h *= 0.4
                thick = min(2 * abs(area(q)) / bm.perimeter(q) for q in fitted) * 2
                h = min(h, max(9.0, 5 * thick))
                t = rnd.choice(tints)
                if not wide_enough(fitted):
                    continue  # (a sliver: left open, as plaza)
                city.append({'h': round(h, 1), 'rings': fitted, 't': t})
                built += sum(abs(area(r)) for r in fitted)
        if os.environ.get('EMPTY') and built < 0.2 * abs(area(b)) and abs(area(b)) > 1500:
            print('  sparse block', d, (round(cx), round(cz)), 'area', round(abs(area(b))), 'built', round(built), 'span', round(span))
    return city


# the landmarks: the stoutest near each spot takes the name (and a height)
LANDMARKS = [
    ('Transamerica Pyramid', (160, 430), 250),
    ('Salesforce Tower', soma(400, 190), 300),
    ('555 California Street', (90, 230), 220),
    ('Four Embarcadero Center', (-260, 330), 170),
    ('One Embarcadero Center', (-120, 320), 150),
    ('Millennium Tower', soma(480, 70), 185),
    ('181 Fremont', soma(330, 220), 200),
    ('Russ Building', (60, 120), 110),
    ('Fairmont Hotel', (690, 300), 36),
    ('Mark Hopkins Hotel', (610, 230), 52),
    ('Palace Hotel', soma(700, 70), 34),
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


def fixed_buildings():
    """the ones laid by hand: the Ferry Building on its pier, City Hall, Coit Tower, Ghirardelli"""
    out = []
    # the Ferry Building: long and low along the water, its clock tower in the middle
    fb = [soma(-28, -55), soma(-28, 80), soma(-68, 80), soma(-68, -55)]
    out.append({'h': 14.0, 'rings': [fb], 't': 0xe6dcc6, 'name': 'Ferry Building'})
    # City Hall: across the plaza, its dome over the middle
    out.append({'h': 22.0, 'rings': [rect(1182, -352, 1122, -321)], 't': 0xe3ddd0, 'name': 'City Hall'})
    # Coit Tower: a fluted column on Telegraph Hill's top
    out.append({'h': 54.0, 'rings': [ellipse(TELEGRAPH[0] + 18, TELEGRAPH[1] - 4, 5.5, 5.5, 12)], 't': 0xe9e1cf, 'name': 'Coit Tower'})
    # Ghirardelli Square: brick, on the slope above Aquatic Park
    out.append({'h': 16.0, 'rings': [rect(1180, 1252, 1112, 1300)], 't': 0xa8644e, 'name': 'Ghirardelli Square'})
    return out


# ---------- past the edge: the rest of the city, for the view ----------
def outside(rnd):
    """(scenery [(h, ring)], background roads [(hw, kind, pts)])"""
    scen, roads = [], []
    play = lambda p: inside(p, AREA)
    wet = lambda p: inside(p, WATER_POLY) and not inside(p, ISLAND)

    def grid(xs_, zs_, hw, hgt, fill=0.75, inset=6, frame=None):
        T = frame or (lambda a, b: (a, b))
        for x in xs_:
            roads.append((hw, 0, [T(x, zs_[0]), T(x, zs_[-1])]))
        for z in zs_:
            roads.append((hw, 0, [T(xs_[0], z), T(xs_[-1], z)]))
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
                    r = [T(*p) for p in r]
                    c = centroid(r)
                    if play(c) or wet(c) or any(play(p) or wet(p) for p in r):
                        continue
                    h = hgt(c[0], c[1])
                    if h:
                        scen.append((round(h, 1), r))

    # west past Van Ness: Pacific Heights, the Western Addition, the Marina
    grid([1320 + 110 * i for i in range(0, 14)], [-1100 + 95 * i for i in range(0, 27)], 5,
         lambda x, z: rnd.uniform(9, 16) if z > -400 else rnd.uniform(10, 28), fill=0.8)
    # South of Market past 7th and Folsom, and Mission Bay over the channel
    grid([1700 + 200 * i for i in range(0, 8)], [0 + 130 * i for i in range(-1, 8)], 5, lambda x, z: rnd.uniform(12, 30), fill=0.7,
         frame=lambda s, d: soma(s, d))
    grid([400 + 180 * i for i in range(0, 8)], [740 + 130 * i for i in range(0, 8)], 5, lambda x, z: rnd.uniform(14, 40), fill=0.65,
         frame=lambda s, d: soma(s, d))
    return scen, roads


def write(out, nodes, edges, blocks, city, water, scen, lands, bg, bridges, ter):
    bm.write_js(out, nodes, edges, blocks, city, PARKS, water, [{'h': h, 'ring': r} for h, r in scen], lands, bg)
    s = open(out).read()
    body = s[s.index('export const MAP = ') + len('export const MAP = '):].rstrip().rstrip(';')
    data = json.loads(body)
    for o, b in zip(data['buildings'], city):
        if 't' in b:
            o['t'] = b['t']
        if b.get('hidden'):
            o['k'] = 'hidden'
    data['bridges'] = bridges
    data['fountain'] = None
    data['inclines'] = []
    data['stadiums'] = [{k: (round(v, 2) if isinstance(v, float) else v) for k, v in s.items()} for s in STADIUMS]
    data['terrain'] = ter
    data['frame'] = {'F': [round(F[0], 2), round(F[1], 2)], 'U': [round(U[0], 5), round(U[1], 5)]}
    data['islands'] = [[round(v, 1) for p in ISLAND for v in p]]
    with open(out, 'w') as f:
        f.write('// Fog City: San Francisco, loosely, laid out by tools/design_fogcity.py.\n')
        f.write('// Coordinates are metres from Sansome and Sutter: x west, z north (as the game has it).\n')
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
    rnd = random.Random(1906)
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
    bridges = []
    wet = wet_mask(frame)
    for br in BRIDGES:
        (ax, az), (bx, bz) = br['pts'][0], br['pts'][-1]
        ux, uz = norm((bx - ax, bz - az))
        hw = (br['f'] + br['r']) * bm.LANE / 2 + bm.PARK + 1.0
        L = math.dist((ax, az), (bx, bz))
        strip = turned(ax, az, ux, uz, -4, L + 4, -hw, hw)
        grow = mask_of([strip], frame) & wet
        g2 = grow.copy()
        g2[1:, :] |= grow[:-1, :]
        g2[:-1, :] |= grow[1:, :]
        g2[:, 1:] |= grow[:, :-1]
        g2[:, :-1] |= grow[:, 1:]
        g2 &= mask_of([strip], frame)
        piece = max(bm.trace(g2, frame, min_area=200), key=len)
        lands.append(dp(piece, 0.4, True))
        bridges.append({'n': br['name'], 'a': [round(ax, 2), round(az, 2)], 'b': [round(bx, 2), round(bz, 2)], 'hw': round(hw, 2), 'k': br.get('kind', 'girder')})
    river, plaza = bm.open_ground(lot, land, frame, city, PARKS, [], [], WATER)
    scen, bgroads = outside(rnd)
    ter = terrain(random.Random(7))
    print(len(lands), 'land pieces;', len(river), 'lawns', len(plaza), 'plazas;', len(scen), 'scenery', len(bgroads), 'background roads')
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'cities', 'fogcity', 'mapdata.js')
    water = [dp(w, 0.5, True) for w in WATER]
    write(out, nodes, edges, bl, city, water, scen, lands, (bgroads, [], [], [], river, plaza, []), bridges, ter)
    print('wrote', out, os.path.getsize(out) // 1024, 'KB')
    if len(sys.argv) > 2:
        preview(sys.argv[2], frame, land, bl, city, edges)
