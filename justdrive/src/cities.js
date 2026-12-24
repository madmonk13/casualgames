// The cities you can drive, in the order the picker shows them. Each but Little City is a map
// (cities/<id>/mapdata.js, drawn by tools/design_<id>.py) and its settings (cities/<id>/city.js),
// on this one engine; Little City, the first Just Drive, runs on its own (../littlecity/).
// `save` is the name each city's saves have always gone by, so bests and runs carry over.

export const CITIES = [
  { id: 'littlecity', name: 'Little City', blurb: 'The original: one hilly town, the harbour, the highway and the country', href: '../littlecity/', look: ['#7d9a5c', '#e84a3a'] },
  { id: 'bridgecity', name: 'Bridge City', blurb: 'Pittsburgh, loosely: three rivers and their yellow bridges', save: 'dahntahn', look: ['#26282c', '#f2b01e'] },
  { id: 'fogcity', name: 'Fog City', blurb: 'San Francisco, loosely: steep hills, cable cars and the fog', save: 'fogcity', look: ['#b8402c', '#dfe5ea'] },
  { id: 'surfside', name: 'Surfside', blurb: 'Miami, loosely: Ocean Drive, the causeways and the beach', save: 'magiccity', look: ['#ef7f86', '#3f9ba3'] },
  { id: 'jetcity', name: 'Jet City', blurb: 'Seattle, loosely: the waterfront, Queen Anne Hill and the drizzle', save: 'jetcity', look: ['#3f8a4a', '#56667a'] },
];

const PICK_KEY = 'justdrive.city';

// the city asked for in the address (?city=), or the last one driven
export function chosenCity() {
  const q = new URLSearchParams(location.search).get('city');
  if (q && CITIES.some((c) => c.id === q && !c.href)) return q;
  return null;
}
export function lastCity() {
  try {
    const id = localStorage.getItem(PICK_KEY);
    return CITIES.some((c) => c.id === id) ? id : null;
  } catch {
    return null;
  }
}
export function rememberCity(id) {
  try {
    localStorage.setItem(PICK_KEY, id);
  } catch {
    /* private mode */
  }
}
