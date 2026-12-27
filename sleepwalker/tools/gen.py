import random, json, sys
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sim import *

PERP = {'N': 'EW', 'S': 'EW', 'E': 'NS', 'W': 'NS'}
TICK = 0.38


class DynBoard(Board):
    """Free pieces change while Sam walks: action k lands at times[k] seconds."""
    def __init__(self, floor, stages, times):
        super().__init__(floor, stages[0])
        self.stages, self.times, self.now = stages, times, 0
    def version(self):
        t = self.now * TICK + 0.12
        return sum(1 for tt in self.times if tt <= t)
    def piece(self, x, y, t):
        self.free = self.stages[self.version()]
        return super().piece(x, y, t)


def timing(floor, free_final, spawn, factors=(2.0, 1.6, 1.3, 1.0, 0.8, 0.6)):
    """Largest speed factor (1.0 = typical player) at which some order of the needed changes,
    done in real time while Sam walks, still gets him out. 0 if none."""
    orig = [dict(p) for p in floor['pieces'] if is_free(p)]
    acts = []
    for i, (o, f) in enumerate(zip(orig, free_final)):
        moved = (o['x'], o['y']) != (f['x'], f['y'])
        tp = taps(o, f.get('dir')) if f.get('dir') else 0
        if moved or tp:
            acts.append((i, (1.6 if moved else 0) + (0.55 + 0.3 * (tp - 1) if tp else 0)))
    want = 'win' if any(p['type'] == 'exit' for p in floor['pieces']) else 'elevator'
    for fac in factors:
        for perm in itertools.permutations(acts):
            stages, cur, times, t = [orig], [dict(p) for p in orig], [], 1.4 * fac
            for i, c in perm:
                cur = [dict(p) for p in cur]; cur[i] = dict(free_final[i])
                stages.append(cur); t += c * fac; times.append(t)
            B = DynBoard(floor, stages, times)
            if run_floor(B, spawn)[0] == want:
                return fac, acts, None
    return 0, acts, None


def gen_floor(rng, W, H, segs, n_free, mech, end='exit', spawn=None, n_holes=6, n_walls=4):
    cells = [['W'] * W for _ in range(H)]
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            cells[y][x] = 'F'
    pieces = []
    used = {}
    inb = lambda a, b: 1 <= a <= W - 2 and 1 <= b <= H - 2
    if spawn:
        x, y, d = spawn['x'], spawn['y'], spawn['dir']
    else:
        x, y = rng.randint(1, W - 2), rng.randint(1, H - 2)
        room = {k: sum(1 for i in range(1, 20) if inb(x + DX[k] * i, y + DY[k] * i)) for k in 'NESW'}
        good = [k for k in 'NESW' if room[k] >= 5]
        if not good:
            return None
        d = rng.choice(good)
    start = (x, y, d)
    used[(x, y)] = 'start'
    path = [(x, y)]
    turns, hz = [], []
    mech = list(mech)
    tick = 0
    for s in range(segs):
        L = rng.randint(4, 8) if s == 0 else rng.randint(2, 6)
        for k in range(L):
            nx, ny = x + DX[d], y + DY[d]
            if not inb(nx, ny) or (nx, ny) in used:
                break
            x, y = nx, ny
            tick += 1
            used[(x, y)] = 'path'
            path.append((x, y))
            if mech and k >= 1 and rng.random() < 0.35 and not (s == 0 and tick < 4):
                m = mech[0]
                if m in ('belt', 'pusher'):
                    sd = rng.choice(PERP[d])
                    sx, sy = x + DX[sd], y + DY[sd]
                    if m == 'pusher' and tick % 2 == 0:
                        continue
                    if not inb(sx, sy) or (sx, sy) in used:
                        continue
                    hz.append((m, (x, y), sd))
                    used[(x, y)] = m
                    x, y = sx, sy
                    used[(x, y)] = 'path'
                    path.append((x, y))
                    mech.pop(0)
                elif m == 'press':
                    if tick % 2 == 1:
                        continue
                    hz.append(('press', (x, y), None)); used[(x, y)] = 'press'; mech.pop(0)
                elif m == 'bridge':
                    hz.append(('bridge', (x, y), 'H' if d in 'EW' else 'V')); used[(x, y)] = 'bridge'; mech.pop(0)
        if s < segs - 1:
            opts = [nd for nd in PERP[d] if inb(x + DX[nd], y + DY[nd]) and (x + DX[nd], y + DY[nd]) not in used]
            if not opts or used.get((x, y)) != 'path':
                return None
            nd = rng.choice(opts)
            turns.append((x, y, nd))
            used[(x, y)] = 'turn'
            d = nd
    if mech or used.get((x, y)) != 'path' or len(path) < 6 or not turns or path.index(turns[0][:2]) < 4:
        return None
    endc = (x, y)
    for (tx, ty, nd) in turns:
        pieces.append({'type': 'arrow', 'x': tx, 'y': ty, 'dir': nd, 'fixed': True, '_role': 'turn'})
    for m, (cx, cy), dd in hz:
        if m == 'bridge':
            cells[cy][cx] = 'H'
            pieces.append({'type': 'bridge', 'x': cx, 'y': cy, 'dir': dd, 'fixed': True, '_role': 'bridge'})
        elif m == 'press':
            pieces.append({'type': 'press', 'x': cx, 'y': cy, 'fixed': True})
        elif m == 'belt':
            pieces.append({'type': 'belt', 'x': cx, 'y': cy, 'dir': dd, 'fixed': True, '_role': 'belt'})
        elif m == 'pusher':
            pieces.append({'type': 'pusher', 'x': cx, 'y': cy, 'dir': dd, 'fixed': True})
    pieces.insert(0, {'type': 'start', 'x': start[0], 'y': start[1], 'dir': start[2]})
    if end == 'exit':
        pieces.append({'type': 'exit', 'x': endc[0], 'y': endc[1]})
    else:
        pieces.append({'type': 'elevator', 'x': endc[0], 'y': endc[1], **end})
    # decorations: small clusters of holes and wall stubs, off the path
    shapes = [(1, 1), (2, 1), (1, 2), (2, 2), (3, 1), (1, 3)]
    def place(ch, budget):
        for _ in range(60):
            if budget <= 0: return
            w, h = rng.choice(shapes)
            ox, oy = rng.randint(1, W - 1 - w), rng.randint(1, H - 1 - h)
            cs = [(ox + a, oy + b) for a in range(w) for b in range(h)]
            if any(c in used or cells[c[1]][c[0]] != 'F' for c in cs):
                continue
            for cx, cy in cs:
                cells[cy][cx] = ch
            budget -= len(cs)
    place('H', n_holes)
    place('W', n_walls)
    free_cells = [(cx, cy) for cy in range(1, H - 1) for cx in range(1, W - 1) if (cx, cy) not in used and cells[cy][cx] == 'F']
    rng.shuffle(free_cells)
    floor = {'cols': W, 'rows': H, 'cells': [''.join(r) for r in cells], 'pieces': pieces, '_path': path}
    return floor, free_cells, path


def scramble(rng, floor, free_cells, n_free, n_move):
    cand = [p for p in floor['pieces'] if p.get('_role') in ('turn', 'bridge', 'belt')]
    if len(cand) < n_free:
        return None
    order_on_path = {c: i for i, c in enumerate(floor['_path'])}
    cand.sort(key=lambda p: order_on_path[(p['x'], p['y'])])
    pool = cand[-(n_free + 1):] if len(cand) > n_free else cand
    chosen = rng.sample(pool, n_free)
    final = []
    tray = [c for c in free_cells if floor['cells'][c[1]][c[0]] == 'F']
    rng.shuffle(tray)
    for i, p in enumerate(chosen):
        p['fixed'] = False
        final.append(dict(p))
        if i < n_move and tray:
            p['x'], p['y'] = tray.pop()
            if p['type'] == 'arrow':
                p['dir'] = rng.choice('NESW')
            elif p['type'] == 'bridge':
                p['dir'] = rng.choice('HV')
        elif p['type'] == 'belt':
            if tray: p['x'], p['y'] = tray.pop()
        else:
            if p['type'] == 'arrow':
                p['dir'] = rng.choice([q for q in 'NESW' if q != p['dir']])
            else:
                p['dir'] = 'V' if p['dir'] == 'H' else 'H'
    # free pieces must be in the same order as is_free() iteration
    order = [p for p in floor['pieces'] if is_free(p)]
    fin = []
    for p in order:
        fin.append(final[chosen.index(p)])
    return fin


def clean(floor):
    floor.pop('_path', None)
    for p in floor['pieces']:
        p.pop('_role', None)
        if p['type'] in ('exit', 'elevator', 'start'):
            p.pop('fixed', None)
    return floor
