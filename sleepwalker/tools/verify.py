"""Re-check every out/*.json with bigger solver budgets: doing nothing must not win, no cheaper
fix may exist, the intended fix must work, and it must be doable in real time. Prints OK/BAD per level."""
import sys, json, glob, os
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from sim import *
from gen import timing
bad = []
for fn in sorted(glob.glob(os.path.join(HERE, 'out', '[0-9]*.json'))):
    d = json.load(open(fn)); lv = d['level']; n = d['n']
    ok = True; notes = []
    for fi, fl in enumerate(lv['floors']):
        want = 'elevator' if any(p['type'] == 'elevator' for p in fl['pieces']) else 'win'
        sp = start_of(fl)
        if run_floor(Board(fl), sp)[0] == want: ok = False; notes.append('asis'); break
        cost = d['meta'][fi]['cost']
        cheap, _ = solve_floor(fl, sp, cost_cap=cost - 1, want=want, budget=200000)
        if cheap is None or cheap: ok = False; notes.append('cheaper' if cheap else 'budget'); break
        sols, free = solve_floor(fl, sp, cost_cap=cost, want=want, budget=400000)
        if not sols: ok = False; notes.append('nosol'); break
        c, dec, r, mu = sols[0]
        if mu: ok = False; notes.append('moved-unplaced'); break
        final = [dict(dec[i]) if i in dec else dict(p) for i, p in enumerate(free)]
        sl = timing(fl, final, sp)[0]
        if sl < 1.0: ok = False; notes.append('slack%.1f' % sl); break
        notes.append('f%d ok slack%.1f' % (fi, sl))
    print(n, 'OK' if ok else 'BAD', notes)
    if not ok: bad.append(n)
print('bad', bad)
