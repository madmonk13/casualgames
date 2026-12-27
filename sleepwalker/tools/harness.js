/* Sleepwalker solution check: run in the game page console after setting window.__SOL to out/solutions.json (see README). */
(() => {
  window.doElevator = () => {}; window.winLevel = () => {}; window.loseLife = () => {}; window.startTick = () => {};
  clearInterval(ticker);
  const results = [];
  for (const [n, sol] of Object.entries(window.__SOL)) {
    const li = levels.findIndex(l => l.id === +n);
    levelIdx = li; lives = 3;
    let fi = 0, spawn = null, out = '?', ticks = 0;
    for (let hop = 0; hop < 5; hop++) {
      loadFloor(fi, spawn); clearInterval(ticker);
      const want = sol.sol[fi];
      if (want) freePieces = want.filter(q => q.x >= 0).map(q => ({ ...q }));
      phase = 'play'; tickCount = 0;
      while (phase === 'play' && ticks < 2000) { tick(); ticks++; }
      if (phase === 'elevator') {
        const el = pieceAt(sam.x, sam.y, 'elevator');
        fi = el.toFloor; spawn = { x: el.toX, y: el.toY, dir: el.toDir }; continue;
      }
      out = phase; break;
    }
    /* as-is (no changes) must not win */
    levelIdx = li; loadFloor(0, null); clearInterval(ticker); phase = 'play'; tickCount = 0; let t2 = 0;
    while (phase === 'play' && t2 < 400) { tick(); t2++; }
    results.push(n + ':' + out + '/' + (phase === 'win' ? 'ASIS-WIN' : 'asis-' + phase));
  }
  clearInterval(ticker);
  return results.join(' ');
})()
