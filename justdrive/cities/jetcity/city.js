// Jet City's settings: what the engine needs to know about this city beyond its map
// (mapdata.js). Read through CITY (src/mapdata.js).
// (circuits name their corners by two streets each; the start by one street and a crossing)

export const CITY = {
  id: 'jetcity',
  name: 'Jet City',
  about: 'Seattle, loosely: its hills, its waterfront and its lake',
  save: 'jetcity',
  water: 'bay', crossing: 'Across the bay', waterY: -7.5,
  start: { street: 'Alaskan Way', cross: 'Yesler Way', toward: [0, 1] }, // (the bay on your left, downtown climbing away on your right)
  stripes: [0xf2b01e, 0x26282c],
  view: [-2000, 2300, -1800, 3000],
  // the streetcars: up Westlake from Denny to the lake, and up Broadway from Jackson to Denny
  lines: [
    { name: 'Westlake Avenue N', cars: 2, keep: (a, b) => Math.max(a.z, b.z) <= 1761 },
    { name: 'Broadway', cars: 2, keep: (a, b) => Math.min(a.z, b.z) >= -461 },
  ],
  lineCar: 'streetcar', lineSpeed: 9,
  horizon: 'rainier',
  // drizzle more than downpour: wet about a quarter of the time, but light; and now and then mist
  weather: { first: 90, shower: [30, 30], strength: [0.25, 0.35], dry: [90, 90] },
  fog: { first: 200, bank: [30, 30], thick: [0.35, 0.35], clear: [180, 150], morning: 0.4 },
  gulls: [
  { x: 820, z: -500, y: 16, r: 50, n: 6 }, { x: 820, z: 450, y: 18, r: 45, n: 6 }, { x: 980, z: 1400, y: 16, r: 50, n: 4 }, { x: -600, z: 1950, y: 16, r: 50, n: 5 },
  ],
  // Delivery's restaurants: send-ups of real ones, the city's own mostly, and a few chains
  restaurants: [
  'Pike Place Fish Fling', 'Acres of Clams-ish', "Dick's-ish Drive-In", 'Piroshky Piroshky Piroshky', "Beecher's-ish Cheese", 'Top Pot-ish Doughnuts',
  'Molly Moon-ish Ice Cream', 'Teriyaki Tsunami', 'Cream Cheese Dogs', 'Emerald Chowder House', "Ezell's-ish Chicken", 'Salumi-ish Sandwiches',
  'Dim Sum Drizzle', 'Pho Real Seattle', 'Canlis-ish', 'The Walrus and the Carpenter-ish', 'Rainier Burgers', 'Space Noodle',
  'The Original Starbux', 'Dunkem Donuts', "McDougal's", 'Chipotlé Grill', 'Drizzle Coffee', 'Grunge Grill',
  ],
  // the Time Trial's and the Race's circuits (the ids are what the saves keep)
  circuits: {
    // (the ids are the ones the saves keep: Bridge City's circuits')
    // along the waterfront: up Alaskan Way past the piers, round the shore on Elliott, back across
    // Lower Queen Anne on Mercer and down 1st through Belltown, Pike Place and Pioneer Square
    triangle: { name: 'The Waterfront', laps: 2, via: [
      ['Alaskan Way', 'S King Street'], ['Alaskan Way', 'Pike Street'], ['Elliott Avenue', 'Denny Way'], ['10th Avenue W', 'Mercer Street'],
      ['Queen Anne Avenue N', 'Mercer Street'], ['1st Avenue', 'Denny Way'], ['1st Avenue', 'Pike Street'], ['1st Avenue S', 'S King Street'],
    ] },
    // up Queen Anne Avenue to the top of the hill, along McGraw, back down Aurora with a jog on Highland and Roy
    sisters: { name: 'Queen Anne Hill', laps: 2, via: [
      ['Queen Anne Avenue N', 'Mercer Street'], ['Queen Anne Avenue N', 'W McGraw Street'], ['Aurora Avenue N', 'W McGraw Street'],
      ['Aurora Avenue N', 'W Highland Drive'], ['4th Avenue N', 'W Highland Drive'], ['4th Avenue N', 'Roy Street'], ['Aurora Avenue N', 'Roy Street'],
      ['Aurora Avenue N', 'Mercer Street'],
    ] },
    // up Westlake to the lake, along its shore on Valley, up Broadway on Capitol Hill and down Pine into town
    southside: { name: 'Lake Union', laps: 2, via: [
      ['Westlake Avenue N', 'Denny Way'], ['Westlake Avenue N', 'Valley Street'], ['Broadway E', 'Valley Street'], ['Broadway', 'Pine Street'],
      ['8th Avenue', 'Pine Street'], ['8th Avenue', 'Denny Way'],
    ] },
  },
};
