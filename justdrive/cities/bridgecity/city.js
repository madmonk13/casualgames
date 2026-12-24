// Bridge City's settings: what the engine needs to know about this city beyond its map
// (mapdata.js). Read through CITY (src/mapdata.js).
// (circuits name their corners by two streets each; the start by one street and a crossing)

export const CITY = {
  id: 'bridgecity',
  name: 'Bridge City',
  about: 'Pittsburgh, loosely: the Golden Triangle and across its rivers',
  save: 'dahntahn',
  water: 'river', crossing: 'Across the rivers', waterY: -7.5,
  start: { street: 'Fort Duquesne Boulevard', cross: '6th Street', toward: [-1, 0] }, // (heading east along the Allegheny: x is west)
  stripes: [0xf2b01e, 0x26282c], // (black and gold)
  scenery: [
    { name: 'West End Bridge', pts: [[1500, 395], [1500, 351], [1500, -329], [1500, -380]], hw: 9, y: 9, color: 0xf2b01e, kind: 'arch' },
    { name: '31st Street Bridge', pts: [[-1480, 440], [-1490, 467], [-1520, 698], [-1525, 725]], hw: 6, y: 8, color: 0xf2b01e, kind: 'arch' },
    { name: 'Hot Metal Bridge', pts: [[-1560, -380], [-1560, -392], [-1560, -625], [-1560, -640]], hw: 6, y: 7, color: 0x6a5a4a, kind: 'truss' },
  ],
  view: [-2300, 2300, -1900, 1900],
  // past the edge: which bank each piece of land is on (flooded from a point on each), and from
  // that its height: Mount Washington straight up behind the South Side, the North Side's hills
  // a good way back, the Hill beyond the Crosstown
  banks: [[200, 1200, 1], [0, -1500, 2], [-1700, 0, 3]],
  bareSlopes: true, // (Mount Washington's face is wooded: nothing built on the steep slopes past the edge)
  landHeight({ x, z, d, n, town, bank, smooth }) {
    if (bank === 2) {
      // (and never right at the back of town: the South Side's last buildings get a strip of flat
      // behind them before the hill goes up)
      const foot = 205 - 165 * smooth(640, 720, x), back = smooth(24, 120, town); // (x is west)
      return 0.5 + (125 * smooth(foot, foot + 210, d) + n * smooth(foot, foot + 60, d) * 2) * back;
    }
    if (bank === 1) return 0.5 + 55 * smooth(650, 1250, d) + n * smooth(600, 700, d);
    if (bank === 3) return 0.5 + 70 * smooth(1160, 1500, -x) * (1 - smooth(150, 450, z)) * smooth(40, 160, d) + n * smooth(1160, 1260, -x);
    return 0.5;
  },
  weather: { first: 90, shower: [25, 25], strength: [0.4, 0.6], dry: [120, 120] },
  gulls: [
  { x: 770, z: 0, y: 18, r: 40, n: 6 }, { x: 150, z: 300, y: 16, r: 50, n: 5 }, { x: -150, z: -400, y: 16, r: 50, n: 5 }, { x: 1150, z: 30, y: 20, r: 50, n: 4 },
  ],
  // Delivery's restaurants: send-ups of real ones, the city's own mostly, and a few chains
  restaurants: [
  'Primo Bruddas', "Eat'n Parked", "Pammy's Diner", 'The Zero Hot Dog Shop', "Mine-O's Pizza", 'Fat Noggins Saloon',
  "DiAnnoyed's Eatery", 'Holey Fish Market', 'Weiner Whirl', "Prentl's Bakery", 'Irony City Tap', 'Smallguy Galley',
  "Harby's", 'Condodo Tacos', 'Six Yinz Burgers', 'Starbux Coffee', 'Dunkem Donuts', "McDougal's",
  'Chipotlé Grill', 'Giant Pigeon Café', "Mancuso's Bread Co.", "Sheetsz", 'Chick-n-Yinz', "Klavin's Ice Cream",
  ],
  // the Time Trial's and the Race's circuits (the ids are what the saves keep)
  circuits: {
    // round the Triangle: along the Allegheny on Fort Duquesne Boulevard to the Crosstown, back
    // along the Mon on Fort Pitt Boulevard, and round the Point on Commonwealth Place
    triangle: { name: 'Golden Triangle', laps: 2, via: [
      ['Fort Duquesne Boulevard', 'Stanwix Street'], ['Fort Duquesne Boulevard', '10th Street'], ['Fort Duquesne Boulevard', 'Crosstown Boulevard'],
      ['Fort Pitt Boulevard', 'Crosstown Boulevard'], ['Fort Pitt Boulevard', 'Grant Street'], ['Fort Pitt Boulevard', 'Stanwix Street'],
      ['Fort Pitt Boulevard', 'Commonwealth Place'], ['Fort Duquesne Boulevard', 'Commonwealth Place'],
    ] },
    // the Three Sisters: over the Clemente, along the North Shore, back over the Carson
    sisters: { name: 'Three Sisters', laps: 3, via: [
      ['Fort Duquesne Boulevard', '6th Street'], ['North Shore Drive', 'Federal Street'], ['North Shore Drive', 'Anderson Street'],
      ['Fort Duquesne Boulevard', '9th Street'],
    ] },
    // over the Mon on the Smithfield Street Bridge, out along Carson Street, back by the river and over the Liberty Bridge
    southside: { name: 'Over the Mon', laps: 2, via: [
      ['Fort Pitt Boulevard', 'Smithfield Street'], ['Station Square Drive', 'Arlington Avenue'], ['Carson Street', 'Arlington Avenue'],
      ['Carson Street', 'South 18th Street'], ['Station Square Drive', 'South 18th Street'], ['Station Square Drive', 'South 10th Street'],
      ['Fort Pitt Boulevard', 'Grant Street'],
    ] },
  },
};
