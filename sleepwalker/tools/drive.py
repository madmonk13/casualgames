import sys, json, random, time
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sim import *
from gen import *

def canon(dec):
    return tuple(sorted((d['type'], d['x'], d['y'], d.get('dir')) for d in dec.values()))

def make(spec, seed, tries=4000, verbose=False, end='exit', spawn=None):
    rng = random.Random(seed)
    best = None
    t0=time.time()
    for it in range(tries):
        if time.time()-t0 > spec.get('budget', 20): break
        g = gen_floor(rng, spec['W'], spec['H'], spec['segs'], spec['free'], spec.get('mech', []),
                      n_holes=spec.get('holes', 6), n_walls=spec.get('walls', 4), end=end, spawn=spawn)
        if not g: continue
        floor, free_cells, path = g
        fin = scramble(rng, floor, free_cells, spec['free'], spec.get('move', 0))
        if fin is None: continue
        sp = start_of(floor)
        want = 'win' if end == 'exit' else 'elevator'
        r, t, _ = run_floor(Board(floor, fin), sp)
        if r != want: continue
        r0, t0_, _ = run_floor(Board(floor), sp)
        if r0 == want: continue
        intended = sum(1 for o, f in zip([p for p in floor['pieces'] if is_free(p)], fin) if (o['x'],o['y'],o.get('dir')) != (f['x'],f['y'],f.get('dir')))
        if intended > 1:
            cheap, _ = solve_floor(floor, sp, cost_cap=intended - 1, budget=40000, want=want)
            if cheap is None or cheap: continue
        sols, _ = solve_floor(floor, sp, cost_cap=intended, all_solutions=True, budget=40000, want=want)
        if sols is None:
            mc, uniq = intended, set(range(9))
        else:
            if not sols: continue
            mc = sols[0][0]
            if mc < intended: continue
            uniq = {canon(s[1]) for s in sols if s[0] == mc}
        slack, acts, _ = timing(floor, fin, sp)
        if slack < spec.get('slack', 1.0): continue
        score = -len(uniq) + 0.02*t + (0.5*slack if spec.get('easy') else -0.3*slack)
        if best is None or score > best[0]:
            best = (score, clean(floor), fin, dict(t=t, slack=round(slack,2), uniq=len(uniq), cost=mc, r0=r0))
    return best

def show(floor, fin=None):
    g=[list(r) for r in floor['cells']]
    sym={'arrow':{'N':'^','E':'>','S':'v','W':'<'}}
    for p in floor['pieces']:
        x,y=p['x'],p['y']; t=p['type']
        if t=='start': c='S'
        elif t=='exit': c='X'
        elif t=='elevator': c='@'
        elif t=='arrow': c=sym['arrow'][p['dir']]; c = c if p.get('fixed') else {'^':'n','>':'e','v':'s','<':'w'}[c]
        elif t=='bridge': c = ('=' if p['dir']=='H' else '|') if not p.get('fixed') else ('B' if p['dir']=='H' else 'b')
        elif t=='press': c='P'
        elif t=='belt': c={'N':'↑','S':'↓','E':'→','W':'←'}[p['dir']] if p.get('fixed') else {'N':'⇡','S':'⇣','E':'⇢','W':'⇠'}[p['dir']]
        elif t=='pusher': c={'N':'⬆','S':'⬇','E':'➡','W':'⬅'}[p['dir']]
        else: c='?'
        g[y][x]=c
    return '\n'.join(''.join(r).replace('W','#').replace('F','.').replace('H','o') for r in g)
