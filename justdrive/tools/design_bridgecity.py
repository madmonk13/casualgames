"""Builds cities/bridgecity/mapdata.js for Bridge City: Pittsburgh's downtown and its rivers, laid out by hand,
loosely after the real map (for driving, not for accuracy).

    python3 tools/design_bridgecity.py [out.js]

The plan (x is west in the game, z north):
- the Golden Triangle: the wedge between the Allegheny (north) and the Mon (south), the Point
  and its park at the tip where they meet to make the Ohio. Two street grids, one square to each
  river, meet along Liberty Avenue. Fort Duquesne Boulevard and Fort Pitt Boulevard run along the
  banks; Commonwealth Place closes them off at the Point; the Crosstown at the other end
- the Strip (and Uptown south of it), carrying on east between the rivers
- the North Shore across the Allegheny: the two stadiums, then offices and the North Side
- the South Side across the Mon: Station Square, Carson Street, and Mount Washington's wall
  straight up behind it (the backdrop's)
- the bridges, all drivable, all yellow: the Three Sisters (6th, 7th and 9th Streets), the Fort
  Duquesne and the 16th Street over the Allegheny; the Fort Pitt, Smithfield Street, Liberty and
  Birmingham over the Mon
Every street ends at another street: no dead ends. The streets become a graph and the blocks are
traced from what's left of the land, as build_map.py does it for real map data; the buildings
are laid out on the blocks lot by lot. Each bridge is a land piece of its own over the water.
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

# ---------- the rivers ----------
# each bank, west to east (x falling)
A_S = [(700, 30), (-400, 330), (-2300, 567.5)]  # the Allegheny's south bank (downtown's north edge)
A_N = [(2300, 420), (900, 300), (-400, 560), (-2300, 797.5)]  # its north bank (the North Shore), then the Ohio's
M_N = [(700, -30), (-400, -290), (-2300, -456.25)]  # the Mon's north bank (downtown's south edge)
M_S = [(2300, -420), (900, -260), (-400, -520), (-2300, -686.25)]  # its south bank (the South Side), then the Ohio's
POINT = [(725, 22), (738, 10), (742, 0), (738, -10), (725, -22)]
RIVERS = [(2300, 420), (900, 300), (-400, 560), (-2300, 797.5),
          (-2300, 567.5), (-400, 330), (700, 30)] + POINT + [
          (700, -30), (-400, -290), (-2300, -456.25),
          (-2300, -686.25), (-400, -520), (900, -260), (2300, -420)]
WATER = [RIVERS]


def z_on(poly, x):
    """the bank's z at x"""
    for (xa, za), (xb, zb) in zip(poly, poly[1:]):
        if min(xa, xb) - 1e-6 <= x <= max(xa, xb) + 1e-6:
            return za + (zb - za) * (x - xa) / (xb - xa)
    raise ValueError(x)


def norm(v):
    l = math.hypot(*v)
    return (v[0] / l, v[1] / l)


def north_normal(a, b):
    n = norm((b[1] - a[1], a[0] - b[0]))
    return n if n[1] > 0 else (-n[0], -n[1])


def offset(poly, d):
    """the bank moved d metres north (negative: south), mitred at the bends"""
    ns = [north_normal(a, b) for a, b in zip(poly, poly[1:])]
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


def clip_x(poly, xa, xb):
    """the part of a west-to-east polyline from x = xa east to x = xb (xa > xb)"""
    out = [(xa, z_on(poly, xa))]
    out += [p for p in poly if xb < p[0] < xa]
    out.append((xb, z_on(poly, xb)))
    return out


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
    """the first point the ray from p along d meets the polyline"""
    best = None
    for a, b in zip(poly, poly[1:]):
        h = seg_hit(p, d, a, b)
        if h and (best is None or h[0] < best[0]):
            best = h
    if best is None:
        raise ValueError(f'no hit from {p} along {d}')
    return best[1]


def cross_at(P, Q):
    """where polyline P first crosses polyline Q: (index of P's segment, point)"""
    for i, (a, b) in enumerate(zip(P, P[1:])):
        d = (b[0] - a[0], b[1] - a[1])
        for c, e in zip(Q, Q[1:]):
            h = seg_hit(a, d, c, e)
            if h and h[0] <= 1 + 1e-9:
                return i, h[1]
    return None


def from_cross(P, Q):
    """P from where it crosses Q on"""
    i, pt = cross_at(P, Q)
    return [pt] + P[i + 1:]


def to_cross(P, Q):
    """P up to where it crosses Q"""
    i, pt = cross_at(P, Q)
    return P[:i + 1] + [pt]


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
BRIDGES = []  # {name, pts, sisters?, arch?}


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


X_POINT = 470  # Commonwealth Place
X_CROSS = -400  # the Crosstown
X_EAST = -1120  # 28th Street, the Strip's far end
X_EDGE = -1145  # and the edge of town past it

# downtown and the Strip, along the banks
FDB = offset(A_S, -20)
FPB = offset(M_N, 20)
LIB = [(X_POINT, 0), (X_CROSS, 20), (X_EAST, 170)]
street('Liberty Avenue', LIB, 2, 2)
street('Fort Duquesne Boulevard', clip_x(FDB, X_POINT, X_CROSS), 2, 2)
street('Smallman Street', clip_x(FDB, X_CROSS, X_EAST), 1, 1)
street('Fort Pitt Boulevard', clip_x(FPB, X_POINT, X_CROSS), 2, 2)
street('Second Avenue', clip_x(FPB, X_CROSS, X_EAST), 1, 1)
penn = clip_x(offset(A_S, -115), 600, X_EAST)
street('Penn Avenue', from_cross(penn, LIB), 1, 1)
fifth = clip_x(offset(M_N, 225), 600, X_EAST)
street('Fifth Avenue', from_cross(fifth, LIB), 1, 1)
forbes = clip_x(offset(M_N, 150), 600, X_EAST)
street('Forbes Avenue', from_cross(forbes, LIB), 1, 1)
z_fifth_e = z_on(offset(M_N, 225), X_EAST)
street('Centre Avenue', [(X_CROSS, (20 + z_on(offset(M_N, 225), X_CROSS)) / 2), (X_EAST, (170 + z_fifth_e) / 2)], 1, 1)
street('Commonwealth Place', [(X_POINT, z_on(FDB, X_POINT)), (X_POINT, 0), (X_POINT, z_on(FPB, X_POINT))], 2, 2)
street('Crosstown Boulevard', [(X_CROSS, z_on(FDB, X_CROSS)), (X_CROSS, z_on(FPB, X_CROSS))], 2, 2)

# the cross streets: square to the Allegheny north of Liberty, to the Mon south of it
N_A = north_normal(*A_S[:2])
S_M = tuple(-v for v in north_normal(*M_N[:2]))
CROSS = [  # x on Liberty, north name, south name
    (400, 'Stanwix Street', 'Stanwix Street'),
    (270, '6th Street', 'Market Street'),
    (180, '7th Street', 'Wood Street'),
    (70, '9th Street', 'Smithfield Street'),
    (-45, '10th Street', 'Grant Street'),
    (-165, '11th Street', 'Ross Street'),
    (-285, '12th Street', 'Washington Place'),
]
FOOT_N, FOOT_S = {}, {}  # where each meets its boulevard
for x, nn, sn in CROSS:
    L = (x, z_on(LIB, x))
    a = hit(L, N_A, FDB)
    b = hit(L, S_M, FPB)
    big = nn in ('6th Street', '7th Street', '9th Street') or sn == 'Grant Street'
    street(nn, [L, a], 1, 1)
    street(sn, [L, b], 2 if big else 1, 2 if big else 1)
    FOOT_N[nn], FOOT_S[sn] = a, b
# the Boulevard of the Allies ends at Stanwix (it would meet Liberty too near the Point)
blvd = clip_x(offset(M_N, 85), 600, X_EAST)
street('Boulevard of the Allies', from_cross(blvd, LINES['Stanwix Street#1']), 2, 2)

# the Strip's cross streets: straight across between the rivers
STRIP = [(-520, '14th Street'), (-640, '16th Street'), (-760, '18th Street'), (-880, '21st Street'),
         (-1000, '24th Street'), (X_EAST, '28th Street')]
for x, n in STRIP:
    street(n, [(x, z_on(FDB, x)), (x, z_on(FPB, x))], 1, 1)

# the North Shore, along the bank
NSD = offset(A_N, 20)
X_NW = 880  # Allegheny Avenue
GRS, REED, RIDGE = offset(A_N, 125), offset(A_N, 240), offset(A_N, 345)
NORTH_EDGE = offset(A_N, 368)
N_AN = north_normal(*A_N[1:3])
N_AN2 = north_normal(*A_N[2:4])


def north_up(p):
    """a North Shore cross street from p on the riverside up to Ridge Avenue"""
    return [p, hit(p, N_AN if p[0] > -400 else N_AN2, RIDGE)]


# the Three Sisters and the Fort Duquesne Bridge land on it; so does the 16th Street Bridge
LAND_N = {}
for nn, cont in (('6th Street', 'Federal Street'), ('7th Street', 'Sandusky Street'), ('9th Street', 'Anderson Street')):
    a = FOOT_N[nn]
    b = hit(a, N_A, NSD)
    bridge({'6th Street': 'Roberto Clemente Bridge', '7th Street': 'Andy Warhol Bridge', '9th Street': 'Rachel Carson Bridge'}[nn],
           [a, b], 1, 1, sisters=True)
    LAND_N[cont] = b
j_fdb = (X_POINT, z_on(FDB, X_POINT))
tgt = (630, z_on(NSD, 630))
bridge('Fort Duquesne Bridge', [j_fdb, tgt], 2, 2, arch=True)
LAND_N['Art Rooney Avenue'] = tgt
a16 = (-640, z_on(FDB, -640))
b16 = hit(a16, north_normal(*A_S[1:3]), NSD)
bridge('16th Street Bridge', [a16, b16], 1, 1)
X_NE = b16[0]  # Chestnut Street, the North Shore's east end
street('Chestnut Street', [b16, (X_NE, z_on(RIDGE, X_NE))], 1, 1)
street('Allegheny Avenue', [(X_NW, z_on(NSD, X_NW)), (X_NW, z_on(RIDGE, X_NW))], 1, 1)
street('North Shore Drive', clip_x(NSD, X_NW, X_NE), 2, 2)
street('Reedsdale Street', clip_x(REED, X_NW, X_NE), 1, 1)
street('Ridge Avenue', clip_x(RIDGE, X_NW, X_NE), 1, 1)
for n, p in LAND_N.items():
    street(n, north_up(p), 1, 1)
# General Robinson Street: east of the stadiums only
x_fed = LAND_N['Federal Street'][0]
street('General Robinson Street', from_cross(clip_x(GRS, X_NW, X_NE), LINES['Federal Street#0']), 1, 1)
for x, n in ((80, 'Madison Avenue'), (-50, 'East Street'), (-180, 'Cedar Avenue'), (-310, 'Middle Street'),
             (-440, 'Heinz Street'), (-570, 'Spring Garden Avenue')):
    street(n, north_up((x, z_on(NSD, x))), 1, 1)

# the South Side, along the bank
SSD = offset(M_S, -20)
CARSON, SARAH = offset(M_S, -100), offset(M_S, -185)
SOUTH_EDGE = offset(M_S, -207)
X_SW = 630  # the West End's way out
S_MS = tuple(-v for v in north_normal(*M_S[1:3]))
S_MS2 = tuple(-v for v in north_normal(*M_S[2:4]))


def south_down(p):
    return [p, hit(p, S_MS if p[0] > -400 else S_MS2, SARAH)]


LAND_S = {}
j_fpb = (X_POINT, z_on(FPB, X_POINT))
tgt = (555, z_on(SSD, 555))
bridge('Fort Pitt Bridge', [j_fpb, tgt], 2, 2, arch=True)
LAND_S['Wabash Street'] = tgt
for sn, bn, cont in (('Smithfield Street', 'Smithfield Street Bridge', 'Arlington Avenue'), ('Grant Street', 'Liberty Bridge', 'South 10th Street')):
    a = FOOT_S[sn]
    b = hit(a, S_M, SSD)
    bridge(bn, [a, b], 1, 1) if sn == 'Smithfield Street' else bridge(bn, [a, b], 2, 2)
    LAND_S[cont] = b
a_b = (-880, z_on(FPB, -880))
b_b = hit(a_b, tuple(-v for v in north_normal(*M_N[1:3])), SSD)
bridge('Birmingham Bridge', [a_b, b_b], 2, 2)
LAND_S['South 22nd Street'] = b_b
street('West End Way', [(X_SW, z_on(SSD, X_SW)), (X_SW, z_on(SARAH, X_SW))], 1, 1)
street('South 27th Street', [(X_EAST, z_on(SSD, X_EAST)), (X_EAST, z_on(SARAH, X_EAST))], 1, 1)
street('Station Square Drive', clip_x(SSD, X_SW, X_EAST), 2, 2)
street('Carson Street', clip_x(CARSON, X_SW, X_EAST), 2, 2)
street('Sarah Street', clip_x(SARAH, X_SW, X_EAST), 1, 1)
for n, p in LAND_S.items():
    street(n, south_down(p), 1, 1)
taken = [p[0] for p in LAND_S.values()]
for x, n in ((330, 'Terminal Way'), (-140, 'South 12th Street'), (-260, 'South 14th Street'), (-380, 'South 15th Street'),
             (-500, 'South 17th Street'), (-620, 'South 18th Street'), (-740, 'South 20th Street'), (-1000, 'South 24th Street')):
    if all(abs(x - t) > 45 for t in taken):
        street(n, south_down((x, z_on(SSD, x))), 1, 1)

bm.STREETS = STREETS

# ---------- the play area ----------
X_NWE = 905
AREA = ([(X_NWE, z_on(NORTH_EDGE, X_NWE))] + clip_x(NORTH_EDGE, X_NWE, X_NE - 25)[1:] +
        [(X_NE - 25, z_on(A_N, X_NE - 25) - 40), (X_EDGE, z_on(A_S, X_EDGE) + 40), (X_EDGE, z_on(SOUTH_EDGE, X_EDGE))] +
        clip_x(SOUTH_EDGE, 655, X_EDGE)[::-1][:-1] + [(655, z_on(SOUTH_EDGE, 655)), (655, z_on(M_S, 655) + 60), (X_NWE, -230)])
bm.AREA = AREA

# ---------- the parks, the stadiums ----------
x_rooney = LAND_N['Art Rooney Avenue'][0]
STADIUMS = [
    # Acrisure Stadium (a bowl, open at the end toward the Point) and PNC Park (a ballpark,
    # open to the river and downtown), each on a block of its own
    {'name': 'Acrisure Stadium', 'x': (X_NW + x_rooney) / 2, 'kind': 'bowl', 'rx': 74, 'rz': 52},
    {'name': 'PNC Park', 'x': (x_rooney + x_fed) / 2, 'kind': 'ball', 'rx': 64, 'rz': 58},
]
for s in STADIUMS:
    s['z'] = (z_on(NSD, s['x']) + z_on(REED, s['x'])) / 2
    s['rot'] = math.atan2(A_N[1][1] - A_N[2][1], A_N[1][0] - A_N[2][0])  # (along the river)
PARKS = [
    {'name': 'Point State Park', 'ring': [(X_POINT + 12, 140), (760, 30), (760, -30), (X_POINT + 12, -140)]},
    {'name': 'Market Square', 'ring': None},  # (filled in from the blocks, below)
    {'name': 'Allegheny Landing', 'ring': [(LAND_N['Anderson Street'][0] - 14, z_on(A_N, 200) - 5), (60, z_on(A_N, 60) - 5),
                                          (60, z_on(NSD, 60) - 9), (LAND_N['Anderson Street'][0] - 14, z_on(NSD, LAND_N['Anderson Street'][0]) - 9)]},
    {'name': 'Mellon Square', 'ring': None},
] + [{'name': s['name'], 'ring': ellipse(s['x'], s['z'], s['rx'] * 1.45, s['rz'] * 1.45, 28, s['rot'])} for s in STADIUMS]


# ---------- the raster: land, streets, blocks ----------
def frame_of():
    xs = [p[0] for p in AREA]
    zs = [p[1] for p in AREA]
    X0, Z1 = min(xs) - 5, max(zs) + 5
    return X0, Z1, int((max(xs) + 5 - X0) / RES), int((Z1 - min(zs) + 5) / RES)


def mask_of(polys, frame, lines=()):
    X0, Z1, W, H = frame
    im = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(im)
    for r in polys:
        g.polygon([((p[0] - X0) / RES, (Z1 - p[1]) / RES) for p in r], fill=255)
    return np.array(im) > 0


def raster(edges, frame):
    X0, Z1, W, H = frame
    px = lambda p: ((p[0] - X0) / RES, (Z1 - p[1]) / RES)
    L = mask_of([AREA], frame) & ~mask_of(WATER, frame)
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
BRICK = [0xb9775e, 0xc98a6e, 0xa8644e, 0xd8c0a4, 0x9a5a48, 0xc6a487, 0xb8836a]
STONE = [0xd8c0a4, 0xc6c3bb, 0xe6d8c4, 0xe9e2d6, 0xa9a49c, 0xcfc6b4]
GLASS = [0x8aa0b4, 0x6e7c8c, 0x9aa7b0, 0x7c8a8a, 0xa39a8c, 0x7f98ab, 0x5f6f80]


def district(x, z):
    # (across a river is anywhere past its near bank: a riverside strip's middle can be a little
    # out on the water side of the far bank's line)
    tip = x > A_S[0][0] - 1  # (past the Point: only the far banks to go by)
    if z > (z_on(A_N, x) - 5 if tip else z_on(A_S, x) + 10):
        return 'northshore'
    if z < (z_on(M_S, x) + 5 if tip else z_on(M_N, x) - 10):
        return 'station' if x > 250 else 'southside'
    if x > X_CROSS:
        return 'point' if x > 340 else 'towers'
    return 'strip' if z > z_on(LIB, x) else 'uptown'


STYLE = {
    # parcel width range, gap between, height range, tints, depth share of the row
    'towers': ((30, 46), (6, 12), (40, 150), GLASS + STONE[:3], 0.75),
    'point': ((32, 46), (10, 16), (45, 100), GLASS, 0.7),
    'strip': ((28, 48), (3, 8), (8, 22), BRICK, 0.9),
    'uptown': ((18, 30), (3, 7), (10, 30), BRICK + STONE[:2], 0.85),
    'northshore': ((26, 42), (8, 14), (16, 55), BRICK + GLASS[:3], 0.8),
    'station': ((26, 40), (6, 12), (16, 40), BRICK + STONE[:2], 0.8),
    'southside': ((14, 22), (0.6, 2), (8, 15), BRICK, 0.85),
}


class Taken:
    """the ground already built on, at half a metre, so no two buildings overlap (overlapping
    ones put two walls in the same plane, and those flicker)"""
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
    # (2 * area / perimeter: about the thickness of the thinnest arm, for an L or a T)
    return all(min_width(r) >= MIN_W and 2 * abs(area(r)) / bm.perimeter(r) >= MIN_W / 2 for r in rings)


def lay_out(blocks, lot, frame, rnd):
    """buildings for every block: a row (or two, back to back) of lots along its long side, the
    rows turned square to the block's own longest side (the grids here are all at angles)"""
    city = []
    taken = Taken()
    for b in blocks:
        cx, cz = centroid(b)
        d = district(cx, cz)
        # the block's own frame: along its longest edge
        best = max(((b[i], b[(i + 1) % len(b)]) for i in range(len(b))), key=lambda e: math.dist(*e))
        ux, uz = norm((best[1][0] - best[0][0], best[1][1] - best[0][1]))
        al = [(p[0] - cx) * ux + (p[1] - cz) * uz for p in b]
        ac = [-(p[0] - cx) * uz + (p[1] - cz) * ux for p in b]
        a0, a1, c0, c1 = min(al), max(al), min(ac), max(ac)
        (wr, gr, hr, tints, depth) = STYLE[d]
        span = c1 - c0
        if span < 22:
            continue  # (a thin strip, along a river: left open, a riverwalk)
        built = 0
        rows = [(c0, c1)] if span < 60 else [(c0, (c0 + c1) / 2 - 1.5), ((c0 + c1) / 2 + 1.5, c1)]
        for ri, (r0, r1) in enumerate(rows):
            a = a0 + rnd.uniform(0, gr[1])
            while a < a1 - 8:
                w = rnd.uniform(*wr)
                gap = rnd.uniform(*gr)
                d_row = (r1 - r0) * rnd.uniform(depth, 1.0)
                if len(rows) == 1:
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
                # (only the part on this block: a block that isn't square to its own frame has
                # its neighbours' lots inside the rectangle too, across the street)
                fitted = [q for q in fitted if inside(centroid(q), b) and abs(area(q)) > 40]
                if not fitted or not taken.free(fitted):
                    continue
                taken.take(fitted)
                h = rnd.uniform(*hr)
                if d == 'towers' and rnd.random() < 0.4:
                    h *= 0.4  # (older, lower buildings in among the towers)
                # (never a slab: no taller than five times its depth)
                thick = min(2 * abs(area(q)) / bm.perimeter(q) for q in fitted) * 2
                h = min(h, max(10.0, 5 * thick))
                t = rnd.choice(tints)
                # (a sliver's left out, its ground left open; still taken, and after its draws, so every
                # other building comes out as it was)
                if not wide_enough(fitted):
                    continue
                city.append({'h': round(h, 1), 'rings': fitted, 't': t})
                built += sum(abs(area(r)) for r in fitted)
        # (EMPTY=1 python3 design_bridgecity.py lists the blocks left mostly bare)
        if os.environ.get('EMPTY') and built < 0.2 * abs(area(b)) and abs(area(b)) > 1500:
            print('  sparse block', d, (round(cx), round(cz)), 'area', round(abs(area(b))), 'built', round(built), 'span', round(span))
    return city


# downtown's landmarks: the tallest near each spot takes the name (and a height)
LANDMARKS = [
    ('U.S. Steel Tower', (-30, -45), 256),
    ('BNY Mellon Center', (-20, -150), 220),
    ('One PPG Place', (230, -75), 193),
    ('Fifth Avenue Place', (330, -20), 188),
    ('Gulf Tower', (60, -200), 177),
    ('Tower at PNC Plaza', (150, -130), 166),
    ('Koppers Tower', (-110, -200), 144),
    ('Allegheny County Courthouse', (-110, -95), 55),
]


def name_landmarks(city):
    used = set()
    for name, (x, z), h in LANDMARKS:
        best = None
        for i, b in enumerate(city):
            if i in used or len(b['rings']) != 1:
                continue
            c = centroid(b['rings'][0])
            dd = math.dist(c, (x, z))
            # (the nearest that's stout enough to carry the height; a thin one counts as far off)
            thick = 4 * abs(area(b['rings'][0])) / bm.perimeter(b['rings'][0])
            score = dd + max(0, 24 - thick) * 20
            if dd < 150 and (best is None or score < best[0]):
                best = (score, i)
        if best:
            used.add(best[1])
            city[best[1]]['name'] = name
            city[best[1]]['h'] = h


# ---------- past the edge: the rest of the city, for the view ----------
def outside(rnd):
    """(scenery [(h, ring)], background roads [(hw, kind, pts)])"""
    scen, roads = [], []
    play = lambda p: inside(p, AREA)
    wet = lambda p: any(inside(p, w) for w in WATER)

    def grid(xs_, zs_, hw, hgt, fill=0.75, inset=7):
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

    # the North Side, back to its hills
    grid([920 - 110 * i for i in range(0, 17)], [700 + 110 * i for i in range(0, 10)], 5,
         lambda x, z: rnd.uniform(8, 28) if z < 1200 else rnd.uniform(6, 14), fill=0.7)
    # Manchester and the West End, over the Ohio
    grid([960 + 110 * i for i in range(0, 12)], [300 + 110 * i for i in range(0, 12)], 5, lambda x, z: rnd.uniform(6, 16), fill=0.6)
    grid([700 + 110 * i for i in range(0, 15)], [-300 - 110 * i for i in range(0, 14)], 5, lambda x, z: rnd.uniform(6, 14), fill=0.55)
    # Lawrenceville and the Hill past the Strip, then Oakland
    grid([-1180 - 110 * i for i in range(0, 11)], [-700 + 110 * i for i in range(0, 15)], 5,
         lambda x, z: rnd.uniform(40, 120) if x < -1800 and z < 0 else rnd.uniform(8, 24), fill=0.7)
    # Mount Washington's top (the slope itself is left bare)
    for x in range(900, -2300, -34):
        zt = z_on(M_S, max(-2299, min(2299, x))) - 440
        for row in range(4):
            z = zt - row * 60 - rnd.uniform(0, 20)
            if rnd.random() < 0.7:
                w, l = rnd.uniform(9, 14), rnd.uniform(9, 13)
                scen.append((round(rnd.uniform(6, 11), 1), rect(x, z, x - w, z - l)))
    # Oakland's Cathedral of Learning, far off over the Hill (in the middle of a block, and first,
    # so it's the grid's buildings that make way)
    scen.insert(0, (163.0, rect(-2095, -295, -2135, -335)))
    return scen, roads


def write(out, nodes, edges, blocks, city, water, scen, lands, bg, bridges):
    bm.write_js(out, nodes, edges, blocks, city, PARKS, water, [{'h': h, 'ring': r} for h, r in scen], lands, bg)
    s = open(out).read()
    body = s[s.index('export const MAP = ') + len('export const MAP = '):].rstrip().rstrip(';')
    data = json.loads(body)
    for o, b in zip(data['buildings'], city):
        if 't' in b and 'n' not in o:
            o['t'] = b['t']
        if b.get('hidden'):
            o['k'] = 'hidden'
    data['bridges'] = bridges
    data['fountain'] = [700, 0]
    # the Duquesne and Monongahela Inclines: from just behind the South Side up to the top
    data['inclines'] = [{'n': n, 'a': [x, round(z_on(SOUTH_EDGE, x) - 10, 1)], 'b': [x, round(z_on(M_S, x) - 430, 1)]}
                        for n, x in (('Duquesne Incline', 600), ('Monongahela Incline', 175))]
    data['stadiums'] = [{k: (round(v, 2) if isinstance(v, float) else v) for k, v in s.items()} for s in STADIUMS]
    with open(out, 'w') as f:
        f.write('// Bridge City: Pittsburgh, loosely, laid out by tools/design_bridgecity.py.\n')
        f.write('// Coordinates are metres from the middle of downtown: x west, z north (as the game has it).\n')
        f.write('export const MAP = ')
        json.dump(data, f, separators=(',', ':'))
        f.write(';\n')


if __name__ == '__main__':
    rnd = random.Random(412)
    nodes, edges = bm.build_graph({k: list(v) for k, v in LINES.items()})
    # (where a street starts a few metres along from a crossing, the graph has it doubling back
    # along the other one to that node: a short second edge between the same two nodes, painted
    # over the first. Forbes leaving Liberty by Wood Street. Drop it: the street starts at the node.)
    pair = {}
    for e in edges:
        pair.setdefault(frozenset((e['a'], e['b'])), []).append(e)
    for twins in pair.values():
        if len(twins) > 1:
            for e in sorted(twins, key=lambda e: (e['f'] + e['r'], bm.length(e['pts'])))[:-1]:
                if bm.length(e['pts']) < 40:
                    edges.remove(e)
    deg = {}
    for e in edges:
        deg[e['a']] = deg.get(e['a'], 0) + 1
        deg[e['b']] = deg.get(e['b'], 0) + 1
    dead = [nodes[n] for n, d in deg.items() if d < 2]
    print(len(LINES), 'streets', len(nodes), 'nodes', len(edges), 'edges;', len(dead), 'dead ends', [tuple(round(v) for v in p) for p in dead])
    frame = frame_of()
    blocks, land = raster(edges, frame)
    # the parks, clipped to the land; Market and Mellon Squares are whole blocks
    bl = bm.trace(blocks, frame)
    for p, spot in [('Market Square', (225, -60)), ('Mellon Square', (95, -115))] + [(st['name'], (st['x'], st['z'])) for st in STADIUMS]:
        b = min(bl, key=lambda r: math.dist(centroid(r), spot))
        next(q for q in PARKS if q['name'] == p)['ring'] = b
    for p in PARKS:
        pieces = bm.trace(mask_of([p['ring']], frame) & land, frame, min_area=200)
        p['ring'] = dp(max(pieces, key=lambda r: abs(area(r))), 0.6, True)
    print(len(bl), 'blocks')
    lot = bm.lot_mask(blocks, frame)
    lot &= ~mask_of([p['ring'] for p in PARKS], frame)
    city = lay_out(bl, lot, frame, rnd)
    name_landmarks(city)
    # the stadiums: walls you can't drive through (the backdrop draws the stands)
    for s in STADIUMS:
        city.append({'h': 26, 'rings': [ellipse(s['x'], s['z'], s['rx'] * 1.38, s['rz'] * 1.38, 20, s['rot'])], 'hidden': True})
    print(len(city), 'buildings', [b.get('name') for b in city if b.get('name')])
    # the land: each shore a piece; each bridge a piece of its own over the water, reaching just
    # onto the bank at each end
    lands = [dp(l, 0.8, True) for l in bm.trace(land, frame, min_area=2000)]
    bridges = []
    for br in BRIDGES:
        (ax, az), (bx, bz) = br['pts'][0], br['pts'][-1]
        ux, uz = norm((bx - ax, bz - az))
        hw = (br['f'] + br['r']) * bm.LANE / 2 + bm.PARK + 1.0
        L = math.dist((ax, az), (bx, bz))
        strip = turned(ax, az, ux, uz, -4, L + 4, -hw, hw)
        wet = mask_of(WATER, frame)
        grow = mask_of([strip], frame) & wet
        # (half a metre onto each bank, so nothing shows between)
        g2 = grow.copy()
        g2[1:, :] |= grow[:-1, :]
        g2[:-1, :] |= grow[1:, :]
        g2[:, 1:] |= grow[:, :-1]
        g2[:, :-1] |= grow[:, 1:]
        g2 &= mask_of([strip], frame)
        piece = max(bm.trace(g2, frame, min_area=200), key=len)
        lands.append(dp(piece, 0.4, True))
        bridges.append({'n': br['name'], 'a': [round(ax, 2), round(az, 2)], 'b': [round(bx, 2), round(bz, 2)], 'hw': round(hw, 2),
                        'k': 'sister' if br.get('sisters') else 'arch' if br.get('arch') else 'girder'})
    river, plaza = bm.open_ground(lot, land, frame, city, PARKS, [], [], WATER)
    scen, bgroads = outside(rnd)
    print(len(lands), 'land pieces;', len(river), 'lawns', len(plaza), 'plazas;', len(scen), 'scenery', len(bgroads), 'background roads')
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'cities', 'bridgecity', 'mapdata.js')
    water = [dp(w, 0.5, True) for w in WATER]
    write(out, nodes, edges, bl, city, water, scen, lands, (bgroads, [], [], [], river, plaza, []), bridges)
    print('wrote', out, os.path.getsize(out) // 1024, 'KB')
