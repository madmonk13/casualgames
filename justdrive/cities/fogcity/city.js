// Fog City's settings: what the engine needs to know about this city beyond its map
// (mapdata.js). Read through CITY (src/mapdata.js).
// (circuits name their corners by two streets each; the start by one street and a crossing)

export const CITY = {
  id: 'fogcity',
  name: 'Fog City',
  about: 'San Francisco, loosely: its hills, its bay and its bridges',
  save: 'fogcity',
  water: 'bay', crossing: 'Across the bay', waterY: -7.5,
  start: { street: 'The Embarcadero', cross: 'Market Street', toward: [0, 1] },
  stripes: [0xf2b01e, 0x26282c],
  view: [-2300, 2300, -1900, 1900],
  // the cable cars: each line a street (by name), which stretch of it (keep), how many ride it
  lines: [
    { name: 'Powell Street', cars: 3 },
    { name: 'California Street', cars: 3 },
    { name: 'Hyde Street', cars: 2, keep: (a, b) => Math.min(a.z, b.z) >= 189 },
  ],
  lineCar: 'cablecar', lineSpeed: 6.5, // (m/s: the cable itself does about 4, but this is a game)
  horizon: 'goldengate',
  weather: { first: 150, shower: [25, 25], strength: [0.4, 0.6], dry: [120, 120] },
  // fog banks rolling in off the bay (first, how long each lasts, how thick, the clear spells
  // between), on top of a morning fog this thick
  fog: { first: 45, bank: [40, 40], thick: [0.55, 0.45], clear: [70, 80], morning: 0.75 },
  gulls: [
  { x: -640, z: 140, y: 18, r: 40, n: 6 }, { x: 500, z: 1390, y: 16, r: 50, n: 6 }, { x: 1100, z: 1430, y: 16, r: 40, n: 4 }, { x: -950, z: -150, y: 20, r: 50, n: 4 },
  ],
  // Delivery's restaurants: send-ups of real ones, the city's own mostly, and a few chains
  restaurants: [
  'Bodacious Boudin', 'Tartine-ish', 'House of Prime Rob', 'The Slanted Door', 'Swann Lake Oysters', 'Tadich Grilled',
  'Hog Island Hoagies', 'Zuni Café', 'Golden Boy-oh-boy Pizza', 'Mitchell-ish Ice Cream', 'Blue Bottle Episode', 'Philz-ish Coffee',
  'Super Duper Duper', "In-N-Outta", 'La Taqueria Taqueria', 'El Farolito-ish', 'Burma Superb', 'Nopa-ish',
  'Starbux Coffee', 'Dunkem Donuts', "McDougal's", 'Chipotlé Grill', 'Sourdough Joe', 'Fog Hog BBQ',
  ],
  // the Time Trial's and the Race's circuits (the ids are what the saves keep)
  circuits: {
    // (the ids are the ones the saves keep: Bridge City's circuits')
    // along the waterfront: up the Embarcadero to the Wharf, back over the shoulder of Russian Hill
    // on Bay Street and down through North Beach
    triangle: { name: 'The Waterfront', laps: 2, via: [
      ['The Embarcadero', 'Market Street'], ['The Embarcadero', 'Broadway'], ['The Embarcadero', 'Jefferson Street'], ['Jefferson Street', 'Hyde Street'],
      ['Hyde Street', 'Bay Street'], ['Bay Street', 'Kearny Street'], ['Kearny Street', 'Broadway'], ['Kearny Street', 'Sutter Street'],
    ] },
    // over Nob Hill and Russian Hill: up California, along the top on Hyde, down Union and back up Stockton
    sisters: { name: 'Over the Hills', laps: 2, via: [
      ['California Street', 'Kearny Street'], ['California Street', 'Hyde Street'], ['Hyde Street', 'Union Street'], ['Union Street', 'Stockton Street'],
      ['Stockton Street', 'Pine Street'], ['Pine Street', 'Kearny Street'],
    ] },
    // out over the Bay Bridge to the island, round it and back, and along King past the ballpark
    southside: { name: 'Bay Bridge', laps: 2, via: [
      ['The Embarcadero', 'Folsom Street'], ['Avenue D', 'Gateview Avenue'], ['Avenue D', 'Clipper Cove Way'], ['Avenue of the Palms', 'Clipper Cove Way'],
      ['The Embarcadero', 'King Street'], ['King Street', '3rd Street'], ['3rd Street', 'Folsom Street'],
    ] },
  },
};
