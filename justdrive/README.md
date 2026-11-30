# Just Drive

A casual driving game for the browser, built with Three.js: one hilly city full of traffic, three ways to drive it. It grew out of No Brakes (the car, traffic models, sound and day/night come from there) by way of two forks, Drop Rush and Getaway, which it merges. There is no build step.

- **🥡 Delivery:** pick up takeout from restaurants and race it to customers before the shift clock runs out.
- **🚨 Getaway:** the police are after you. Stay free as long as you can.
- **🚗 Joyride:** no clock, no orders, no police.

## Run

ES modules need a local server; opening `index.html` directly from disk won't work. Use the bundled dev server, which turns off caching so your edits show up on reload:

```bash
python3 tools/serve.py
```

Then open http://localhost:5176.

## Install on a phone (PWA)

`manifest.json` makes the game installable with its own icon and fullscreen launch, and `sw.js` caches it so it plays offline. Service workers only run on `https://` or `localhost`. If you add a file under `src/`, add it to `SHELL` in `sw.js`, and bump `CACHE` on every change so phones pick it up. The icons are drawn by `tools/make_icons.py` (needs Pillow).

## How it plays

- **Touch controls are split screen.** Put your left thumb down anywhere on the left half: push up to accelerate, pull down to brake, and keep pulling once stopped to reverse. Put your right thumb down anywhere on the right half and slide left or right to steer. Each joystick appears where your thumb lands and springs back when you let go.
- **Mode intros:** the first time you start each mode, a few tips walk you through it, each pointing at the part of the screen it's about (like Just Golf's first-hole tips). Tick "Don't show again" to stop that mode's intro; Settings → Mode intros switches them all back on.
- **Keyboard:** ↑/↓ or W/S for gas and brake (hold ↓ to reverse), ←/→ or A/D to steer, Space for the brake alone, P or Esc to pause, M to mute, C to switch between the view behind the car and the one from inside it. On the menu, 1, 2 and 3 start Getaway, Delivery and Joyride (the traffic-light buttons, top to bottom); Enter on the results goes again.
- **Driving:** real brakes and reverse. Brake hard while steering at speed and the back steps out into a slide. Sidewalks and parks are drivable; buildings, trees and lamps aren't. A few blocks have an alley straight through the middle: no traffic or police use them, so they make good shortcuts and escape routes. The edge of town is an unbroken wall of tall buildings.
- **Hills:** every intersection is level, each block of street between two of them is one straight grade, and the roads are level from kerb to kerb. Downhill you pick up speed, uphill you lose it, and where the grade tips over at an intersection, take it fast and you catch air.
- **Damage:** every crash costs the car health: how much depends on how fast you hit and how hard the thing is (walls and buildings worst, traffic by its size, police rams, trees and lamp posts less, hard landings too). Below half it smokes and the paint dulls; below a quarter the engine misfires. At zero it's totaled: it rolls to a stop, which ends a shift or a getaway (on a joyride it gets patched up after a moment).
- **The city** has a clock tower downtown (right by where you start), a stadium out east, and a red-and-white TV mast on the highest hill, all marked on the minimap. Each district has its own shade of asphalt; streets have a shoulder (or a green bike lane) outside the traffic lanes, and some have bus stops. Roofs carry AC units and water tanks.
- **Roadworks:** each time the game loads, two or three random blocks of street have a lane closed with cones, striped barriers and a flashing arrow board. Traffic changes lanes before them; no delivery address is inside one.
- **Skid marks** are left on the road (with a tyre screech) when you slide or brake hard; **speed lines** creep in round the edges of the screen above about 50 mph; and the camera dips on hard landings and leans into turns.
- **Traffic lights** at every intersection alternate north–south and east–west (green, amber, then a moment of all-red), each intersection on its own offset. Traffic obeys them; you and the police don't have to.
- **Traffic** drives on the right, two lanes each way. Cars signal and ease round corners at intersections, stop at red (and at amber unless they're too close to stop), queue behind each other and you, and on green a left turn still waits for a gap in the oncoming traffic. Shove one and it stops for a moment and honks. New cars only appear out of your sight.
- **Day and night** cycle every ten minutes, with lit windows and street lamps after dark, and rain showers now and then.
- **Settings:** your car's body style and colours, how sharply touch steering responds, and the view: behind the car, or in it looking out over the bonnet. Shared by all three modes.

### 🥡 Delivery

- Three orders glow orange outside restaurants, each labelled with its fare. Pull into one and stop to pick up. The customer's door then glows green across town, with an order timer. Stop in the green circle to deliver. An arrow over your car and the minimap point the way.
- Each fare is $3 plus a bit per metre of the trip. The tip is up to 60% of the fare: the quicker you are and the less the food gets knocked about (every bump and hard landing rattles it), the bigger it is. Late orders pay half and no tip.
- A shift starts with 2 minutes on the clock; each delivery adds 8 seconds plus up to 14 more for a fast one. Best shift earnings and most deliveries are saved.

### 🚨 Getaway

- A few seconds after you set off, police cars turn up and come for you. They route along the streets toward you, and once they're close and can see you they drive straight at you. Their sirens get louder and brighter as they close in; on the minimap they flash red and blue.
- **Busted:** stopped or crawling with a cop right on you, the Busted meter fills (a cop that reaches a slow car pulls up alongside to box it in). Fill it and the run is over; keep moving and it drains.
- **Wanted level:** one star to start, climbing the longer the chase goes on and every time you ram a police car. Each star brings more cops (up to seven) and faster ones.
- **Lose 'em:** get out of every cop's line of sight (buildings block it) and the Lose 'em meter fills. Fill it and you drop a star, for 250 points per star. Shake off a one-star chase and they leave you alone for ten seconds.
- **Roadblocks:** from three stars, every so often three police cars park across the street a couple of blocks ahead, with one tight gap. Thread it, smash through (it hurts), or find another way. Getting past one scores 150 points per star.
- **Score:** 10 points a second per star while they're chasing you, plus the bonuses. Best score and longest run are saved.

### 🚗 Joyride

- Just the city, and stunts: points for **air** (100 a second, from a 0.3 s hop), **drifts** (brake hard into a turn: 80 a second) and **near misses** (passing traffic with under a metre to spare without touching it: 50 each). Your best stunt score and longest jump are saved. End it from the pause menu.

## Layout

| File | What it does |
| --- | --- |
| `src/main.js` | Renderer, game states (menu → ready → run → ending → results), the three modes' rules (shift clock and pay, heat, busting and losing the cops), damage and endings, chase camera, sounds |
| `src/city.js` | The city: the hills (`heightAt`), street grid, lane markings and crossings, building blocks (merged into a few meshes), parks, street trees and lamps, alleys, the wall of buildings round the edge, collision boxes, line of sight, delivery addresses and restaurant signs |
| `src/driving.js` | Car physics (yours and the police's): throttle, brakes, reverse, steering, grip and slides, slopes and jumps, collisions, damage |
| `src/traffic.js` | City traffic: lane following, smooth turns with indicators, following distance, stopping for lights, giving way in intersections, getting shoved, the vehicle pool that follows the player |
| `src/construction.js` | Roadworks: picking the closures, cones, barriers and arrow boards, and which lanes traffic must avoid |
| `src/skids.js` | Skid marks: a fixed pool of strips laid behind the rear wheels |
| `src/signals.js` | Traffic lights: the cycle at each intersection, and the poles and lamps (instanced, so a few draw calls for all of them) |
| `src/deliveries.js` | Orders, pickup and drop-off markers, timers, food condition, pay and tips, the guide arrow |
| `src/police.js` | Police cars: spawning out of sight, routing along the street grid, ramming, boxing you in, backing out when stuck, light bars, and roadblocks |
| `src/input.js` | Keyboard and the two split-screen thumb joysticks |
| `src/ui.js` | Menu, settings, each mode's intro tips (`TOURS`), the HUD for each mode, minimap (streets, parks, alleys, traffic and targets) and results |
| `src/vehicles.js` | Low-poly traffic models |
| `src/car.js` | The player's car in six body styles, with visible damage |
| `src/environment.js`, `src/nightlights.js`, `src/scenery.js`, `src/audio.js` | Day/night and rain, night glow, clouds and smoke, synthesized sound (with the siren) |
| `src/save.js` | `localStorage` bests for each mode, and the car's style and colours |

## Tuning knobs

- **City:** `BLOCKS`, `BLOCK`, `ROAD_W` (and so `SHOULDER`) and `SIDEWALK` in `src/city.js`; landmarks in `CLOCK_BLOCK`, `STADIUM_BLOCK` and `buildLandmark()`; asphalt shades in `ASPHALT`; bike lanes in `bikeStreet()`; the hills in `HILLS` and `JITTER`; the edge wall's depth in `EDGE_DEPTH`; building heights in `buildBlock()`; parks in `isPark()`; alleys in `ALLEY_W` and `ALLEY_CHANCE`; restaurant names in `RESTAURANTS`. `CITY_SEED` in `src/main.js` picks the layout.
- **Car:** `ACCEL`, `TOP`, `BRAKE`, `REVERSE`, `REV_TOP`, `STEER_MAX`, `STEER_FALLOFF`, `GRIP`, `SLIDE_GRIP`, `GRAVITY` and `LAND_FREE` in `src/driving.js`. Touch sensitivity is the slider in Settings; `STEER_PX` and `PEDAL_PX` in `src/input.js`.
- **Damage:** `MAX_HEALTH`, `HIT_DAMAGE`, `HARDNESS`, `VEHICLE_MASS`, `LAND_HURT` and `LAND_DAMAGE` in `src/driving.js`; `WRECK_TIME` in `src/main.js`.
- **Traffic:** `COUNT`, `SPAWN`, `DESPAWN`, `SEEN`, `GAP`, `ACCEL`, `DECEL`, `STOP_DECEL`, `TURN_PACE`, `SLOW_IN` and the `TYPES` mix in `src/traffic.js`; the lights' `GREEN`, `AMBER` and `ALL_RED` times in `src/signals.js`.
- **Delivery:** `SHIFT_TIME`, `BONUS_TIME` and `QUICK_BONUS` in `src/main.js`; `ZONE_R`, `STOP_SPEED`, `PICK_MIN/MAX`, `DROP_MIN/MAX`, `BASE_PAY`, `PAY_PER_M`, `TIME_BASE`, `TIME_PER_M` and `HIT_COST` in `src/deliveries.js`.
- **Roadworks:** `count` (2–3), `CONE_STEP`, `TAPER` and `KEEP_CLEAR` in `src/construction.js`.
- **Stunts:** `AIR_POINTS`, `DRIFT_POINTS`, `NEAR_MISS_POINTS`, `DRIFT_SLIP`, `DRIFT_MIN`, `NEAR_GAP` and `NEAR_SPEED` in `src/main.js`.
- **Getaway:** `ROADBLOCK_LEVEL`, `ROADBLOCK_EVERY` and `ROADBLOCK_LIFE` in `src/police.js`, `ROADBLOCK_BONUS` in `src/main.js`; `BUST_RANGE`, `BUST_SPEED`, `BUST_TIME`, `BUST_DRAIN`, `EVADE_TIME`, `HEAT_RATE`, `RAM_HEAT`, `RAM_SPEED`, `POINTS`, `EVADE_BONUS` and `LIE_LOW` in `src/main.js`; `COPS_AT`, `PACE_AT`, `SPAWN_MIN/MAX`, `DESPAWN` and `RAM_RANGE` in `src/police.js`; the siren in `SIREN_RANGE`, `SIREN_VOL`, `SIREN_FAR_HZ` and `SIREN_NEAR_HZ` in `src/audio.js`.
