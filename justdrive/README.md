# Just Drive

A casual driving game for the browser, built with Three.js: one hilly city full of traffic, four ways to drive it. It grew out of No Brakes (the car, traffic models, sound and day/night come from there) by way of two forks, Drop Rush and Getaway, which it merges. There is no build step.

- **🥡 Delivery:** pick up takeout from restaurants and race it to customers before the shift clock runs out.
- **🚨 Getaway:** the police are after you. Stay free as long as you can.
- **🏁 Relay:** one checkpoint after another, each against its own clock.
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
- **Keyboard:** ↑/↓ or W/S for gas and brake (hold ↓ to reverse), ←/→ or A/D to steer, Space for the brake alone, P or Esc to pause, M to mute, C to switch between the view behind the car and the one from inside it. On the menu, 1 to 4 start Getaway, Delivery, Relay and Joyride (the buttons, top to bottom); Enter on the results goes again.
- **Driving:** real brakes and reverse. Brake hard while steering at speed and the back steps out into a slide. Sidewalks and parks are drivable; buildings, trees and lamps aren't. A few blocks have an alley straight through the middle: no traffic or police use them, so they make good shortcuts and escape routes. The edge of town is an unbroken wall of tall buildings.
- **Hills:** every intersection is level, each block of street between two of them is one straight grade, and the roads are level from kerb to kerb. Downhill you pick up speed, uphill you lose it, and where the grade tips over at an intersection, take it fast and you catch air.
- **Damage:** every crash costs the car health: how much depends on how fast you hit and how hard the thing is (walls and buildings worst, traffic by its size, police rams, trees and lamp posts less, hard landings too). Below half it smokes and the paint dulls; below a quarter the engine misfires. At zero it's totaled: it rolls to a stop, which ends a shift, a getaway or a relay (on a joyride it gets patched up after a moment).
- **The city** has a clock tower downtown (right by where you start), a stadium out east, and a red-and-white TV mast on the highest hill, all marked on the minimap.
- **The harbor:** the street you start on carries on south out of town, through a portal in the wall of buildings and a 300 m tunnel under a grassy embankment, down to the harbor: warehouses under the cliff, a maze of stacked containers, gantry cranes along the water, three piers (a lighthouse on the end of the long middle one) and a ship tied up alongside. It's marked ⚓ on the minimap. Low walls keep you out of the water. While you're down there the town's traffic waits out of sight.
- **The highway:** the long way round to the harbor. A ramp climbs off the street you start on, a few blocks straight ahead (turn right at street 6), up onto an eight-lane elevated highway (four each way, with a painted median) that runs along that street on columns, out through a gap in the edge of town, down to the coast, south along it and round through a cut in the harbor's headland onto the quay. So the town, tunnel, harbor and highway make a loop. The streets under it carry on as normal, though traffic doesn't use the block the ramp takes up. The loop has traffic of its own, both ways round: four lanes each way on the highway, two in the tunnel and along the harbor road, keeping their distance and braking for you.
- **Maple Grove, the suburb:** two streets (the third and seventh east-west streets from the south) carry on out of the west edge of town, down the bank and across to a suburb, so you can drive out one and back in the other. A loop road, two streets across the middle and eight cul-de-sacs, lined with about 130 houses with lawns, driveways, parked cars, picket fences, hedges and mailboxes. In the middle: a school with a sports field, a park with a pond shallow enough to drive through and a playground, and a shopping plaza whose diner takes delivery orders. You can drive anywhere inside its fence, lawns and all; fences, hedges, mailboxes and street lamps go over when hit hard. It has quiet traffic of its own, delivery addresses, and the police follow you out there and find their way round its streets.
- **Harbor Road:** a fork in the loop. At the foot of the tunnel the quay road also carries on west, through a cut in the harbor's west headland and round a long bend across the farmland to Maple Grove, where it meets Maple Loop at the foot of Elm St. That makes a second circuit: town, tunnel, harbor, Harbor Road, Maple Grove and back into town. It's fenced both sides, has a few cars of its own, and the police use it to get between the harbor and the suburb.
- **The metro:** a double-track loop that comes up in each neighbourhood and runs underground between them. In town it crosses straight through the middle of the blocks one row north of the clock tower, in its own fenced corridor, with a level crossing on every north-south street and a station, Central, the block west of the tunnel street; its tunnel mouths are under the buildings at both edges of town. In Maple Grove it comes out of the bank below town, crosses both sides of Maple Loop and Elm St, stops by the park, and goes down a walled ramp into a mouth by the west fence. At the harbor it runs along the back of the quay behind the warehouses, between mouths in the bay's two side cliffs, with a crossing on the road down from the tunnel and a station. Six short trains run round it, three each way, and call at all three stations. A few seconds before a train arrives a crossing's lights flash and its bell rings, then half-barriers come down across the lanes heading toward the tracks. Traffic and the police wait at the line; you don't have to (weave round the barriers, or snap one). The tracks are drivable: turn onto them at any crossing, follow the line, drive up the ramps onto the platforms. Every tunnel bore is shut by a heavy steel door that lifts (beacon, klaxon, green light) only while a train comes through, and won't come down on a car standing in the doorway. Trains stop for nothing but stations, and being hit by one totals your car. In Joyride, snapping a barrier and darting across just ahead of a train score stunts.
- **Stunts:** kickers in a few good spots. In town, an alley mouth jumps the street into the park across from it. In Maple Grove, a kicker on the lawn by the metro's west ramp jumps its cutting onto a landing ramp the far side. At the harbor there's a stunt yard in the open corner of the quay (kickers, landing ramps, a table top and a spine) and a water jump: a gap in the quay wall west of the west pier, a kicker to the edge, and a barge moored offshore to land on (and a kicker on it to jump back). Fall short and it's a splash: you're put back on the quay facing the kicker. In Joyride, stunts within 3 seconds of each other chain into a combo (each worth half as much again as the last, up to ×4, with a counter under the HUD), and there are bonuses for going over the metro, or a train on it, leaping off a station platform and clearing the water jump.
- **The country round it:** the town stands on a hill, and outside it a grassy bank comes down to farmland: fields, hedgerows, woods and farmsteads. The coast road runs between the fields and a beach, with wind turbines turning out at sea.
- **Parking garages:** three blocks have a four-level open parking garage across their street side, marked 🅿️ on the minimap. Drive in through the gap in the middle of the street side, then take the ramps up: they run along the long sides and switch back at the ends, up to an open roof. The roof has a striped gap in the wall at each end: drive off it and you fly out over the cross street (the landing costs the car about a fifth of its health). The camera stays under the deck above you, and it doesn't rain inside. Each district has its own shade of asphalt; streets have a shoulder (or a green bike lane) outside the traffic lanes, and some have bus stops. Roofs carry AC units and water tanks.
- **Roadworks:** each time the game loads, two or three random blocks of street have a lane closed with cones, striped barriers and a flashing arrow board. Traffic changes lanes before them; no delivery address is inside one. The barriers and boards are solid, but the cones aren't: drive into one (or let a cop or a car do it) and it goes flying and lands on its side. They're stood back up at the start of each run.
- **Skid marks** are left on the road (with a tyre screech) when you slide or brake hard; **speed lines** creep in round the edges of the screen above about 50 mph; and the camera dips on hard landings and leans into turns.
- **Knock-downs:** hit a lamp post or traffic light faster than about 16 mph and it goes over, and you carry on a bit slower and a little dented (slower than that, it stops you). They're stood back up at the start of each run; the lights keep cycling for the traffic either way.
- **Traffic lights** at every intersection alternate north–south and east–west (green, amber, then a moment of all-red), each intersection on its own offset. Traffic obeys them; you and the police don't have to.
- **Traffic** drives on the right, two lanes each way. Cars signal and ease round corners at intersections, stop at red (and at amber unless they're too close to stop), queue behind each other and you, and on green a left turn still waits for a gap in the oncoming traffic. Shove one and it stops for a moment and honks. New cars only appear out of your sight.
- **Day and night** cycle every twenty minutes, with lit windows and street lamps after dark, and rain showers now and then.
- **Settings:** your car's body style and colours, how sharply touch steering responds, and the view: behind the car, or in it looking out over the bonnet. Shared by all the modes.

### 🥡 Delivery

- Three orders glow orange outside restaurants, each labelled with its fare. Pull into one and stop to pick up. The customer's door then glows green across town, with an order timer. Stop in the green circle to deliver. An arrow over your car and the minimap point the way.
- Each fare is $3 plus a bit per metre of the trip. The tip is up to 60% of the fare: the quicker you are and the less the food gets knocked about (every bump and hard landing rattles it), the bigger it is. Late orders pay half and no tip.
- A shift starts with 2 minutes on the clock; each delivery adds 8 seconds plus up to 14 more for a fast one. Best shift earnings and most deliveries are saved.

### 🚨 Getaway

- A few seconds after you set off, police cars turn up and come for you. They route along the streets toward you, and once they're close and can see you they drive straight at you. Their sirens get louder and brighter as they close in; on the minimap they flash red and blue.
- **Busted:** stopped or crawling with a cop right on you, the Busted meter fills (a cop that reaches a slow car pulls up alongside to box it in). Fill it and the run is over; keep moving and it drains.
- **Wanted level:** one star to start, climbing the longer the chase goes on and every time you ram a police car. Each star brings more cops (up to seven) and faster ones.
- **Leaving town doesn't lose them:** the police follow you down the tunnel, along the highway and round the harbor (finding their way round the warehouses and containers), and new ones turn up along the way. A cop in the street can't ram you while you're up on the highway, though.
- **Lose 'em:** get out of every cop's line of sight (buildings block it, and up on a garage's decks only a cop on the same deck can see you) and the Lose 'em meter fills. Fill it and you drop a star, for 250 points per star. Shake off a one-star chase and they leave you alone for ten seconds.
- **Roadblocks:** from three stars, every so often three police cars park across the street a couple of blocks ahead, with one tight gap. Thread it, smash through (it hurts), or find another way. Getting past one scores 150 points per star.
- **Score:** 10 points a second per star while they're chasing you, plus the bonuses. Best score and longest run are saved.

### 🏁 Relay

- A blue checkpoint glows somewhere ahead; drive through it (no need to stop) before its timer runs out and the next one lights up. Run out of time and the relay's over. The arrow over your car and a blue dot on the minimap point the way.
- Each checkpoint's time is the way there by road at a set pace, plus a few seconds; the pace quickens a little with every checkpoint.
- The map is split into areas: town, the harbor, the highway, Harbor Road and Maple Grove. A checkpoint is either in the area you're in, or on the way out of it: the tunnel mouth, the top of the highway ramp, the coast road's cut into the harbor, Mill Rd or Orchard Rd out to the suburb, the Harbor Road fork on the quay, or the gate in Maple Grove's fence. Once you're through, the next one is in the new area. So it never sends you somewhere you can't see how to reach.
- The score is the checkpoints reached; the most in one relay and the longest relay are saved.

### 🚗 Joyride

- Just the city, and stunts: points for **air** (100 a second, from a 0.3 s hop), **drifts** (brake hard into a turn: 80 a second) and **near misses** (passing traffic with under a metre to spare without touching it: 50 each). Your best stunt score and longest jump are saved. End it from the pause menu.

## Layout

| File | What it does |
| --- | --- |
| `src/main.js` | Renderer, game states (menu → ready → run → ending → results), the modes' rules (shift clock and pay, heat, busting and losing the cops, the relay's clock), damage and endings, chase camera, sounds |
| `src/city.js` | The city: the hills (`heightAt`), street grid, lane markings and crossings, building blocks (merged into a few meshes per `CHUNK`, so what's out of view isn't drawn), parks, street trees and lamps, alleys, parking garages and the surfaces you can drive on at more than one height (`surfaceAt`, `ceilingAt`), the wall of buildings round the edge, collision boxes (some only at certain heights), line of sight, delivery addresses and restaurant signs |
| `src/driving.js` | Car physics (yours and the police's): throttle, brakes, reverse, steering, grip and slides, slopes and jumps, collisions, damage |
| `src/traffic.js` | City traffic: lane following, smooth turns with indicators, following distance, stopping for lights, giving way in intersections, getting shoved, the vehicle pool that follows the player |
| `src/looptraffic.js` | Traffic on the loop out of town: one route from the tunnel's town end round the harbor road and back along the highway, driven both ways in lanes, appearing and vanishing out of sight |
| `src/suburb.js` | Maple Grove: its streets, houses, school, park and plaza, the drivable ground of the fenced patch west of town, the knock-over fences, hedges, mailboxes and lamps, parked cars, delivery addresses, the police's nav points, and its part of the minimap |
| `src/harborroad.js` | Harbor Road from the quay to Maple Grove: its line, drivable corridor, fences, trees, signs, traffic route, police nav points and minimap line |
| `src/countryside.js` | The scenery outside town: the bank down from the town's edge, the fields, trees and farms on the plain, the beach and sea, and the offshore wind turbines |
| `src/highway.js` | The highway: its line and heights, the deck, barriers, columns and lamps swept along it, the decks and walls you drive on, the block of street its ramp closes, and its part of the minimap |
| `src/harbor.js` | The tunnel and the harbor south of town: their ground (as areas the city's `groundAt` knows), walls, buildings, containers, cranes, piers, lighthouse and ship, and their part of the minimap |
| `src/construction.js` | Roadworks: picking the closures, cones (and knocking them flying), barriers and arrow boards, and which lanes traffic must avoid |
| `src/skids.js` | Skid marks: a fixed pool of strips laid behind the rear wheels |
| `src/signals.js` | Traffic lights: the cycle at each intersection, and the poles and lamps (instanced, so a few draw calls for all of them) |
| `src/rail.js` | The metro: the loop and its three stretches above ground, the track and its drivable corridor, cuttings, tunnel mouths and their doors, level crossings (lights, bell, barriers), stations, fences, the trains and their running, holding traffic and the police at the crossings, and its minimap lines |
| `src/look.js` | Generated surface detail: the noise laid over the ground's materials by world position, the cars' detail atlas (grilles, tyre tread, wheels, lamp lenses, plates), manhole and drain textures, baked body shading |
| `src/shadows.js` | Contact shadows: soft dark patches on the ground under the trees, lamps and every vehicle, one instanced mesh per lot |
| `src/stunts.js` | Stunt pieces (kickers, landing ramps, table tops, spines, built from sloping decks with solid sides) and where they go: the alley jump, the jump over the metro, the harbor's stunt yard and the water jump with its barge |
| `src/relay.js` | Relay: the areas and the ways between them, where checkpoints can be, picking the next one, its time, the marker and arrow |
| `src/deliveries.js` | Orders, pickup and drop-off markers, timers, food condition, pay and tips, the guide arrow |
| `src/police.js` | Police cars: spawning out of sight, routing along the street grid, ramming, boxing you in, backing out when stuck, light bars, and roadblocks |
| `src/input.js` | Keyboard and the two split-screen thumb joysticks |
| `src/ui.js` | Menu, settings, each mode's intro tips (`TOURS`), the HUD for each mode, minimap (streets, parks, alleys, traffic and targets) and results |
| `src/vehicles.js` | Low-poly traffic models |
| `src/car.js` | The player's car in six body styles, with visible damage |
| `src/environment.js`, `src/nightlights.js`, `src/scenery.js`, `src/audio.js` | Day/night and rain, night glow, clouds and smoke, synthesized sound (with the siren) |
| `src/save.js` | `localStorage` bests for each mode, and the car's style and colours |

## Tuning knobs

- **City:** `BLOCKS`, `BLOCK`, `ROAD_W` (and so `SHOULDER`) and `SIDEWALK` in `src/city.js`; landmarks in `CLOCK_BLOCK`, `STADIUM_BLOCK` and `buildLandmark()`; asphalt shades in `ASPHALT`; bike lanes in `bikeStreet()`; the hills in `HILLS` and `JITTER`; the edge wall's depth in `EDGE_DEPTH`; building heights in `buildBlock()`; parks in `isPark()`; alleys in `ALLEY_W` and `ALLEY_CHANCE`; the highway in `HIGHWAY_STREET`, `HIGHWAY_FROM` and `HIGHWAY_HW`, and its shape in `CLEAR`, `GRADE`, `XC`, `R` and `STEP` in `src/highway.js`; the tunnel in `TUNNEL_STREET`, `TUNNEL_HW` and `TUNNEL_H`, and the harbor's layout in `T_LEN`, `QUAY_Y`, `HX`, `QD` and `PIERS` in `src/harbor.js`; the countryside's bank, coastline and shore in `BANK_RUN` (`src/city.js`), `COAST` and `SHORE_S` in `src/countryside.js`; the suburb's streets in `SUBURB_STREETS` and `WEST` (`src/city.js`) and its layout in `CX`, `RX`, `RZ`, the cul-de-sac list, `LOT_W`, `LOT_D`, `LOT_STEP` and `POND` in `src/suburb.js`; Harbor Road's line in `XA`, `RA` and `HR_HW`, and its fences in `HR_FENCE` (`src/harborroad.js`); parking garages in `GARAGES`, `G_LEVELS`, `G_FIRST`, `G_STOREY`, `G_LEVEL_GROUND` and the other `G_` sizes; the size of the culled chunks in `CHUNK`; restaurant names in `RESTAURANTS`. `CITY_SEED` in `src/main.js` picks the layout.
- **Car:** `ACCEL`, `TOP`, `BRAKE`, `REVERSE`, `REV_TOP`, `STEER_MAX`, `STEER_FALLOFF`, `GRIP`, `SLIDE_GRIP`, `GRAVITY` and `LAND_FREE` in `src/driving.js`. Touch sensitivity is the slider in Settings; `STEER_PX` and `PEDAL_PX` in `src/input.js`.
- **Damage:** `MAX_HEALTH`, `HIT_DAMAGE`, `HARDNESS`, `VEHICLE_MASS`, `LAND_HURT` and `LAND_DAMAGE` in `src/driving.js`; `WRECK_TIME` in `src/main.js`.
- **Loop traffic:** `COUNT`, `LIMIT_HWY`, `LIMIT_LOW`, `GAP` and `SPAWN_MIN` in `src/looptraffic.js`.
- **Knock-downs:** `KNOCK_SPEED`, `KNOCK_KEEP` and `KNOCK_HURT` in `src/driving.js`.
- **Traffic:** `COUNT`, `SPAWN`, `DESPAWN`, `SEEN`, `GAP`, `ACCEL`, `DECEL`, `STOP_DECEL`, `TURN_PACE`, `SLOW_IN` and the `TYPES` mix in `src/traffic.js`; the lights' `GREEN`, `AMBER` and `ALL_RED` times in `src/signals.js`.
- **Metro:** where it crosses town in `RAIL_ROW`, `RAIL_HW`, `RAIL_STATION` and `RAIL_ST_HW` (`src/city.js`), and at the harbor in `HARBOR_RAIL_Z` (`src/harbor.js`); in `src/rail.js` the stretches above ground and the tunnels between them in `SECTIONS` (with each one's speed limit), Maple Grove's mouths and ramp in `MG_E`, `MG_W`, `MG_RAMP` and `DEEP`, the stations in `STATIONS` and `DWELL`, the trains in `TRAINS_EACH_WAY`, `ACC`, `BRAKE` and `LINK_SPEED`, the doors in `DOOR_T` and `DOOR_LEAD`, and the crossings' timing in `WARN`, `DOWN`, `ARM_DOWN` and `ARM_UP`.
- **Stunts:** the pieces and their places in `src/stunts.js`; the water jump's gap in `JUMP_GAP` (`src/harbor.js`); points in `AIR_POINTS`, `DRIFT_POINTS`, `NEAR_MISS_POINTS`, `OVER_TRAIN_POINTS`, `OVER_LINE_POINTS`, `PLATFORM_POINTS` and `WATER_JUMP_POINTS`, and combos in `COMBO_WINDOW`, `COMBO_STEP` and `COMBO_MAX` (`src/main.js`).
- **Relay:** `TIME_BASE`, `SPEED0`, `SPEED_UP`, `SPEED_MAX`, `R_STREET` and `LEAVE` (how often the next checkpoint is out of the area) in `src/relay.js`.
- **Delivery:** `SHIFT_TIME`, `BONUS_TIME` and `QUICK_BONUS` in `src/main.js`; `ZONE_R`, `STOP_SPEED`, `PICK_MIN/MAX`, `DROP_MIN/MAX`, `BASE_PAY`, `PAY_PER_M`, `TIME_BASE`, `TIME_PER_M` and `HIT_COST` in `src/deliveries.js`.
- **Roadworks:** `count` (2–3), `CONE_STEP`, `TAPER`, `KEEP_CLEAR`, and how cones fly in `CONE_KICK`, `CONE_SLOW` and `CONE_G` in `src/construction.js`.
- **Stunts:** `AIR_POINTS`, `DRIFT_POINTS`, `NEAR_MISS_POINTS`, `DRIFT_SLIP`, `DRIFT_MIN`, `NEAR_GAP` and `NEAR_SPEED` in `src/main.js`.
- **Getaway:** `ROADBLOCK_LEVEL`, `ROADBLOCK_EVERY` and `ROADBLOCK_LIFE` in `src/police.js`, `ROADBLOCK_BONUS` in `src/main.js`; `BUST_RANGE`, `BUST_SPEED`, `BUST_TIME`, `BUST_DRAIN`, `EVADE_TIME`, `HEAT_RATE`, `RAM_HEAT`, `RAM_SPEED`, `POINTS`, `EVADE_BONUS` and `LIE_LOW` in `src/main.js`; `COPS_AT`, `PACE_AT`, `SPAWN_MIN/MAX`, `DESPAWN` and `RAM_RANGE` in `src/police.js`; the siren in `SIREN_RANGE`, `SIREN_VOL`, `SIREN_FAR_HZ` and `SIREN_NEAR_HZ` in `src/audio.js`.
