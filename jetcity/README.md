# Just Drive: Jet City

A casual driving game for the browser, built with Three.js: Seattle, loosely, hills and all, full of traffic, six ways to drive it. It's a fork of Just Drive: Fog City (itself from Bridge City: the car, the traffic, the police, the modes, sound and day/night come from there) on a map of its own. There is no build step.

- **🥡 Delivery:** pick up takeout from restaurants and race it to customers before the shift clock runs out.
- **🏁 Relay:** one checkpoint after another, each against its own clock.
- **⏱️ Time Trial:** laps of a circuit on empty streets, against a ghost of your best lap.
- **🏎️ Race:** the Time Trial's circuits against five rival cars, starting from the back of the grid.
- **🚨 Getaway:** the police are after you. Stay free as long as you can.
- **🚗 Joyride:** no clock, no orders, no police.

Saves and the service worker's cache go by `jetcity`, apart from the other cities'.

## Run

ES modules need a local server; opening `index.html` directly from disk won't work. Use the bundled dev server, which turns off caching so your edits show up on reload:

```bash
python3 tools/serve.py
```

Then open http://localhost:5180.

## Install on a phone (PWA)

`manifest.json` makes the game installable with its own icon and fullscreen launch, and `sw.js` caches it so it plays offline. Service workers only run on `https://` or `localhost`. If you add a file under `src/`, add it to `SHELL` in `sw.js`, and bump `CACHE` on every change so phones pick it up. The icons are drawn by `tools/make_icons.py` (needs Pillow).

## The map

Laid out to remind you of Seattle, not to match it: built for driving, every street ends at another street (no dead ends). x is west and z north, in metres.

- **The hills:** Queen Anne Hill rises steeply to about 90 m at the north end, Capitol Hill and First Hill climb away east of downtown, and downtown itself steps up from the water. As in Just Drive, the streets are level across, kerb to kerb, and each intersection is a level plateau, so every block is one straight grade and every crossing a crest: take one fast going downhill and you fly. The waterfront, the lake shore and the stadium flats are level.
- **The grid:** the avenues run north-south from Alaskan Way on the water out to Broadway on Capitol Hill (their names change north of Denny: 1st becomes Queen Anne Avenue, 6th becomes Aurora, 7th becomes Westlake), and the streets run east-west from S Atlantic up to W McGraw on top of Queen Anne.
- **The waterfront:** Alaskan Way along Elliott Bay from the stadiums to Belltown, then Elliott Avenue swinging round the shore under Queen Anne. Pike Place Market and its red sign stand at the foot of Pike.
- **Seattle Center:** the Space Needle and the arena in a park of their own between Denny and Mercer; 2nd and 3rd stop either side of it.
- **South Lake Union:** out to the lake along Valley Street, with the Spheres by the Amazon towers. Streetcars run up Westlake to the lake and up Broadway on Capitol Hill.
- **South of Yesler:** Pioneer Square and Smith Tower, the International District, and the two stadiums by the water.
- **The towers:** Columbia Center, the Municipal Tower, 1201 Third, Rainier Square, Two Union Square and the rest of downtown.
- **Past the edge**, for the view: Capitol Hill and the Central District carrying on past Broadway, the top of Queen Anne, SoDo, Magnolia across the bay, Mount Rainier to the south-east and the Olympics across the water. The sea walls and the barriers at the edge of town keep you in; go over a sea wall and it's a splash, and you're put back.

The Time Trial and Race circuits: **The Waterfront** (2 laps: up Alaskan Way, round Elliott, across Mercer and back down 1st through Belltown and Pioneer Square), **Queen Anne Hill** (2 laps: up Queen Anne Avenue to the top, along McGraw and back down Aurora) and **Lake Union** (2 laps: up Westlake to the lake, along Valley, up Broadway and down Pine).

## How it plays

- **Touch controls are split screen.** Put your left thumb down anywhere on the left half: push up to accelerate, pull down to brake, and keep pulling once stopped to reverse. Put your right thumb down anywhere on the right half and slide left or right to steer.
- **Keyboard:** ↑/↓ or W/S for gas and brake (hold ↓ to reverse), ←/→ or A/D to steer, Space for the brake alone, P or Esc to pause, M to mute, C to switch between the view behind the car and the one from inside it. On the menu, 1 to 6 start the modes.
- **Driving:** real brakes and reverse; brake hard while steering at speed and the back steps out into a slide. Sidewalks, parks and the waterfront are drivable; buildings, trees and lamps aren't. Every crash costs the car health; at zero it's totaled.
- **Traffic** drives on the right, stops at the lights, queues and turns; the police route along the streets and over the bridges after you.
- **Day and night** cycle every twenty minutes, with lit windows and a light drizzle fairly often.
- **Carrying on:** a run in progress is saved every few seconds, so if the page reloads the menu offers to continue it.

## Changing the map

`tools/design_map.py` writes `src/mapdata.js` (about two seconds: `python3 tools/design_map.py`). It holds the shoreline, the hills (`HILLS`, turned into heights at the grid's crossings by `terrain()`), every street as a polyline (`street()`), the parks and stadiums, the districts and their building styles (`STYLE`), the named towers (`LANDMARKS`) and the scenery past the edge (`outside()`). It uses `tools/build_map.py` as a library: that turns the streets into a graph, traces the blocks from what's left of the land, and fits buildings to them. It prints how many dead ends there are; keep that at 0. The circuits name their corners by two streets each (`CIRCUITS` in `src/trial.js`), and the start by one (`START` in `src/main.js`), so rename a street and check those.

## Layout

| File | What it does |
| --- | --- |
| `src/main.js` | Renderer, game states, the modes' rules, damage and endings, chase camera, sounds |
| `src/mapdata.js` | The map (generated: see above) |
| `src/roads.js` | The street graph: intersections and the streets between them, lanes, lane paths |
| `src/city.js` | The city: the hills (`heightAt`), asphalt, blocks and kerbs laid over them, parks and plazas, the sea walls and edge barriers, buildings (merged into a few meshes per chunk), street furniture, collisions, delivery addresses |
| `src/bridges.js` | The drivable bridges (none in Jet City) |
| `src/backdrop.js` | Past the edge: the hills carrying on, the bay, everyone else's streets and buildings; and the stadiums |
| `src/bridgedata.js` | The bridges past the edge |
| `src/driving.js` | Car physics: throttle, brakes, steering, grip and slides, jumps, collisions, damage |
| `src/traffic.js`, `src/signals.js`, `src/bump.js` | Traffic, the lights, and how vehicles take a knock |
| `src/police.js` | Police cars: routing, ramming, boxing you in, roadblocks |
| `src/deliveries.js`, `src/relay.js`, `src/trial.js`, `src/race.js` | Delivery, Relay, Time Trial (the circuits and the ghost) and Race (the rivals) |
| `src/ui.js`, `src/arrow.js` | Menu, settings, intro tips, HUD, minimap, results; the guide arrow |
| `src/car.js`, `src/vehicles.js`, `src/rider.js` | The player's car, traffic models, people and bikes |
| `src/environment.js`, `src/nightlights.js`, `src/scenery.js`, `src/audio.js` | Day/night and rain, night glow, clouds and smoke, synthesized sound |
| `src/save.js` | `localStorage` bests for each mode, and the car's style and colours |
