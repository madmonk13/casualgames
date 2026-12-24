"""Shared geometry for build_map.py: projection, rings, clipping, simplifying, offsets."""
import math

LAT0, LON0 = 40.4405, -80.0025  # the map's origin: about Wood St and Fifth Ave
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110540


def proj(n):
    """lat/lon -> local metres: x WEST, z north (the game's world: three.js is right-handed with
    y up, so with +z north, +x is west)"""
    return (-(n['lon'] - LON0) * KX, (n['lat'] - LAT0) * KZ)


def stitch(ways):
    """join open polylines (lists of points) end to end into closed rings"""
    ways = [list(w) for w in ways if len(w) >= 2]
    rings = []
    key = lambda p: (round(p[0], 2), round(p[1], 2))
    while ways:
        cur = ways.pop()
        changed = True
        while key(cur[0]) != key(cur[-1]) and changed:
            changed = False
            for i, w in enumerate(ways):
                if key(w[0]) == key(cur[-1]):
                    cur += w[1:]
                elif key(w[-1]) == key(cur[-1]):
                    cur += w[::-1][1:]
                elif key(w[-1]) == key(cur[0]):
                    cur = w + cur[1:]
                elif key(w[0]) == key(cur[0]):
                    cur = w[::-1] + cur[1:]
                else:
                    continue
                ways.pop(i)
                changed = True
                break
        if key(cur[0]) == key(cur[-1]) and len(cur) > 3:
            rings.append(cur[:-1])
    return rings


def area(r):
    return 0.5 * sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))


def inside(p, r):
    x, z = p
    c = False
    n = len(r)
    for i in range(n):
        x1, z1 = r[i]
        x2, z2 = r[(i + 1) % n]
        if (z1 > z) != (z2 > z) and x < x1 + (z - z1) * (x2 - x1) / (z2 - z1):
            c = not c
    return c


def clip(poly, clipper):
    """Sutherland-Hodgman: poly clipped to a convex clipper (counter-clockwise)"""
    out = poly
    n = len(clipper)
    for i in range(n):
        a, b = clipper[i], clipper[(i + 1) % n]
        side = lambda p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
        src, out = out, []
        if not src:
            break
        for j in range(len(src)):
            p, q = src[j], src[(j + 1) % len(src)]
            sp, sq = side(p), side(q)
            if sp >= 0:
                out.append(p)
            if (sp >= 0) != (sq >= 0):
                t = sp / (sp - sq)
                out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def dp(pts, tol, closed=False):
    """Douglas-Peucker"""
    if closed:
        if len(pts) < 4:
            return pts
        # split at the point furthest from the first
        far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
        a = dp(pts[: far + 1], tol)
        b = dp(pts[far:] + [pts[0]], tol)
        return a[:-1] + b[:-1]
    if len(pts) < 3:
        return pts
    (x1, z1), (x2, z2) = pts[0], pts[-1]
    L = math.hypot(x2 - x1, z2 - z1) or 1e-9
    best, bi = -1, 0
    for i in range(1, len(pts) - 1):
        d = abs((x2 - x1) * (z1 - pts[i][1]) - (x1 - pts[i][0]) * (z2 - z1)) / L
        if d > best:
            best, bi = d, i
    if best <= tol:
        return [pts[0], pts[-1]]
    return dp(pts[: bi + 1], tol)[:-1] + dp(pts[bi:], tol)


def seg_dist(p, a, b):
    ax, az = a
    bx, bz = b
    dx, dz = bx - ax, bz - az
    L2 = dx * dx + dz * dz or 1e-9
    t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / L2))
    qx, qz = ax + dx * t, az + dz * t
    return math.hypot(p[0] - qx, p[1] - qz), t, (qx, qz)


def poly_dist(p, line):
    best = (1e18, 0, None, 0)
    for i in range(len(line) - 1):
        d, t, q = seg_dist(p, line[i], line[i + 1])
        if d < best[0]:
            best = (d, t, q, i)
    return best


def seg_x(a, b, c, d):
    """intersection of segments ab and cd: (t along ab, u along cd, point) or None"""
    rx, rz = b[0] - a[0], b[1] - a[1]
    sx, sz = d[0] - c[0], d[1] - c[1]
    den = rx * sz - rz * sx
    if abs(den) < 1e-9:
        return None
    t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den
    u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den
    if -1e-9 <= t <= 1 + 1e-9 and -1e-9 <= u <= 1 + 1e-9:
        return t, u, (a[0] + rx * t, a[1] + rz * t)
    return None


def length(line):
    return sum(math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]) for i in range(len(line) - 1))


def resample(line, step):
    out = [line[0]]
    carry = 0
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        s = step - carry
        while s < L:
            out.append((a[0] + (b[0] - a[0]) * s / L, a[1] + (b[1] - a[1]) * s / L))
            s += step
        carry = L - (s - step)
    if math.hypot(out[-1][0] - line[-1][0], out[-1][1] - line[-1][1]) > 0.5:
        out.append(line[-1])
    return out


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def earcut(poly):
    """triangles (index triples) of a simple counter-clockwise polygon"""
    idx = list(range(len(poly)))
    tris = []
    guard = 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        n = len(idx)
        for k in range(n):
            i0, i1, i2 = idx[(k - 1) % n], idx[k], idx[(k + 1) % n]
            a, b, c = poly[i0], poly[i1], poly[i2]
            if cross(a, b, c) <= 1e-9:
                continue
            ok = True
            for j in idx:
                if j in (i0, i1, i2):
                    continue
                p = poly[j]
                if cross(a, b, p) >= -1e-9 and cross(b, c, p) >= -1e-9 and cross(c, a, p) >= -1e-9:
                    ok = False
                    break
            if ok:
                tris.append((i0, i1, i2))
                idx.pop(k)
                break
        else:
            # no ear (degenerate input): fan out what's left
            for k in range(1, len(idx) - 1):
                tris.append((idx[0], idx[k], idx[k + 1]))
            return tris
    if len(idx) == 3:
        tris.append(tuple(idx))
    return tris


def convex_pieces(poly):
    """Hertel-Mehlhorn: triangulate, then merge neighbouring pieces while they stay convex"""
    if len(poly) <= 3:
        return [poly]
    if all(cross(poly[i - 1], poly[i], poly[(i + 1) % len(poly)]) >= -1e-6 for i in range(len(poly))):
        return [poly]
    pieces = [list(t) for t in earcut(poly)]

    def convex(ix):
        n = len(ix)
        return all(cross(poly[ix[i - 1]], poly[ix[i]], poly[ix[(i + 1) % n]]) >= -1e-6 for i in range(n))

    merged = True
    while merged:
        merged = False
        for i in range(len(pieces)):
            for j in range(i + 1, len(pieces)):
                A, B = pieces[i], pieces[j]
                # a shared edge: a[k] -> a[k+1] appears in B as b[m+1] -> b[m]
                for k in range(len(A)):
                    u, v = A[k], A[(k + 1) % len(A)]
                    if v in B and u in B:
                        m = B.index(v)
                        if B[(m + 1) % len(B)] != u:
                            continue
                        # join: A up to u, then B from u round to v (excluding), then on from v
                        bm = B.index(u)
                        seq = [B[(bm + t) % len(B)] for t in range(len(B))]  # starts at u, ends at v
                        cand = A[: k + 1] + seq[1:-1] + A[k + 1:]
                        if convex(cand):
                            pieces[i] = cand
                            pieces.pop(j)
                            merged = True
                        break
                if merged:
                    break
            if merged:
                break
    return [[poly[i] for i in p] for p in pieces]


def centroid(poly):
    a = area(poly)
    if abs(a) < 1e-9:
        return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))
    cx = cz = 0
    n = len(poly)
    for i in range(n):
        x0, z0 = poly[i]
        x1, z1 = poly[(i + 1) % n]
        f = x0 * z1 - x1 * z0
        cx += (x0 + x1) * f
        cz += (z0 + z1) * f
    return (cx / (6 * a), cz / (6 * a))
