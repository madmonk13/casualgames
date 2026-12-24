// The city being driven: its map (MAP) and its settings (CITY), loaded before anything else
// (boot.js only loads the game once a city's chosen: ?city= in the address).
import { chosenCity } from './cities.js';

const id = chosenCity() || 'jetcity';
const [mapModule, cityModule] = await Promise.all([import(`../cities/${id}/mapdata.js`), import(`../cities/${id}/city.js`)]);
export const MAP = mapModule.MAP;
export const CITY = cityModule.CITY;
