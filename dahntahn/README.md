# Just Drive: Bridge City

A casual driving game for the browser, built with Three.js: Pittsburgh, loosely, full of traffic, six ways to drive it. It's a fork of Just Drive (the car, the traffic, the police, the modes, sound and day/night come from there) on a map of its own. There is no build step.

- **🥡 Delivery:** pick up takeout from restaurants and race it to customers before the shift clock runs out.
- **🏁 Relay:** one checkpoint after another, each against its own clock.
- **⏱️ Time Trial:** laps of a circuit on empty streets, against a ghost of your best lap.
- **🏎️ Race:** the Time Trial's circuits against five rival cars, starting from the back of the grid.
- **🚨 Getaway:** the police are after you. Stay free as long as you can.
- **🚗 Joyride:** no clock, no orders, no police.

(It was called Dahntahn at first. The folder, the saved games' `localStorage` keys and the service worker's cache still go by that name, so saves carry over.)

## Run

ES modules need a local server; opening `index.html` directly from disk won't work. Use the bundled dev server, which turns off caching so your edits show up on reload:

```bash
python3 tools/serve.py
```

Then open http://localhost:5177.

## Install on a phone (PWA)

`manifest.json` makes the game installable with its own icon and fullscreen launch, and `sw.js` caches it so it plays offline. Service workers only run on `https://` or `localhost`. If you add a file under `src/`, add it to `SHELL` in `sw.js`, and bump `CACHE` on every change so phones pick it up. The icons are drawn by `tools/make_icons.py` (needs Pillow).

## The map

Laid out by hand to remind you of Pittsburgh, not to match it: built for driving, every street ends at another street (no dead ends), and all of it is flat apart from the hills round the edge. x is west and z north, in metres.

- **The Golden Triangle:** downtown, the wedge between the Allegheny (north) and the Monongahela (south), with Point State Park and its fountain at the tip where they meet to make the Ohio. Two street grids, one square to each river, meet along Liberty Avenue. Fort Duquesne Boulevard and Fort Pitt Boulevard run along the banks; Commonwealth Place closes them off at the Point and the Crosstown at the other end. The towers include the U.S. Steel Tower, PPG Place with its glass spires, the Gulf Tower and Fifth Avenue Place; Market Square and Mellon Square are open green squares.
- **The Strip and Uptown:** east of the Crosstown, between the rivers: brick warehouses along Smallman Street and Penn, rowhouses and shops along Fifth, Forbes and Centre.
- **The North Shore:** across the Allegheny. Acrisure Stadium and PNC Park, each on a lawn of its own (you can drive round them, not into them), then offices and the North Side's streets up to Ridge Avenue.
- **The South Side:** across the Mon. Station Square, Carson Street and Sarah Street, with Mount Washington straight up behind it and the Duquesne and Monongahela Inclines running up its face.
- **The bridges**, all drivable, all yellow: the Three Sisters (the Clemente, Warhol and Carson, off 6th, 7th and 9th Streets) hang from chains between their towers; the Fort Duquesne and Fort Pitt are tied arches off the Point; the 16th Street, Smithfield Street, Liberty and Birmingham Bridges are plain girders. Railings keep you on them.
- **Past the edge**, for the view: the North Side's hills, the West End over the Ohio, Lawrenceville and the Hill past the Strip, Oakland's Cathedral of Learning far off, and three more bridges you can't reach. The river walls and the barriers at the edge of town keep you in; go over a river wall and it's a splash, and you're put back.

The Time Trial and Race circuits: **Golden Triangle** (2.5 km, 2 laps: along both boulevards and round the Point), **Three Sisters** (1 km, 3 laps: over the Clemente, along the North Shore, back over the Carson) and **Over the Mon** (2.3 km, 2 laps: the Smithfield Street Bridge, out along Carson Street, back over the Liberty Bridge).

## How it plays

- **Touch controls are split screen.** Put your left thumb down anywhere on the left half: push up to accelerate, pull down to brake, and keep pulling once stopped to reverse. Put your right thumb down anywhere on the right half and slide left or right to steer.
- **Keyboard:** ↑/↓ or W/S for gas and brake (hold ↓ to reverse), ←/→ or A/D to steer, Space for the brake alone, P or Esc to pause, M to mute, C to switch between the view behind the car and the one from inside it. On the menu, 1 to 6 start the modes.
- **Driving:** real brakes and reverse; brake hard while steering at speed and the back steps out into a slide. Sidewalks, parks and the riverwalks are drivable; buildings, trees and lamps aren't. Every crash costs the car health; at zero it's totaled.
- **Traffic** drives on the right, stops at the lights, queues and turns; the police route along the streets and over the bridges after you.
- **Day and night** cycle every twenty minutes, with lit windows and rain showers now and then.
- **Carrying on:** a run in progress is saved every few seconds, so if the page reloads the menu offers to continue it.

## Changing the map

`tools/design_map.py` writes `src/mapdata.js` (about two seconds: `python3 tools/design_map.py`). It holds the rivers' banks, every street as a polyline (`street()`, `bridge()`), the parks and stadiums, the districts and their building styles (`STYLE`), the named towers (`LANDMARKS`) and the scenery past the edge (`outside()`). It uses `tools/build_map.py` as a library: that turns the streets into a graph, traces the blocks from what's left of the land, and fits buildings to them. It prints how many dead ends there are; keep that at 0. The circuits name their corners by two streets each (`CIRCUITS` in `src/trial.js`), and the start by one (`START` in `src/main.js`), so rename a street and check those.

`tools/osm/` and the OpenStreetMap side of `build_map.py` are from the first version of the map, which was made from OpenStreetMap data; the map no longer uses them.

## Layout

| File | What it does |
| --- | --- |
| `src/main.js` | Renderer, game states, the modes' rules, damage and endings, chase camera, sounds |
| `src/mapdata.js` | The map (generated: see above) |
| `src/roads.js` | The street graph: intersections and the streets between them, lanes, lane paths |
| `src/city.js` | The city: asphalt, blocks and kerbs, parks and plazas, the river walls and edge barriers, buildings (merged into a few meshes per chunk), street furniture, collisions, delivery addresses |
| `src/bridges.js` | The drivable bridges' railings, deck edges, piers, towers, chains and arches |
| `src/backdrop.js` | Past the edge: the hills, the rivers, everyone else's streets and buildings, the bridges you can't drive; and the stadiums, the fountain and the inclines |
| `src/bridgedata.js` | The bridges past the edge |
| `src/driving.js` | Car physics: throttle, brakes, steering, grip and slides, jumps, collisions, damage |
| `src/traffic.js`, `src/signals.js`, `src/bump.js` | Traffic, the lights, and how vehicles take a knock |
| `src/police.js` | Police cars: routing, ramming, boxing you in, roadblocks |
| `src/deliveries.js`, `src/relay.js`, `src/trial.js`, `src/race.js` | Delivery, Relay, Time Trial (the circuits and the ghost) and Race (the rivals) |
| `src/ui.js`, `src/arrow.js` | Menu, settings, intro tips, HUD, minimap, results; the guide arrow |
| `src/car.js`, `src/vehicles.js`, `src/rider.js` | The player's car, traffic models, people and bikes |
| `src/environment.js`, `src/nightlights.js`, `src/scenery.js`, `src/audio.js` | Day/night and rain, night glow, clouds and smoke, synthesized sound |
| `src/save.js` | `localStorage` bests for each mode, and the car's style and colours |
