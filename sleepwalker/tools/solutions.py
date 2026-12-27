"""Solve every out/*.json and save out/solutions.json (used by harness.js for the in-browser check)."""
import sys, json, glob, os
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from sim import *
res = {}
for fn in sorted(glob.glob(os.path.join(HERE, 'out', '[0-9]*.json'))):
    d = json.load(open(fn)); lv = d['level']; n = d['n']
    per = []
    for fi, fl in enumerate(lv['floors']):
        want = 'elevator' if any(p['type'] == 'elevator' for p in fl['pieces']) else 'win'
        sp = start_of(fl)
        sols, free = solve_floor(fl, sp, cost_cap=d['meta'][fi]['cost'], want=want, budget=400000)
        if not sols: per.append(None); continue
        c, dec, r, mu = sols[0]
        final = []
        for i, p in enumerate(free):
            q = dict(dec[i]) if i in dec else dict(p)
            if i in mu: q['x'], q['y'] = -5, -5
            final.append(q)
        per.append(final)
    cfg = [[q for q in f if q['x'] >= 0] if f else None for f in per]
    r = play(lv, cfg)[0]
    res[n] = {'sol': per, 'check': r}
    print(n, r, [len(f) if f else None for f in per])
json.dump(res, open(os.path.join(HERE, 'out', 'solutions.json'), 'w'))
