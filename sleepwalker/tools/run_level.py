"""Generate one level: python3 run_level.py <id> '<floors spec json>' <seed>. Writes out/<id>.json."""
import sys, json, os
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from drive import *
n = int(sys.argv[1]); floors_spec = json.loads(sys.argv[2]); seed = int(sys.argv[3])
# build the last floor first so earlier floors' elevators can point at the next floor's start
rng = random.Random(seed * 7919 + n)
out = [None] * len(floors_spec); meta = [None] * len(floors_spec)
nxt = None
for fi in range(len(floors_spec) - 1, -1, -1):
    spec = floors_spec[fi]
    if nxt is None:
        b = make(spec, rng.randint(0, 10**9))
    else:
        end = {'toFloor': fi + 1, 'toX': nxt['x'], 'toY': nxt['y'], 'toDir': nxt['dir']}
        b = make(spec, rng.randint(0, 10**9), end=end)
    if not b:
        print(json.dumps({'n': n, 'fail': fi})); sys.exit(1)
    out[fi] = b[1]; meta[fi] = b[3]
    nxt = start_of(b[1])
lv = {'floors': out}
r, t, hist = play(lv)
os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
json.dump({'n': n, 'level': lv, 'meta': meta, 'asis': r}, open(os.path.join(HERE, 'out', '%02d.json' % n), 'w'))
print(n, meta, '\n' + '\n\n'.join(show(f) for f in out))
