// Surfside's settings: what the engine needs to know about this city beyond its map
// (mapdata.js). Read through CITY (src/mapdata.js).
// (circuits name their corners by two streets each; the start by one street and a crossing)

export const CITY = {
  id: 'surfside',
  name: 'Surfside',
  about: 'A made-up Miami: downtown, the bay\'s causeways, the beach',
  save: 'magiccity',
  water: 'water', crossing: 'Across the bay', waterY: -2.0,
  start: { street: 'Ocean Drive', cross: '5th Street', toward: [0, 1] },
  stripes: [0xef7f86, 0xf4f1ea], // (coral and white)
  palms: 0.85, // (the share of the trees that are palms)
  poleColor: 0xd9dcd6, // (pale lamp posts, like the beach's)
  lightRoofs: true, // (low ones roofed pale against the sun)
  tanks: false, // (no water tanks on the roofs)
  tintFirst: true, // (a building's own tint over its landmark's)
  view: [-2300, 2300, -1900, 1900],
  bed: 3, waterColor: 0x3f9ba3, mapWater: '#3f9ba3',
  // past the edge, the land's all but flat: a metre or so up from the water, rising a little inland;
  // sand along the ocean, otherwise built up with a green patch here and there
  landHeight: ({ d, n, smooth }) => 0.3 + 1.2 * smooth(0, 120, d) + n * 0.2 * smooth(10, 60, d),
  landColor: ({ x, i, j, hash2 }) => (x < -950 ? 'sand' : hash2(i >> 2, j >> 2, 5) < 0.15 ? 'grass' : 'paved'),
  sceneryTints: [0xefe6d6, 0xf2efe8, 0xe2d4bf, 0x8fb5c4, 0xa9c2cc, 0xf4c7d0, 0xbfe6dc, 0xdde6ea, 0xf5ead2, 0x7fa4b8],
  boats: { x: [-1450, 600], z: [-1150, 1100], far: -1150, ends: 750 }, // (anchored about the bay and off the beach)
  ridges: [{ r: 1, lo: 0.002, hi: 0.012, haze: 0.6, seed: 1.7, n: 200 }, { r: 0.93, lo: 0.001, hi: 0.007, haze: 0.4, seed: 5.3, n: 160 }], // (flat: just a low haze along the horizon)
  weather: { first: 90, shower: [25, 25], strength: [0.4, 0.6], dry: [120, 120] },
  gulls: [
  { x: -1000, z: -250, y: 14, r: 45, n: 6 }, { x: -1000, z: 320, y: 14, r: 50, n: 5 }, { x: -80, z: 120, y: 16, r: 60, n: 5 }, { x: 290, z: -670, y: 14, r: 40, n: 4 },
  ],
  // Delivery's restaurants: send-ups of real ones, the city's own mostly, and a few chains
  restaurants: [
  "Versaille-ish", "Joe's Stone Crabby", 'La Sandwichería-ish', "Puerto Sagüita", 'Café La Ventanita', 'El Rey de las Fritas-ish',
  "Big Pink-ish Diner", 'News Café-ish', "Pollo Tropicalish", "Cuban Guys Bakery", 'Havana Hideaway', 'Taquería Flamingo',
  'Mojito Max', 'Croqueta King', 'Pastelito Palace', 'Starbux Coffee', 'Dunkem Donuts', "McDougal's",
  'Chipotlé Grill', "Publixx Subs", 'Burger Kingdom', 'Cafecito Corner', 'Stone Crab Shack', 'Key Lime Kitchen',
  ],
  // the Time Trial's and the Race's circuits (the ids are what the saves keep)
  circuits: {
    // up Ocean Drive past Lummus Park and the hotels, back down Washington Avenue
    beach: { name: 'Ocean Drive', laps: 3, via: [
      ['Ocean Drive', 'South Pointe Drive'], ['Ocean Drive', '5th Street'], ['Ocean Drive', '12th Street'],
      ['Washington Avenue', '12th Street'], ['Washington Avenue', '5th Street'], ['Washington Avenue', 'South Pointe Drive'],
    ] },
    // over the bay on MacArthur, up Alton Road, back over on the Venetian, down Biscayne Boulevard
    bay: { name: 'Causeways', laps: 2, via: [
      ['Biscayne Boulevard', 'MacArthur Causeway'], ['MacArthur Causeway', 'Star Island Bridge'], ['Alton Road', 'MacArthur Causeway'],
      ['Alton Road', 'Venetian Causeway'], ['Biscayne Boulevard', 'Venetian Causeway'],
    ] },
    // round downtown: Biscayne Boulevard along the bay, NE 13th Street, NW 3rd Avenue, SE 2nd Street
    downtown: { name: 'Downtown', laps: 2, via: [
      ['Biscayne Boulevard', 'SE 2nd Street'], ['Biscayne Boulevard', 'NE 13th Street'], ['NW 3rd Avenue', 'NE 13th Street'],
      ['NW 3rd Avenue', 'SE 2nd Street'],
    ] },
  },
};
