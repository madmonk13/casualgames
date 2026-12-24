# Just Drive

A casual driving game for the browser, built with Three.js: pick a city, then drive it full of traffic, six ways. There is no build step.

- **🥡 Delivery:** pick up takeout from restaurants and race it to customers before the shift clock runs out.
- **🏁 Relay:** one checkpoint after another, each against its own clock.
- **⏱️ Time Trial:** laps of a circuit on empty streets, against a ghost of your best lap.
- **🏎️ Race:** the Time Trial's circuits against five rival cars, starting from the back of the grid.
- **🚨 Getaway:** the police are after you. Stay free as long as you can.
- **🚗 Joyride:** no clock, no orders, no police.

## The cities

Each one is laid out to remind you of the real place, not to match it: built for driving, every street ends at another street (no dead ends). x is west and z north, in metres.

- **Little City:** the original, on its own engine in `../littlecity/` (a made-up hilly town with a harbour, a highway and the country round it). The picker links to it.
- **Bridge City:** Pittsburgh. The Golden Triangle, the Strip, the North Shore and the South Side, joined by their yellow bridges. Flat, with Mount Washington and the North Side's hills past the rivers.
- **Fog City:** San Francisco. Steep hills from the Embarcadero, cable cars on Powell, California and Hyde, the Golden Gate and Alcatraz out on the bay, and fog rolling in.
- **Surfside:** Miami. Downtown, the causeways over the bay, and Ocean Drive along the beach, with palms. Flat.
- **Jet City:** Seattle. The waterfront, Queen Anne and Capitol Hill, the Space Needle, streetcars up Westlake and Broadway, Mount Rainier on the horizon, and drizzle.

The first visit shows the picker; after that the game goes straight to the last city (`?city=<id>` picks one, and **Change city** on the menu brings the picker back). Each city keeps its own bests, runs and ghosts under the name it had when it was a game of its own (`dahntahn`, `fogcity`, `magiccity`, `jetcity`), so scores from before the merge carry over; the car, controls and settings are shared (`justdrive.prefs.v1`). The old games' folders now just redirect here.

## Run

ES modules need a local server; opening `index.html` directly from disk won't work. Use the bundled dev server, which turns off caching so your edits show up on reload:

```bash
python3 tools/serve.py
```

Then open http://localhost:5196.

## Install on a phone (PWA)

`manifest.json` makes the game installable with its own icon and fullscreen launch, and `sw.js` caches it so it plays offline. Service workers only run on `https://` or `localhost`. If you add a file under `src/`, add it to `SHELL` in `sw.js` (the cities' own files aren't in it: each is cached the first time it's played), and bump `CACHE` on every change so phones pick it up. The icons are drawn by `tools/make_icons.py` (needs Pillow).

## Changing a city

Each city's map is written by its own designer, `tools/design_<id>.py`, into `cities/<id>/mapdata.js` (a few seconds: `python3 tools/design_jetcity.py`). A designer holds the shoreline, any hills, every street as a polyline, the parks, the districts and their building styles, the named towers and the scenery past the edge. They share `tools/build_map.py`, which turns the streets into a graph, traces the blocks from what's left of the land and fits buildings to them, and `tools/osmlib.py`. Each prints how many dead ends there are; keep that at 0. The circuits name their corners by two streets each, and the start by one street and a crossing (both in `cities/<id>/city.js`), so rename a street and check those.

To add a city: a designer, its `cities/<id>/` folder, and an entry in `src/cities.js`.

## Layout

| File | What it does |
| --- | --- |
| `src/boot.js`, `src/cities.js` | Which city: the picker, the list of cities, remembering the last one |
| `cities/<id>/mapdata.js` | Each city's map (generated: see above) |
| `cities/<id>/city.js` | Each city's settings (`CITY`): its start, circuits, restaurants, water, colours, weather, trams, what's on the horizon, how the land past the edge rises |
| `src/main.js` | Renderer, game states, the modes' rules, damage and endings, chase camera, sounds |
| `src/mapdata.js` | Loads the chosen city's map and settings, as `MAP` and `CITY` |
| `src/roads.js` | The street graph: intersections and the streets between them, lanes, lane paths |
| `src/city.js` | The city: the hills (`heightAt`), asphalt, blocks and kerbs laid over them, parks and plazas, the sea walls and edge barriers, buildings (merged into a few meshes per chunk), street furniture, collisions, delivery addresses |
| `src/bridges.js` | The drivable bridges |
| `src/backdrop.js` | Past the edge: the hills carrying on, the bay, everyone else's streets and buildings; and the stadiums |
| `src/bridgedata.js` | The bridges past the edge |
| `src/driving.js` | Car physics: throttle, brakes, steering, grip and slides, jumps, collisions, damage |
| `src/traffic.js`, `src/signals.js`, `src/bump.js` | Traffic, the lights, and how vehicles take a knock |
| `src/police.js` | Police cars: routing, ramming, boxing you in, roadblocks |
| `src/deliveries.js`, `src/relay.js`, `src/trial.js`, `src/race.js` | Delivery, Relay, Time Trial (the circuits and the ghost) and Race (the rivals) |
| `src/ui.js`, `src/arrow.js` | Menu, settings, intro tips, HUD, minimap, results; the guide arrow |
| `src/car.js`, `src/vehicles.js`, `src/rider.js` | The player's car, traffic models, people and bikes |
| `src/environment.js`, `src/nightlights.js`, `src/scenery.js`, `src/audio.js` | Day/night and rain, night glow, clouds and smoke, synthesized sound |
| `src/save.js` | `localStorage` bests for each mode in each city, and the car's style and colours (shared) |
