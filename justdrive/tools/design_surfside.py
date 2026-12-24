"""Builds cities/surfside/mapdata.js for Surfside: a made-up Miami, laid out by hand (no map data).

    python3 tools/design_surfside.py [out.js]

The plan, west to east (x is west in the game, so the mainland has the bigger x):
- the mainland: a downtown grid of avenues and numbered streets, towers along the bay, Bayfront
  Park on the water, the river along its south side; a barrier where it carries on past the edge
- Biscayne Bay, crossed by two causeways: MacArthur (over Watson Island, with Star Island off it)
  and Venetian (over two little islands, each with a loop of its own)
- the beach: a long island of a grid (Alton, Meridian, Washington, Collins, Ocean Drive), low
  pastel hotels, Lummus Park's lawn and palms, then the sand and the Atlantic
Every street ends at another street: no dead ends. The streets become a graph and the blocks are
traced from what's left of the land, exactly as build_map.py does it for real map data; the
buildings are then laid out on the blocks, lot by lot.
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

AREA = [(780, -670), (780, 650), (-1150, 650), (-1150, -760), (280, -760), (280, -670)]
bm.AREA = AREA
RES = bm.RES

# ---------- the land and water ----------
def wavy(x0, z0, z1, amp, per, step=40, phase=0.0):
    """a north-south shore at about x0, from z0 to z1"""
    n = max(2, int(abs(z1 - z0) / step))
    return [(x0 + amp * math.sin((z0 + (z1 - z0) * i / n) / per + phase), z0 + (z1 - z0) * i / n) for i in range(n + 1)]


SHORE_X = -1030  # the Atlantic's edge (the beach's waterline)
BAY_E = -460  # the beach island's bay shore
BAY_W = 250  # the mainland's bay shore
RIVER = (-640, -700)  # the river along downtown's south side: its north and south banks

# Biscayne Bay, the river and the channel round the south tip of the beach, as one polygon
# (the islands are put back on top as land)
BAY = ([(BAY_W, 1900), (BAY_W, 240), (234, 130), (BAY_W, 20), (BAY_W, -130), (168, -160), (160, -300), (182, -360),
        (BAY_W, -380), (BAY_W, RIVER[0]), (2300, RIVER[0]), (2300, RIVER[1]), (BAY_W + 40, RIVER[1]), (BAY_W + 60, -1900),
        (-1200, -1900), (-1200, -690), (-900, -700), (-700, -690)]
       + wavy(BAY_E, -680, 1900, 12, 140, phase=1.0))
OCEAN = [(-2300, -1900)] + wavy(SHORE_X, -1900, 1900, 9, 260) + [(-2300, 1900)]
WATER = [BAY, OCEAN]


def ellipse(cx, cz, rx, rz, n=28, rot=0.0):
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, z = rx * math.cos(a), rz * math.sin(a)
        out.append((cx + x * math.cos(rot) - z * math.sin(rot), cz + x * math.sin(rot) + z * math.cos(rot)))
    return out


def rect(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


MAC_Z, VEN_Z = -110, 370  # the causeways
CUT_W, CUT_E = BAY_W - 20, BAY_E + 20  # where they're cut (out in the water, just off each shore)
ISLANDS = [
    rect(BAY_W + 12, MAC_Z - 19, BAY_E - 12, MAC_Z + 19),  # MacArthur Causeway's fill
    rect(BAY_W + 12, VEN_Z - 15, BAY_E - 12, VEN_Z + 15),  # Venetian Causeway's
    ellipse(70, MAC_Z - 10, 95, 75),  # Watson Island
    ellipse(-315, -222, 78, 58),  # Star Island
    rect(-325, MAC_Z - 10, -305, -170),  # its bridge
    ellipse(80, VEN_Z, 62, 72, rot=0.2),  # San Marco Island
    ellipse(-185, VEN_Z, 66, 70, rot=-0.15),  # Di Lido Island
]

# ---------- the streets ----------
STREETS = {}  # name: (lanes along, lanes against, kind)
LINES = {}  # name: [(x, z)...]


def street(name, pts, f=1, r=1, kind='street'):
    STREETS[name] = (f, r, kind)
    LINES[f'{name}#0'] = [tuple(map(float, p)) for p in pts]


# the mainland: avenues north-south, streets east-west
M_Z = [-590, -470, -350, -230, MAC_Z, 10, 130, 250, VEN_Z, 490, 610]
M_ST = ['SE 2nd Street', 'SE 1st Street', 'Flagler Street', 'NE 2nd Street', 'NE 5th Street', 'NE 8th Street',
        'NE 10th Street', 'NE 13th Street', 'NE 15th Street', 'NE 17th Street', 'NE 19th Street']
M_AV = [(330, 'Biscayne Boulevard', 2, 2), (440, 'NE 2nd Avenue', 1, 1), (550, 'North Miami Avenue', 2, 0),
        (650, 'NW 2nd Avenue', 0, 2), (750, 'NW 3rd Avenue', 2, 2)]
for x, n, f, r in M_AV:
    street(n, [(x, M_Z[0]), (x, M_Z[-1])], f, r)
for z, n in zip(M_Z, M_ST):
    big = n in ('Flagler Street', 'NE 5th Street', 'NE 15th Street')
    street(n, [(330, z), (750, z)], 2 if big else 1, 2 if big else 1)
# a diagonal across the grid (old Federal Highway's line), so it isn't all right angles
street('North Bayshore Drive', [(440, 10), (500, 90), (550, 130)], 1, 1)

# the causeways
street('MacArthur Causeway', [(330, MAC_Z), (BAY_E - 50, MAC_Z)], 2, 2)
street('Venetian Causeway', [(330, VEN_Z), (BAY_E - 50, VEN_Z)], 1, 1)


def loop(name, cx, cz, rx, rz, a0, a1, n=14, rot=0.0):
    """an arc of an ellipse, from angle a0 to a1 (radians, counter-clockwise from +x)"""
    pts = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        x, z = rx * math.cos(a), rz * math.sin(a)
        pts.append((cx + x * math.cos(rot) - z * math.sin(rot), cz + x * math.sin(rot) + z * math.cos(rot)))
    return pts


# Watson Island: a loop round its south side, off the causeway at both ends
street('Watson Island Drive', loop('', 70, MAC_Z - 10, 62, 52, math.pi * 1.06, math.pi * 1.94, 16), 1, 1)
# Star Island: a bridge off MacArthur, then round the island both ways
street('Star Island Bridge', [(-315, MAC_Z), (-315, -186)], 1, 1)
street('Star Island Drive', loop('', -315, -222, 52, 36, math.pi / 2, math.pi * 1.5, 14), 1, 1)
street('Star Island Lane', loop('', -315, -222, 52, 36, math.pi / 2, -math.pi / 2, 14), 1, 1)
# the Venetian islands: each a loop, north half and south half, off the causeway at both ends
for (cx, rot, a, b) in ((80, 0.2, 'San Marco Drive', 'San Marco Court'), (-185, -0.15, 'Di Lido Drive', 'Di Lido Court')):
    rx, rz = 44, 50
    # where the loop meets the causeway (z = VEN_Z): solve on the tilted ellipse numerically
    def at_cz(sign):
        best = None
        for i in range(3600):
            t = 2 * math.pi * i / 3600
            x, z = rx * math.cos(t), rz * math.sin(t)
            px, pz = cx + x * math.cos(rot) - z * math.sin(rot), VEN_Z + x * math.sin(rot) + z * math.cos(rot)
            if (px - cx) * sign > 0 and (best is None or abs(pz - VEN_Z) < best[0]):
                best = (abs(pz - VEN_Z), t)
        return best[1]
    tw, te = at_cz(1), at_cz(-1)  # (the west end has the bigger x)
    if te < tw:
        te += 2 * math.pi
    street(a, loop('', cx, VEN_Z, rx, rz, tw, te, 16, rot), 1, 1)  # round the north
    street(b, loop('', cx, VEN_Z, rx, rz, te, tw + 2 * math.pi, 16, rot), 1, 1)  # round the south

# the beach
B_Z = [-600, -470, -350, -230, MAC_Z, 10, 130, 250, VEN_Z, 490, 610]
B_ST = ['South Pointe Drive', '2nd Street', '3rd Street', '4th Street', '5th Street', '8th Street', '10th Street',
        '12th Street', '17th Street', '21st Street', '23rd Street']
ALTON, MERIDIAN, WASHINGTON, COLLINS, OCEAN = -510, -620, -730, -840, -928
street('Alton Road', [(ALTON, B_Z[0]), (ALTON, B_Z[-1])], 2, 2)
street('Meridian Avenue', [(MERIDIAN, B_Z[0]), (MERIDIAN, B_Z[-1])], 1, 1)
street('Washington Avenue', [(WASHINGTON, B_Z[0]), (WASHINGTON, B_Z[-1])], 2, 2)
street('Collins Avenue', [(COLLINS, B_Z[0]), (COLLINS, B_Z[-1])], 2, 2)
# Ocean Drive along Lummus Park, bending in to Collins at its north end
street('Ocean Drive', [(OCEAN, -600), (OCEAN, 200), (OCEAN + 12, 236), (OCEAN + 40, 250)], 1, 1)
for z, n in zip(B_Z, B_ST):
    east = OCEAN if z < 250 else COLLINS
    if z == 250:
        east = OCEAN + 40
    big = n in ('5th Street', '17th Street')
    street(n, [(ALTON, z), (east, z)], 2 if big else 1, 2 if big else 1)
# MacArthur carries on as 5th Street: join them (the causeway's end is Alton Road)
LINES['MacArthur Causeway#0'][-1] = (ALTON, MAC_Z)
LINES['Venetian Causeway#0'][-1] = (ALTON, VEN_Z)
# Española Way and Lincoln Road: a short street mid-block, both ends on avenues
street('Espanola Way', [(MERIDIAN, 70), (WASHINGTON, 70)], 1, 1)
street('Lincoln Road', [(ALTON, 430), (COLLINS, 430)], 1, 1)
# South Pointe: a lane round to the park
bm.STREETS = STREETS

# ---------- the parks and the sand ----------
PARKS = [
    {'name': 'Bayfront Park', 'ring': [(322, -575), (322, -125), (BAY_W, -130), (168, -160), (160, -300), (182, -360), (BAY_W, -380), (BAY_W, -580)]},
    {'name': 'Lummus Park', 'ring': rect(OCEAN - 9, -596, OCEAN - 44, 205)},
    {'name': 'South Pointe Park', 'ring': [(ALTON + 5, -610), (OCEAN - 10, -610), (OCEAN - 40, -620), (OCEAN - 40, -690), (ALTON + 5, -690)]},
    {'name': 'Flamingo Park', 'ring': rect(MERIDIAN - 10, 140, WASHINGTON + 11, 242)},
    {'name': 'Collins Park', 'ring': rect(COLLINS - 10, 500, -955, 602)},
    {'name': 'Museum Park', 'ring': rect(322, 380, BAY_W - 5, 482)},
]
# the beach: from the park's edge (or the hotels') to the water, and on under it a little
SAND = [rect(OCEAN - 44, -700, SHORE_X - 40, 205), rect(-956, 205, SHORE_X - 40, 660)]


# ---------- the raster: land, streets, blocks ----------
CUTS = [((x, z - 30), (x, z + 30)) for z in (MAC_Z, VEN_Z) for x in (CUT_W, CUT_E)] + [
    ((330, 610), (330, 680)), ((750, 610), (750, 680)), ((750, -590), (750, -680)), ((330, -590), (330, -680)),
    ((ALTON, 610), (ALTON, 680)), ((COLLINS, 610), (COLLINS, 680)), ((ALTON, -600), (ALTON, -720)), ((OCEAN, -600), (OCEAN, -720)),
]


def raster(nodes, edges):
    xs = [p[0] for p in AREA]
    zs = [p[1] for p in AREA]
    X0, Z1 = min(xs) - 5, max(zs) + 5
    W, H = int((max(xs) + 5 - X0) / RES), int((Z1 - min(zs) + 5) / RES)
    px = lambda p: ((p[0] - X0) / RES, (Z1 - p[1]) / RES)
    land = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(land)
    g.polygon([px(p) for p in AREA], fill=255)
    for w in WATER:
        g.polygon([px(p) for p in w], fill=0)
    for r in ISLANDS:
        g.polygon([px(p) for p in r], fill=255)
    area_m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(area_m).polygon([px(p) for p in AREA], fill=255)
    L = (np.array(land) > 0) & (np.array(area_m) > 0)
    road = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(road)
    for e in edges:
        w = (bm.half_width(e) + bm.FILLET) * 2 / RES
        # (a piece at a time, with a disc at every bend: PIL's own curved joints left lumps of
        # sidewalk in the loops' bends)
        for a, b in zip(e['pts'], e['pts'][1:]):
            g.line([px(a), px(b)], fill=255, width=int(round(w)))
        for p in e['pts']:
            r = w / 2
            q = px(p)
            g.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=255)
    # the cuts that keep any stretch of sidewalk from closing round into a ring (whose outline
    # would take in everything inside it): across each causeway at each shore, and at the outer
    # corners of each grid
    cut = Image.new('L', (W, H), 0)
    for a, b in CUTS:
        ImageDraw.Draw(cut).line([px(a), px(b)], fill=255, width=int(round(1.2 / RES)))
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
    return L & ~R & ~(np.array(cut) > 0), L, (X0, Z1, W, H)


def mask_of(polys, frame):
    X0, Z1, W, H = frame
    im = Image.new('L', (W, H), 0)
    g = ImageDraw.Draw(im)
    for r in polys:
        g.polygon([((p[0] - X0) / RES, (Z1 - p[1]) / RES) for p in r], fill=255)
    return np.array(im) > 0


# ---------- the buildings ----------
# wall tints, by district
DECO = [0xf4c7d0, 0xbfe6dc, 0xf7e3a6, 0xc9d8f2, 0xf3d1b5, 0xe8f0f0, 0xd7c8ef, 0xfbe9d7, 0xa8dde0, 0xf6b8a6]
GLASS = [0x7fa4b8, 0x8fb5c4, 0x6f8fa6, 0xa9c2cc, 0xdde6ea, 0x9db7c9, 0xc4d3da]
STUCCO = [0xefe6d6, 0xe9dcc6, 0xf2efe8, 0xe2d4bf, 0xf5ead2, 0xdcd8cf]


def district(x, z):
    if x > BAY_W:  # the mainland
        return 'towers' if x < 470 or (x < 560 and -400 < z < 300) else 'midtown'
    if x > BAY_E:  # the islands in the bay
        return 'mansions'
    if z < -170:
        return 'sofi'  # south of Fifth: condo towers by the point
    if z > 300:
        return 'resorts' if x < COLLINS else 'beachmid'
    return 'deco'


STYLE = {
    # parcel width range, gap between, height range, tints, depth share of the row
    'towers': ((30, 48), (8, 16), (70, 210), GLASS, 0.7),
    'midtown': ((20, 36), (2, 8), (14, 60), STUCCO + GLASS[:3], 0.85),
    'sofi': ((28, 44), (10, 18), (45, 140), GLASS + [0xf2efe8], 0.7),
    'resorts': ((34, 52), (6, 12), (40, 110), STUCCO + [0xf4c7d0, 0xbfe6dc], 0.8),
    'beachmid': ((20, 32), (3, 8), (12, 45), STUCCO + DECO[:4], 0.8),
    'deco': ((16, 26), (0.5, 3), (9, 19), DECO, 0.85),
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
    # (2 * area / perimeter: about the thickness of the thinnest arm, for an L or a T)
    return all(min_width(r) >= MIN_W and 2 * abs(bm.area(r)) / bm.perimeter(r) >= MIN_W / 2 for r in rings)


class Taken:
    """the ground already built on, at half a metre, so no two buildings overlap: overlapping
    buildings put two walls in the same plane, and those flicker (z-fighting)"""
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
        # (eroded a cell, so buildings that only touch still count as free)
        e = m.copy()
        e[1:, :] &= m[:-1, :]
        e[:-1, :] &= m[1:, :]
        e[:, 1:] &= m[:, :-1]
        e[:, :-1] &= m[:, 1:]
        return not (self.g[j0:j0 + m.shape[0], i0:i0 + m.shape[1]] & e).any()

    def take(self, rings):
        i0, j0, m = self._mask(rings)
        self.g[j0:j0 + m.shape[0], i0:i0 + m.shape[1]] |= m


def lay_out(blocks, lot, frame, rnd):
    """buildings for every block: a row (or two, back to back) of lots along its long side"""
    city = []
    taken = Taken()
    for b in blocks:
        xs = [p[0] for p in b]
        zs = [p[1] for p in b]
        cx, cz = centroid(b)
        d = district(cx, cz)
        if os.environ.get('DEBUG_BLOCKS'):
            print('block', round(cx), round(cz), d)
        x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
        if d == 'mansions':
            # scattered villas, each wholly on the lot
            for gx in np.arange(x0 + 4, x1 - 10, 27):
                for gz in np.arange(z0 + 4, z1 - 10, 27):
                    w, l = rnd.uniform(12, 18), rnd.uniform(12, 20)
                    ox, oz = gx + rnd.uniform(0, 6), gz + rnd.uniform(0, 6)
                    r = rect(ox, oz, ox + w, oz + l)
                    f = bm.fit_to_lot(r, lot, frame)
                    if len(f) == 1 and f[0] is r and rnd.random() < 0.8 and taken.free(f) and wide_enough(f):
                        taken.take(f)
                        city.append({'h': round(rnd.uniform(6, 11), 1), 'rings': [r], 't': rnd.choice(STUCCO + DECO[:3])})
            continue
        (wr, gr, hr, tints, depth) = STYLE[d]
        long_x = (x1 - x0) >= (z1 - z0)
        a0, a1 = (x0, x1) if long_x else (z0, z1)
        c0, c1 = (z0, z1) if long_x else (x0, x1)
        span = c1 - c0
        rows = [(c0, c1)] if span < 60 else [(c0, (c0 + c1) / 2 - 1.5), ((c0 + c1) / 2 + 1.5, c1)]
        for ri, (r0, r1) in enumerate(rows):
            a = a0 + rnd.uniform(0, gr[1])
            while a < a1 - 8:
                w = rnd.uniform(*wr)
                gap = rnd.uniform(*gr)
                d_row = (r1 - r0) * rnd.uniform(depth, 1.0)
                # (a tower stands back from the street a little; the rest come up to the sidewalk)
                if len(rows) == 1:
                    q0, q1 = (r0 + r1) / 2 - d_row / 2, (r0 + r1) / 2 + d_row / 2
                elif ri == 0:
                    q0, q1 = r0, r0 + d_row
                else:
                    q0, q1 = r1 - d_row, r1
                e = min(a + w, a1)
                r = rect(a, q0, e, q1) if long_x else rect(q0, a, q1, e)
                a = e + gap
                fitted = bm.fit_to_lot(r, lot, frame)
                if not fitted or not taken.free(fitted):
                    continue
                taken.take(fitted)
                h = rnd.uniform(*hr)
                if d == 'towers' and rnd.random() < 0.35:
                    h *= 0.45  # (lower buildings in among the towers)
                t = rnd.choice(tints)
                # (a sliver's left out, its ground left open; still taken, and after its draws, so every
                # other building comes out as it was)
                if not wide_enough(fitted):
                    continue
                city.append({'h': round(h, 1), 'rings': fitted, 't': t})
    return city


# ---------- past the edge: the rest of the city, for the view ----------
def outside(rnd):
    """(scenery [(h, ring)], background roads [(hw, kind, pts)])"""
    scen, roads = [], []
    play = lambda p: inside(p, AREA)

    def grid(xs_, zs_, hw, hgt, tints=None, fill=0.75, inset=7):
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
                # two or three buildings to a block
                n = 2 if (bx - ax) * (bz - az) < 6000 else 3
                long_x = bx - ax > bz - az
                for k in range(n):
                    if rnd.random() > fill:
                        continue
                    t0, t1 = k / n, (k + 1) / n - 0.08
                    r = rect(ax + (bx - ax) * t0, az, ax + (bx - ax) * t1, bz) if long_x else rect(ax, az + (bz - az) * t0, bx, az + (bz - az) * t1)
                    c = centroid(r)
                    if play(c) or any(inside(c, w) for w in WATER):
                        continue
                    scen.append((round(hgt(c[0], c[1]), 1), r))

    # the mainland west of the edge and north of it
    xs_w = [750] + [800 + 110 * i for i in range(0, 12)]
    grid([x for x in xs_w if x >= 800], [-640 + 120 * i for i in range(0, 22)], 5, lambda x, z: rnd.uniform(8, 30) * (1.8 if x < 1100 else 1), fill=0.6)
    grid([330, 440, 550, 650, 750], [650 + 110 * i for i in range(0, 12)], 5,
         lambda x, z: rnd.uniform(70, 180) if x < 450 and z < 1300 else rnd.uniform(10, 45), fill=0.8)
    # across the river: Brickell's towers
    grid([300 + 100 * i for i in range(0, 13)], [-740 - 100 * i for i in range(0, 12)], 5,
         lambda x, z: rnd.uniform(90, 240) if x < 700 and z > -1300 else rnd.uniform(15, 60), fill=0.85)
    # the beach north of the edge: a wall of condos on the sand side, lower toward the bay
    grid([ALTON, MERIDIAN, WASHINGTON, COLLINS, -955], [650 + 100 * i for i in range(0, 13)], 5,
         lambda x, z: rnd.uniform(60, 150) if x < COLLINS else rnd.uniform(10, 35), fill=0.85)
    # the port island south of the causeway, out in the bay past the channel: sheds and cranes'
    # worth of boxes
    for i in range(14):
        x = 120 - i * 38
        r = rect(x, -860 - rnd.uniform(0, 30), x - 30, -930)
        scen.append((round(rnd.uniform(8, 22), 1), r))
    return scen, roads


def write(out, nodes, edges, blocks, city, water, scen, lands, bg):
    bm.write_js(out, nodes, edges, blocks, city, PARKS, water, [{'h': h, 'ring': r} for h, r in scen], lands, bg)
    # tints, and a header that says what this is
    s = open(out).read()
    body = s[s.index('export const MAP = ') + len('export const MAP = '):].rstrip().rstrip(';')
    data = json.loads(body)
    for o, b in zip(data['buildings'], city):
        o['t'] = b['t']
    data['beach'] = [bm.flat(r, 1) for r in BEACH]
    with open(out, 'w') as f:
        f.write('// Surfside: a made-up Miami, laid out by tools/design_surfside.py.\n')
        f.write('// Coordinates are metres from the middle of Biscayne Bay: x west, z north (as the game has it).\n')
        f.write('export const MAP = ')
        json.dump(data, f, separators=(',', ':'))
        f.write(';\n')


if __name__ == '__main__':
    rnd = random.Random(305)
    nodes, edges = bm.build_graph({k: list(v) for k, v in LINES.items()})
    deg = {}
    for e in edges:
        deg[e['a']] = deg.get(e['a'], 0) + 1
        deg[e['b']] = deg.get(e['b'], 0) + 1
    dead = [nodes[n] for n, d in deg.items() if d < 2]
    print(len(LINES), 'streets', len(nodes), 'nodes', len(edges), 'edges;', len(dead), 'dead ends', [tuple(round(v) for v in p) for p in dead])
    blocks, land, frame = raster(nodes, edges)
    bl = bm.trace(blocks, frame)
    print(len(bl), 'blocks')
    lot = bm.lot_mask(blocks, frame)
    # no buildings on the parks or the sand
    lot &= ~mask_of([p['ring'] for p in PARKS] + SAND, frame)
    city = lay_out(bl, lot, frame, rnd)
    print(len(city), 'buildings')
    # the land in three pieces, overlapping a little across the causeways (in one, the causeways
    # would close it round the middle of the bay, and its outline would take the bay in)
    X0, Z1, W, H = frame
    col = X0 + (np.arange(W) + 0.5) * RES
    lands = []
    for lo, hi in ((CUT_W, 1e9), (-1e9, CUT_E), (CUT_E - 2, CUT_W + 2)):
        m = land & ((col >= lo) & (col <= hi))[None, :]
        lands += [dp(l, 0.8, True) for l in bm.trace(m, frame, min_area=2000)]
    # the sand, as far as the water
    global BEACH
    BEACH = [dp(r, 0.8, True) for r in bm.trace(mask_of(SAND, frame) & land, frame, min_area=500)]
    river, plaza = bm.open_ground(lot, land, frame, city, PARKS, [], [], WATER)
    scen, bgroads = outside(rnd)
    print(len(lands), 'land pieces;', len(river), 'lawns', len(plaza), 'plazas;', len(scen), 'scenery', len(bgroads), 'background roads')
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'cities', 'surfside', 'mapdata.js')
    water = [dp(w, 0.5, True) for w in WATER]
    write(out, nodes, edges, bl, city, water, scen, lands, (bgroads, [], [], [], river, plaza, []))
    print('wrote', out, os.path.getsize(out) // 1024, 'KB')
