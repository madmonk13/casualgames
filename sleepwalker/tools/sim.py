"""Sleepwalker simulator + solver, mirroring sleepwalker/index.html tick() exactly."""
import itertools, json

DX = {'N': 0, 'S': 0, 'E': 1, 'W': -1}
DY = {'N': -1, 'S': 1, 'E': 0, 'W': 0}
REV = {'N': 'S', 'S': 'N', 'E': 'W', 'W': 'E'}
ROTN = {'N': 'E', 'E': 'S', 'S': 'W', 'W': 'N'}
MAX_TICKS = 400


class Need(Exception):
    def __init__(self, cell):
        self.cell = cell


def is_free(p):
    return p['type'] not in ('start', 'exit', 'elevator') and not p.get('fixed')


class Board:
    """pieces: fixed list + free list. If `lazy` is given, free-piece positions are decided on demand."""

    def __init__(self, floor, free=None, lazy=None):
        self.cells = floor['cells']
        self.rows, self.cols = floor['rows'], floor['cols']
        self.fixed = [p for p in floor['pieces'] if p['type'] != 'start' and not is_free(p)]
        self.free = free if free is not None else [dict(p) for p in floor['pieces'] if is_free(p)]
        self.lazy = lazy

    def cell(self, x, y):
        if y < 0 or y >= self.rows or x < 0 or x >= self.cols:
            return 'W'
        row = self.cells[y]
        return row[x] if x < len(row) else 'W'

    def piece(self, x, y, t):
        if hasattr(self, 'first') and (x, y) not in self.first:
            self.first[(x, y)] = self.now
        if self.lazy is not None:
            self.lazy.touch(x, y)
        for p in self.fixed:
            if p['x'] == x and p['y'] == y and p['type'] == t:
                return p
        for p in (self.lazy.placed() if self.lazy is not None else self.free):
            if p['x'] == x and p['y'] == y and p['type'] == t:
                return p
        return None


def crosses(b, d):
    return b is not None and ((d in 'EW' and b['dir'] == 'H') or (d in 'NS' and b['dir'] == 'V'))


def run_floor(B, sam, trace=None):
    """Returns (result, ticks, info). result in win/elevator/die/loop/timeout."""
    x, y, d = sam['x'], sam['y'], sam['dir']
    seen = set()
    for tick in range(1, MAX_TICKS + 1):
        B.now = tick
        key = (x, y, d, tick % 2, getattr(B, 'version', lambda: 0)())
        if key in seen and B.lazy is None:
            return ('loop', tick, None)
        if B.lazy is not None:
            if key in seen and B.lazy.settled():
                return ('loop', tick, None)
        seen.add(key)
        nx, ny = x + DX[d], y + DY[d]
        nc = B.cell(nx, ny)
        blk = B.piece(nx, ny, 'block')
        if nc == 'W' or blk:
            d = REV[d]
            if trace is not None: trace.append((tick, x, y, d))
            continue
        if nc == 'H' and not crosses(B.piece(nx, ny, 'bridge'), d):
            return ('die', tick, (nx, ny, 'hole'))
        x, y = nx, ny
        belt = B.piece(x, y, 'belt')
        if belt:
            bx, by = x + DX[belt['dir']], y + DY[belt['dir']]
            bc = B.cell(bx, by)
            if bc != 'W' and not B.piece(bx, by, 'block'):
                if bc == 'H' and not crosses(B.piece(bx, by, 'bridge'), belt['dir']):
                    return ('die', tick, (bx, by, 'hole'))
                x, y = bx, by
        ar = B.piece(x, y, 'arrow')
        if ar:
            d = ar['dir']
        if trace is not None: trace.append((tick, x, y, d))
        if B.piece(x, y, 'exit'):
            return ('win', tick, None)
        el = B.piece(x, y, 'elevator')
        if el:
            return ('elevator', tick, el)
        if B.piece(x, y, 'press') and tick % 2 == 1:
            return ('die', tick, (x, y, 'press'))
        pu = B.piece(x, y, 'pusher')
        if pu and tick % 2 == 1:
            px, py = x + DX[pu['dir']], y + DY[pu['dir']]
            pc = B.cell(px, py)
            if pc != 'W' and not B.piece(px, py, 'block'):
                if pc == 'H' and not crosses(B.piece(px, py, 'bridge'), pu['dir']):
                    return ('die', tick, (px, py, 'hole'))
                x, y = px, py
    return ('timeout', MAX_TICKS, None)


def start_of(floor):
    s = next(p for p in floor['pieces'] if p['type'] == 'start')
    return {'x': s['x'], 'y': s['y'], 'dir': s['dir']}


def play(level, configs=None):
    """configs: per floor, list of free pieces (final static positions) or None for as-is."""
    fi, spawn, total = 0, None, 0
    hist = []
    for _ in range(10):
        fl = level['floors'][fi]
        free = None if not configs or configs[fi] is None else configs[fi]
        B = Board(fl, free)
        r, t, info = run_floor(B, spawn or start_of(fl))
        total += t
        hist.append((fi, r, t, info))
        if r == 'elevator':
            spawn = {'x': info['toX'], 'y': info['toY'], 'dir': info['toDir']}
            fi = info['toFloor']
            continue
        return r, total, hist
    return 'loop', total, hist


# ── lazy solver ─────────────────────────────────────────────────────
class Lazy:
    def __init__(self, free, dec, empty):
        self.free = free          # original free pieces
        self.dec = dec            # i -> placed dict (x,y,dir)  (decided)
        self.empty = empty        # cells declared free of free pieces
    def placed(self):
        return [self.dec[i] for i in self.dec if self.dec[i] is not None]
    def settled(self):
        return len(self.dec) == len(self.free)
    def touch(self, x, y):
        if (x, y) in self.empty:
            return
        for i, p in enumerate(self.free):
            if i not in self.dec and (p['x'], p['y']) == (x, y) and ('moved', i) not in self.empty:
                raise Need(('origin', i, x, y))
        if any(v is not None and (v['x'], v['y']) == (x, y) for v in self.dec.values()):
            return
        if not self.settled():
            raise Need(('cell', x, y))


def dirs_for(p):
    if p['type'] == 'arrow': return ['N', 'E', 'S', 'W']
    if p['type'] == 'bridge': return ['H', 'V']
    if p['type'] == 'belt': return [p['dir']]
    return [None]


def taps(p, d):
    if p['type'] == 'arrow':
        o = 'NESW'; return (o.index(d) - o.index(p['dir'])) % 4
    if p['type'] == 'bridge':
        return 0 if d == p['dir'] else 1
    return 0


class Budget(Exception):
    pass


def solve_floor(floor, spawn, cost_cap=9, want='win', all_solutions=False, playable=None, budget=200000):
    """Find static placements of free pieces so Sam reaches the exit (or `want`) on this floor.
    Returns list of (cost, placements, result_info) sorted by cost."""
    free = [dict(p) for p in floor['pieces'] if is_free(p)]
    cells_ok = lambda x, y, B: B.cell(x, y) != 'W'
    sols = []
    best = [cost_cap]

    nodes = [0]

    def rec(dec, empty, cost):
        if cost > best[0]:
            return
        nodes[0] += 1
        if nodes[0] > budget:
            raise Budget()
        B = Board(floor, lazy=Lazy(free, dec, empty))
        try:
            r, t, info = run_floor(B, spawn)
        except Need as n:
            kind = n.cell[0]
            if kind == 'origin':
                _, i, x, y = n.cell
                p = free[i]
                for d in dirs_for(p):
                    q = dict(p); q['x'], q['y'] = x, y
                    if d is not None: q['dir'] = d
                    c = 1 if taps(p, d) else 0
                    rec({**dec, i: q}, empty, cost + c)
                rec(dec, empty | {('moved', i)}, cost)   # moved away; decided later
                return
            _, x, y = n.cell
            rec(dec, empty | {(x, y)}, cost)
            c0 = B.cell(x, y)
            if c0 == 'W':
                return
            for i, p in enumerate(free):
                if i in dec: continue
                if p['type'] == 'bridge' and c0 != 'H': continue
                if p['type'] in ('arrow', 'belt') and c0 == 'H': continue
                if (p['x'], p['y']) != (x, y) and ('moved', i) not in empty:
                    pass  # piece may still sit at origin; moving it costs 1 and frees origin
                for d in dirs_for(p):
                    q = dict(p); q['x'], q['y'] = x, y
                    if d is not None: q['dir'] = d
                    em = empty | {('moved', i)}
                    rec({**dec, i: q}, em, cost + 1)
            return
        if r == want:
            # undecided pieces that were 'moved' but never placed: they must go somewhere harmless.
            moved_unplaced = [i for i in range(len(free)) if i not in dec and ('moved', i) in empty]
            extra = len(moved_unplaced)
            c = cost + extra
            if c <= best[0]:
                sols.append((c, {i: dec[i] for i in dec}, (r, t, info), moved_unplaced))
                if not all_solutions:
                    best[0] = c

    try:
        rec({}, frozenset(), 0)
    except Budget:
        return None, free
    sols.sort(key=lambda s: s[0])
    return sols, free
