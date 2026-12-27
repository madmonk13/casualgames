"""Generate levels from specs.py in parallel.
python3 generate.py [seed] [id ...]   (no ids = every level in specs.py)
Each level's map and log go to out/. Try another seed for a different layout."""
import subprocess, sys, json, os
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from specs import S
seed = int(sys.argv[1]) if len(sys.argv) > 1 else 1
only = [int(a) for a in sys.argv[2:]] or sorted(S)
os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
def job(n):
    r = subprocess.run([sys.executable, os.path.join(HERE, 'run_level.py'), str(n), json.dumps(S[n]), str(seed)], capture_output=True, text=True)
    open(os.path.join(HERE, 'out', 'log_%02d.txt' % n), 'w').write(r.stdout + r.stderr)
    return n, r.returncode
with ThreadPoolExecutor(8) as ex:
    for n, rc in ex.map(job, only):
        print(n, 'ok' if rc == 0 else 'FAIL (see out/log_%02d.txt)' % n, flush=True)
