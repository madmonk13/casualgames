# Sleepwalker level generator

Python 3, no extra packages. Run from anywhere; everything is written to `tools/out/` (git-ignored).

- `sim.py`: copy of the game's movement rules (`tick()` in `../index.html`), plus the exact solver. **If you change the rules in the game, change them here too.**
- `gen.py` / `drive.py`: build Sam's route first, then scramble some free pieces. A candidate is kept only if:
  - doing nothing never wins;
  - no fix with fewer piece changes exists;
  - the fix can be done in real time while Sam walks.
- `specs.py`: the recipe for each level (size, route length, free pieces, which mechanics).

## Make levels

1. Add or edit a recipe in `specs.py`, and add a name and hint in `names.json`.
2. `python3 generate.py [seed] [id ...]`: for example, `python3 generate.py 1 25 26`. Each floor searches for up to `budget` seconds (150 by default). Maps print to `out/log_NN.txt`; use another seed for a different layout.
3. `python3 verify.py`: re-checks everything in `out/` with bigger solver budgets. Regenerate (new seed) any level marked BAD.
4. `python3 merge.py`: writes `out/` into `../levels.js`. A level replaces the one with the same id, or is added. It also bumps the `levels.js?v=` cache-buster in `index.html` and `editor.html`.

## In-browser check (optional)

`python3 solutions.py` writes `out/solutions.json`. Open the game, then in the console:

1. Set `window.__SOL = <contents of solutions.json>`.
2. Paste `harness.js`.

It plays each level's solution through the real `tick()` and prints `id:win/asis-…` for each. Every level should say `win`, and none should say `ASIS-WIN`.

## Map key in the logs

`#` wall, `.` floor, `o` hole, `S` start, `X` exit, `@` elevator. Fixed arrows are `^ > v <`; free arrows are `n e s w`. Bridges: `B b` fixed, `= |` free. `P` press. Fixed belts `↑ → ↓ ←`, free belts `⇡ ⇢ ⇣ ⇠`. Pushers `⬆ ➡ ⬇ ⬅`.
