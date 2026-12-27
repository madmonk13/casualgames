"""Write out/*.json into ../levels.js. A level replaces the one with the same id, or is added.
Names and hints come from names.json. Bumps the ?v= cache-buster in index.html and editor.html."""
import json, glob, os, re, hashlib
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(HERE)
src = os.path.join(GAME, 'levels.js')
s = open(src).read()
head = s[:s.index('[')]
levels = json.loads(s[s.index('['):s.rindex(']') + 1])
NAMES = json.load(open(os.path.join(HERE, 'names.json')))
for fn in sorted(glob.glob(os.path.join(HERE, 'out', '[0-9]*.json'))):
    d = json.load(open(fn)); n = d['n']
    floors = []
    for f in d['level']['floors']:
        ps = []
        for p in f['pieces']:
            q = {k: v for k, v in p.items() if not k.startswith('_')}
            if q['type'] in ('press', 'pusher'): q['fixed'] = True
            ps.append(q)
        floors.append({'cols': f['cols'], 'rows': f['rows'], 'cells': f['cells'], 'pieces': ps})
    nm, hint = NAMES.get(str(n), ['Level %d' % n, ''])
    lv = {'id': n, 'name': nm, 'hint': hint, 'floors': floors}
    i = next((i for i, l in enumerate(levels) if l['id'] == n), None)
    if i is None: levels.append(lv)
    else: levels[i] = lv
levels.sort(key=lambda l: l['id'])
new = head + json.dumps(levels, indent=2, ensure_ascii=False) + ';\n'
if new == s:
    print('levels.js unchanged (%d levels)' % len(levels))
else:
    open(src, 'w').write(new)
    v = hashlib.md5(new.encode()).hexdigest()[:6]
    for page in ('index.html', 'editor.html'):
        p = os.path.join(GAME, page); h = open(p).read()
        open(p, 'w').write(re.sub(r'levels\.js(\?v=[\w]+)?"', 'levels.js?v=%s"' % v, h))
    print('%d levels written; cache-buster v=%s' % (len(levels), v))
