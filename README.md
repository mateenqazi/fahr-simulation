# Fahrschule Simulation Frankfurt

A small driving test simulator for the browser. You drive on the real streets of Frankfurt or through a small
practice town; an examiner gives directions in
German and notes your mistakes.

## First drive and personal practice

Choose **First drive** for a clear daytime lesson with light traffic. Adjust your seat and mirrors, fasten your belt and follow the prompts. Check for traffic before you move. If you miss a turn, use the next safe right turn. Pause to skip the lesson and continue freely. The regular start button always bypasses the introduction.

Open **Training and progress → Learn** to see three suggested topics and the full practice list. Recommendations use up to 30 recent drives in this browser. Repeated mistakes and serious faults raise priority. Three separate unflagged sessions on a topic move it down the list. A repeated exercise in one session only counts once toward that streak.

Expand **What did I encounter?** in a report to see exposure and gaps. A nearby cyclist or boarding tram counts as exposure even if you never had to yield. Missing evidence is labelled separately. Older drives may lack encounter counts. These recommendations do not change exam scoring or predict a pass.

After failing, choose **Continue ungraded** to keep driving with assistance from the same position. The review includes both parts, while history keeps the original result. History and lesson completion depend on local browser storage.

Choose **Training and progress → Risk map** in Frankfurt to explore historical junction counts and practise a selected turn. See [Frankfurt observation data](docs/FRANKFURT.md#observation-data) for sources, assumptions and rebuilding.

[Frankfurt sunlight, weather, survey reports and data limitations](docs/FRANKFURT.md)

[Review 100 simulation checks, demonstration locations and current limitations](SIMULATION_RULES.md). The verification approach draws on [CARLA ScenarioRunner](https://github.com/carla-simulator/scenario_runner).

## Start

Use Node.js 22.12 or later with npm.

```bash
npm ci
npm run dev
```

Open the address that appears in the terminal. `npm test` runs the tests, `npm run build` makes the files for a website in `dist`.

## Contributing

See the [contribution guide](CONTRIBUTING.md) for setup, testing and pull requests.
Follow the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through
[private security reporting](SECURITY.md).

## Pipeline

`.github/workflows/ci.yml` checks every pull request, and `main` after each merge: types, build, and all tests in four parts
at the same time. The check `CI passed` is green only when all of them are. On `main`, it also keeps the finished website for
14 days. It publishes nothing. To run one part here: `npm test -- --shard=1/4`.

## Publish a release to GitHub Pages

Once the workflow is on `main`, open **Settings → Pages → Build and deployment** and select **GitHub Actions** as the source.

After CI passes on `main`, [create a release](https://github.com/mateenqazi/fahr-simulation/releases/new).
Choose a new tag such as `v1.0.0`, target `main`, leave **Pre-release** unchecked and click **Publish release**.
The [Pages workflow](https://github.com/mateenqazi/fahr-simulation/actions/workflows/pages.yml) builds the tagged commit,
checks the site under `/fahr-simulation/` and deploys it to [GitHub Pages](https://mateenqazi.github.io/fahr-simulation/).
Drafts, pre-releases, tag pushes and ordinary commits do not deploy. To retry a failed deployment, rerun the workflow from Actions.

## License and distribution

The original simulator code and its documentation use the [MIT License](LICENSE).
Keep the copyright and license notice with copies or substantial portions of the software.
The production build includes it as `LICENSE.txt`.

The Frankfurt database, third-party models, libraries and other separately licensed material
retain their own terms. See [the credits](CREDITS.md) before redistributing assets.

Publish the complete `dist/` directory. The menu links to **Credits and licenses** in both driving locations.
The build includes the third-party notices and a separate download of the Frankfurt map under
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The map archive is only requested when a visitor
chooses to download it. See [CREDITS.md](CREDITS.md) for sources and license terms.

## What it checks

Speed (30 and 50 km/h), red lights, stop signs, giving way, people at zebra crossings, distance to the car in
front, changing the lane on large streets (signal, mirror, shoulder, enough room, the right lane for a turn), signalling, mirror and shoulder checks and their timing (missing, too early, too late, wrong side),
headlights, wipers and the parking brake, kerbs, prohibited turns, the wrong side of the road and crashes. With hazards switched on, also: the distance to cyclists and
turning right across their way, oncoming traffic at an obstacle, people on the road, buses with hazard lights, parked cars, and making way for a siren.

These are simulator rules. The simulator does not replace driving lessons.

## The test

You choose 10, 20, 30 or 45 minutes. The driving part of the official test for a car lasts at least 30 minutes. The parts follow the time, not a number of junctions
(`core/exam/stages.ts`): in town, on a road with 70 km/h or more, one driving exercise, and pulling over on the right.
From some districts, for example Zeilsheim, the nearest fast road is too far away; then this part is left out. A longer test reaches more of them, and Oberrad, Griesheim and Schwanheim are close to one.
With hazards on, a longer test also gets up to six situations, such as a car from the right or somebody at a crossing (`core/exam/situations.ts`). They are arranged out of sight and left out when there is no safe place. The report lists those that you met.
At the end, check the mirror, signal right, align the car within 70 cm of the kerb and stop for 1.5 seconds clear of junctions, crossings, parked cars and queues.

Before it, you prepare the car: seat, three mirrors, belt and one question about its safety.

**Judgement.** The same fault does not always count the same (`core/exam/assess.ts`). A usual minor fault weighs 1. It weighs less when nobody was near, and more in a 30 zone,
beside people, on a wet road, or from the third time on. A forgotten shoulder check with a cyclist beside the car is serious. One serious fault, or minor faults that weigh more
than 5 together, end the test. All faults belong to five areas (observation, position, speed, communication, control). Each gets a grade, and an area that is not sufficient fails the test.
The simulator uses its own weights and limits. These have not been independently calibrated against examiner decisions.
If a missing look could not be judged reliably or the test covered no assessable area, an otherwise passing drive gets
**Insufficient evidence**. This outcome counts as neither a pass nor a failure. Confirmed failures still count.
The coverage summary measures exposure, not mastery.

The examiner speaks about ten seconds before a turn, earlier on streets with several lanes, and says on a long road that the drive goes on. Two tests one after the other never have the same way.
Giving way is judged in the moment from which you cannot stop any more: rolling to the edge of a junction is not a fault.

**Help.** The real test has none: no hints, no map, no faults on the screen. The practice test, routes and exercises have a coach; no test has a map in the car. The setting for hints can switch the coach off, but never on in the real test.

## First page, languages and recovery

New visitors see a light page with a quiz and an exercise for mirror, signal and shoulder; the 3D town loads when they start. Everybody who was here before goes to the menu; `?about` shows the page again. The page is in German or English, after the browser or the choice in *Settings → Driving*. The examiner always speaks German.

When the graphics card stops or the page is closed during a drive, the menu offers to go on. A test never goes on as a test. What the browser keeps is in [docs/PRIVACY.md](docs/PRIVACY.md).

For a public address, build with `SITE_URL=https://example.org/folder/ npm run build`: search engines and link previews need it. `node tools/budget.mjs` checks the sizes and `node tools/checkSite.mjs` the files of the build. Longer drives through all districts are in `test/nightly`.

## Training

- **Routes.** Choose an exact start and points on a map, or let the simulator find a route that contains, for example, right before left, a stop sign and a fast road. Whoever leaves the
  route gets a new way. Routes are saved in the browser and can be passed on as a file.
- **Places.** Practice starts in Kalbach-Riedberg, Rebstock and the city centre, and a route to a fast road. The starts are approximate and not official.
- **Approved routes.** An instructor can approve a route with their name. The simulator checks before that it can be driven, and any change removes the approval. The name is not verified.
  No approved routes come with the simulator.
- **Difficult places.** After a drive, *Practise this place* repeats the junction of a fault three times.
- **Exercises.** Parallel parking, parking in a bay, emergency braking, turning around, and a hill start. The map is flat: the hill is only felt in the car.
- **Progress.** The browser keeps up to 150 drives with grades and mistakes, and suggests what to practise. Nothing is sent anywhere. *Same drive again* repeats traffic, obstacles and directions from the same seed.
  *Save the report* writes a page for printing.

## Driving model

New profiles start with the **Realistic** six-speed automatic and driving hints off. If the browser remembers **Easy**, choose **Realistic** under *Settings → Driving → Pedals and steering*.

Hold the foot brake (↓) before releasing the parking brake (H). Release the foot brake gradually to creep forward. Stop before choosing reverse (R). On a steep uphill section, idle torque alone may let the car roll back. Use Space for a full emergency stop.

### Tablet controls

In *Settings → Driving → Touch controls*, Automatic shows the pads on touch devices. Choose On or Off to override detection. Landscape gives the clearest road view. Hold the brake and tap Ⓟ to release the parking brake. Slide across the left pad to steer. Touch higher on either pedal for more power or braking, then lift to release. Braking takes priority over acceleration. Hold ↖, Mirror or ↗ to check around you. Use the triangles for signals and R when stopped for reverse. For manual driving, hold Clutch while tapping + or − to shift, N for neutral or ↻ to restart. Tap Ⅱ to pause.

In *Settings → Keys*, select either binding and press a key. Delete or Backspace clears the selected slot. Esc cancels capture and always remains available to pause. Clear a conflicting key before reusing it. The intro has separate shortcuts so Space can also brake while driving. Changes apply immediately, including from pause, and are saved in this browser when storage is available. The tables here show defaults. Bindings use physical key positions (printed characters where supported, otherwise US layout with Y/Z exchanged in German).

For **Manual**, select *Settings → Driving → Transmission* before starting. The car starts in neutral with the parking brake on. Hold Shift to press the clutch, select 1, release the parking brake with H, add gas and release Shift. The keyboard releases the clutch progressively. Press the clutch before stopping. Keep the brake on when stopped on a slope.

| Control | Manual action |
| --- | --- |
| Shift | Press the clutch |
| 1–6, N, R | Select a forward gear, neutral or reverse |
| J / K | Shift down / up |
| T | Restart a stalled engine with the clutch down or in neutral |

Press the clutch fully before shifting. Stop before reversing. The simulator rejects downshifts that would over-rev the engine. The clutch bar shows pedal travel. Manual uses the dynamic drivetrain with either steering setting.

For a three-pedal wheel, choose *Training → Steering wheel → Set up with clutch*. Calibrate steering, accelerator, brake and clutch in order. Wheel buttons 17 and 18 shift down and up, 19 restarts the engine and 2 selects reverse. Keyboard controls remain available with a two-pedal wheel.

The simulation runs at 120 Hz. It approximates a 1,390 kg front-wheel-drive hatchback with a 2.6 m wheelbase. The automatic changes gear with load and speed. Engine sound and dashboard revs follow the same engine model. At parking speeds the rear axle follows a rolling path. At road speeds, axle loads and tyre slip determine how much steering remains available during braking. Rain reduces grip. Each tyre samples whether it is on the road, so leaving the road changes drag, grip and body motion.

*Training → Steering wheel* calibrates a wheel or gamepad. A physical wheel keeps a fixed steering ratio. Keyboard controls ease into pedal and steering inputs and limit steering at speed. The browser does not provide force feedback here.

Tree trunks and traffic light poles stop the car. A strike shakes the cabin, moves the tree or pole and produces a sound that depends on the material. The impact speed and angle affect the response. A pedestrian who is struck falls in the direction of contact and slides to a stop. The exam clock stops immediately on a failed test while the impact animation finishes.

A collision dents the panels of both cars at the contact point. Dents persist for the drive, including on parked cars. The bonnet shows front damage from the driver’s seat. Struck drivers brake and flash their hazard lights.

Street ambience is quieter inside the car and at night. Passing traffic moves across the stereo field and wet roads change the tyre sound. Pausing the drive fades the street sound out.

The parameters are estimates for practice. The map has no measured surface heights, vehicle dents are visual approximations, and the vehicle has not been calibrated against an instrumented road test.

## Traffic and hazards

The menu sets how dense the traffic is and whether there are hazards: cyclists, buses with stops, trams, roadworks, delivery vans, rows of parked cars that leave room for one car, people who
cross without a zebra crossing, doors of parked cars, and an ambulance from behind. Whoever has the obstacle in the own lane waits, also the other cars. Tram corridors and stop candidates come from OpenStreetMap. Buses and trams stop at mapped stops, open their doors on the side of the platform and let people off and on; see [buses and trams](docs/TRANSIT.md). Temporary hazards are generated. Named markets can have stalls where space permits. The shops are real, see *Shops and street life*; posters are invented.

Cars, vans, taxis and buses have made-up number plates, mostly from Frankfurt. Every number starts with 0: the list in Anlage 1 of the German vehicle registration rules has no
such numbers. How much traffic there is, and how many taxis and vans, depends on the place and the time: main roads, shops, towers and stations come from the map, the
amounts are our estimates and not traffic counts. Each district has its own quiet sounds, such as birds, the hum of the banking quarter, trams, the Main or church bells, all
made by the program.

The other drivers look as far ahead as they need to stop, pass cyclists when nobody comes, slow down before a very short street, and wait inside the junction to turn left at a light.

## The map of Frankfurt

Choose a starting road in any of Frankfurt's 46 districts, including Flughafen and both parts of Sachsenhausen.
The importer checks each starting point against the district boundary and keeps it away from zebra crossings.
The simplified map includes 1,187 km of streets and 123,000 buildings. The streets, their
names, one-way directions and speed limits, the traffic lights, the zebra crossings, the ground plans of the houses, the
river, forests and parks come from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap
contributors, licence ODbL).

The street network, building details and 84 skyline silhouettes load at the start. The full neighbourhood
loads around the car in squares of 400 metres
(`public/maps/frankfurt`). This tool makes these files from the downloaded data in `data/city`, which is not in Git because
it is too large (about 110 MB). Alongside the original street and scenery extracts, the importer needs two
additional Overpass JSON responses in `data/city/layers`. They are only required to rebuild the map.
The browser reads the generated files locally.

```bash
mkdir -p data/city/layers
curl -fsSG --data-urlencode data@tools/districts.overpassql https://overpass-api.de/api/interpreter -o data/city/layers/areas.json
curl -fsSG --data-urlencode data@tools/turns.overpassql https://overpass-api.de/api/interpreter -o data/city/layers/turns.json
# Refresh measured heights near the district starts and in the central skyline area.
python3 tools/frankfurtSurvey.py
node --max-old-space-size=6000 tools/importCity.mjs data/city public/maps/frankfurt
```

Large streets (about 90 km) have two lanes for each direction, all others one. It is simplified: an avenue with two sides
becomes one street without a strip in the middle, streets with three or more lanes have two, and there is no zebra crossing
on a large street. The other cars change the lane too: for their next turn, or to pass somebody who is slow or stands. They
signal for two seconds first, wait for a gap, and let you go first when you signal to the same side.
When you signal into their lane, the calmer drivers (more than half) slow down and make room for some seconds.
Everything is flat. The importer fitted 26 single-lane roundabouts. Unmatched rings remain simplified junctions. Motorways and a few
narrow corners are omitted. Six streets that the simplification had dropped, although OpenStreetMap has a kerb on them, are put back at the end
of the import (`tools/lostStreets.mjs`): only where the game's own checks find room and the street stays within 5 m of its real line. All other roads keep their numbers. Zebra crossings come only from explicit tags; other marked crossings are described below.

### Frankfurt road rules

The importer uses the existing OpenStreetMap extracts. It follows the street from each STOP or give-way marker to the
next source junction (up to 35 metres, or 60 when the marker has a direction). The street name, direction and junction
position must match the simplified network; a junction that was moved must also have the same crossing street. Signs between
the two sides of an avenue are left out, because the simulator has only one junction there. Ambiguous signs, signs facing
away and markers on omitted roads are skipped. Working traffic lights take precedence. An explicit STOP applies only to its own approach.

The current import matched 38 STOP signs, 37 give-way signs and 50 incoming priority-road designations.
Other approaches at those junctions use the through road and junction geometry to infer priority.
Elsewhere the simulator falls back to road class and right-before-left. These estimates and the OSM
snapshot may differ from today's signs on the street.

Speed limits come from the source ways beside each finished road. A limit may change on the way or be different in both
directions, but stretches under 80 metres are left out. Streets that the source marks as a zone have the signs for the start
and the end of the zone; other limits have round signs. The limit changes exactly at the sign. Limits only at night are ignored.

The simulator uses mapped turn arrows on 136 approaches. It reads directional `turn:lanes` tags in travel order,
checks lane counts and restrictions, and verifies that the turns stay on the road. Where tags are incomplete
or conflict with the simplified street, arrows are estimated from the available exits.
The examiner, navigation, lane arrows and traffic share these lane choices. Conditional restrictions, turns
spanning several junctions and rules that would leave no simulated exit are skipped.

The world is flat, so streets on two levels meet in a junction. Where the source shows a bridge that is a clean crossing of
two streets, turning is prohibited, as in reality (4 places). The junction itself, with its light or sign, is still wrong there.

The included map combines OpenStreetMap with 8,360 matched heights from the open Hessen LoD2 survey.
Survey coverage is concentrated around district starts and the central skyline. The importer keeps mapped
heights first, then accepts a survey match only when the footprint bounds and area agree. Elsewhere it
estimates dimensions from floors, building type and size. The renderer uses mapped roof shapes, orientation,
colours and materials where available. Complex roofs are simplified. Building finishes without source tags,
and extra garden trees are artistic approximations.

Fifteen landmarks have their own model on their mapped ground plan (`src/render/town/landmarks`): Römer, Ostzeile, Alte Nikolaikirche, Kaiserdom, Paulskirche,
Alte Oper, Eschenheimer Turm, Hauptwache, Katharinenkirche, Hauptbahnhof, Festhalle, Großmarkthalle, Dreikönigskirche, Städel and Höchster Schloss. The best-known
towers have their own silhouette (`blocks/skyline.ts`). They are simplified and were made from general knowledge and tagged heights, not measured from photographs.

### Houses of each district

`tools/houseTypes.mjs` finds the use of each building (apartments, house, terrace, office, shop) and its district in the original data; about half of the buildings
have such a tag. The map knows the year for only 402 buildings, so `src/core/town/houses.ts` **estimates** the time of the others from use, height and district: tall houses
with sandstone ledges in the Nordend and Westend, low houses with shutters in former villages, plain plaster from after the war, white cubes with flat roofs on the
Riedberg and along the Europa-Allee. Colours and shares are chosen by eye (`src/render/town/blocks/eras.ts`). Tags for colour, roof and material always come first.

```bash
node --max-old-space-size=6000 tools/houseTypes.mjs data/city public/maps/frankfurt
node tools/addresses.mjs data/city
```

### Road surface and parking

The surface and the parking of each street come from OpenStreetMap (`tools/importRoadTags.mjs`, `public/maps/frankfurt/roads.json`). Sett, cobbles and paving stones are
drawn, felt and heard only where they are mapped, about 40 km; unknown streets stay asphalt. Parallel, diagonal and perpendicular places lie behind the kerb where the
simplified road has no room for them, and not at junctions, zebra crossings, bus stops, trees or houses. Grip, sound, the angle of diagonal places and the number of
parked cars are estimates. Bans at certain hours are ignored. Run the tool again after each `importCity.mjs`:

```bash
node tools/importRoadTags.mjs data/city public/maps/frankfurt
```

Raised crossings and lowered kerbs are real shapes: the car goes up the ramp, the driver feels it, and people walk on it (`core/town/relief.ts`,
`render/town/drape.ts`). Their places come from OpenStreetMap; at the mouth of a street, the importer looks for the kerb around the corner and measures its direction. Where the map has a raised crossing in the middle of a junction, or where the simplified junction leaves no room beside it, the whole junction is raised. **Their heights, ramps and paving are estimates**: 8 cm with ramps of 1:10, and 3 cm
that are left of a lowered kerb. `docs/inventory/street-objects.json` lists every raised crossing, bump and kerb of the source with its place,
how far it had to be moved, and the reason when it is not in the game. Manhole covers, drains and repairs of the asphalt are made up by a rule.
Something that is not in the list may still exist in reality. Not known at all: ramps of driveways, and the slope of the streets.

### Hills

Around the Nibelungenplatz, the ground has its real height, from the terrain model of Hesse (DGM1). **This is a first test**: up to 500 m from
the square, the heights are real (on roads 6 cm from the measured ones in the middle, 95 % within 21 cm). From there to 980 m they fade out, and
the slopes are **not real**. Everything else is flat. Kerbs, steps and bridges are not in this model.

Everything is still placed and lit in a flat world; the graphics card lifts it at the very end (`render/bend.ts`), and what lies on the ground is
cut where the ground bends (`town/hills.ts`). So houses lean with the hill by one or two degrees instead of standing level. The car is slower uphill,
rolls downhill, and its automatic gearbox holds it at a light. The other cars drive as on level ground.

```sh
node tools/importTerrain.mjs data/city/terrain/nibelungenplatz.tif public/maps/frankfurt   # where to get the file: see the tool
```

Crossings between broken lines ("Fußgängerfurten") come from OpenStreetMap, too (`tools/importFords.mjs`, `public/maps/frankfurt/fords.json`). At a junction
with lights, people cross while the cars on that road have red. Whoever turns into the road has to let them cross, although the car has green: the examiner
watches this. Crossings along a road have their own light. Where the crossings and islands are is mapped; how long the lights show green is estimated.

Each junction with lights has its own estimated program (`src/core/town/signals.ts`): 60 seconds, 80 with an avenue, yellow for 3, 4 or 5 seconds at 50, 60 or
70 km/h, and red for all until the junction is clear. Ways that cross are never green together. The real programs are not public.

Ten directions of real streets have a bus lane from OpenStreetMap, where the simulated road has two lanes (`tools/importBusLanes.mjs`,
`public/maps/frankfurt/buslanes.json`). Cars may cross it only on the last 40 metres before a right turn. Trams have their own signals at 101 junctions, which show
exactly the program that the trams obey. The small lights for bicycles are estimated and follow the lights for cars; the green arrow for bicycles is drawn only where it is mapped.

```sh
node tools/importFords.mjs data/city public/maps/frankfurt
node tools/importStreetObjects.mjs data/city public/maps/frankfurt docs/inventory
node tools/importBusLanes.mjs data/city public/maps/frankfurt
node tools/importAccess.mjs data/city public/maps/frankfurt      # closed, residents' and cycle streets
node tools/roadNames.mjs data/city public/maps/frankfurt         # streets that have two names on one road
```

### Shops and street life

`tools/streetLife.mjs` takes shops, bakeries, cafés, restaurants, pharmacies, banks and hotels from OpenStreetMap, with their real names in plain letters and no
logos (`public/maps/frankfurt/life.json`, 7,684 of them on 27 December 2026). `src/render/town/blocks/shopPlan.ts` puts each one on the wall nearest to its
place, rather to a street than to a yard; in three districts that were checked, more than 95% find a wall, half of them within about 3 metres. The window, its colours and the goods
behind it are invented for each kind of shop. A kiosk in no building stands by itself. Empty shops stay empty. Betting offices, erotic shops and shops
inside stations or on other floors are left out. In front of shops and station entrances the ground is paved up to the walls. A shop may have closed or changed since the map was made.

```bash
curl -fsSG --data-urlencode data@tools/streetLife.overpassql https://overpass-api.de/api/interpreter -o data/city/layers/street-life.json
node tools/streetLife.mjs data/city/layers/street-life.json
```

`src/render/town/furniture` puts up bus and tram stops with their names, shelters, station entrances, benches, bins, bicycle stands, post boxes, containers, advertising columns,
bollards, fountains, clocks, memorials and fuel stations at their mapped places; `streetLamps.ts` does so for the lamps. Because the roads are simplified, a thing may move up to
3 metres to stand behind the kerb (a fuel canopy up to 18 metres more, towards the road), otherwise it is left out. Whether a sign shows U or S is our own list, and fuel prices are invented. The car can hit these things,
and that is a serious fault.

### Cycle lanes and tracks

`tools/cycleways.ts` compares each finished road with the original streets beside it and gives each side what most of
its length has: a Radfahrstreifen, a Schutzstreifen, bicycle symbols on the lane, or a track behind the kerb. A side without
a tag has nothing. **Estimated:** where the map only says that the cycle track is drawn separately (`cycleway=separate`), the
track is real, but its distance to the road is not in our files. The simulator draws it directly behind the kerb and marks it
with `isEstimated` (`src/core/town/cycleways.ts`). The width of all lanes and tracks is also simplified.

The roads of the simulator do not become wider. A lane for cars beside a cycle lane keeps at least 2.75 metres; where a
Radfahrstreifen has no room, mostly on streets with one lane for each direction, it is drawn as a Schutzstreifen with a
broken line. Marks across side roads are drawn only at traffic lights and on priority roads. Lanes shared with buses and
separate crossings for bicycles between junctions are left out. Cyclists in the traffic ride on the lanes on the road; on streets
with a track behind the kerb, they still ride on the road.

Driving along behind a solid line for more than three seconds is a minor fault, and so is the final stop on either kind of
cycle lane. The examiner asks for this stop only on a street where it is allowed.

The survey script reads the existing district list, queries the state service and stores compact records in
`data/city/layers/frankfurt-heights.json`. Without that file the importer falls back to OpenStreetMap alone.
Normal builds and drives need no external map service, API key or survey download. See [data credits](CREDITS.md).

## The front page

The front page has only the important choices: what to drive, place and street, time of day, workday or free day, and weather.
One line says what traffic to expect. Everything else is under *Settings*; hints, English text and picture can also be
changed in a pause.

While the town loads, three places in Frankfurt follow each other with a slow camera move: Eschenheimer Turm, Römer and Paulskirche, by day, in the
evening or at night, as chosen in the menu. The pictures in `public/start` were taken in the game itself with *Very high* graphics, 1920 × 1080, and made small with
`cwebp -q 80 -m 6 -sharp_yuv`. The needle of the speedometer and the small car on the line show how far it is.

The song of these pages is our own. `node tools/music.mjs song.wav` calculates it, and the first lines of that file say how it
becomes `public/audio/frankfurt.m4a`. Browsers play it only after the first click or key. It fades out when the drive begins, and
*Mute music* also switches off the sounds of the buttons. With a mouse, the town behind the menu turns a little after it. Who
asks the system for less motion sees none of these movements.

## Looking around and reversing

Look around with keys, the buttons of a wheel, or an optional webcam whose pictures never leave your computer (*Settings → Looking*). In reverse, the screen of the car shows a rear camera with the way of the car. How both work, and what they cannot do: [looking around and parking](docs/OBSERVATION_AND_PARKING.md).

## Three ways to drive

- **Real test:** as with a real examiner. No hints, no map, no arrows, no counter, no view from outside, and no note when
  you make a mistake. You hear the examiner; the words stay on the screen for some seconds. The result comes at the end.
- **Practice test with help:** the same test, with all of this help except the map in the car.
- **Free drive:** no examiner, with help.

With help, a hint above the steering wheel says what to do next, for example *Look into the mirror* or *Slow to 15*. It can be
switched off in the menu, and so can the English text of the examiner. `I` repeats the last direction. Every drive begins with
the parking brake on: `H` releases it. The navigation shows the direction only when the examiner has said it. The display with
the speed limit also works in the real test, because nobody passes a sign before the place where the drive begins.
The keys on the steering wheel are only for the look.

## After the drive

A map shows your route with a number for each fault. Choose one to see the seconds around it again from above: your car, your
signals and looks, the other cars, people, traffic lights and barriers. A car that had priority is named. Beside it stands
what happened and what was right. Before a turn, green marks show where to look into the mirror, to signal and to look over
the shoulder. Use the frame buttons or quarter speed to inspect timing. **Decision evidence** shows the simulator rule,
recorded measurements and relevant thresholds. **Practise this skill** starts a related exercise when one is available.

On supported approaches, **Compare earlier braking** shows a second car following the recorded path with one second of
reaction time and 3.5 m/s² braking adjusted for grip. Other traffic follows the original recording. This illustrates one
possible stop without predicting how other drivers would respond. A rear strike or late cut-in can be excluded from
scoring when the recorded positions support it. These are simulation heuristics.

*Progress* keeps fault summaries and measurements locally. The moving replay is available only in the current report.

## Full screen

A drive begins in full screen. `Esc` pauses; in Chrome, hold it to leave the full screen, in other browsers it does both at once. Whoever leaves it gets a window from then on, until *Full screen* is
pressed again in the menu or in the pause.

## Finding a place you know

Choose a district, or type a street or a real address such as `Berger Straße 212` in *Street or address*; the drive then begins as near to it as a car may stand. An unknown number becomes the nearest one, and for a pedestrian street the menu offers the nearest street for cars. The houses show their real numbers (88,339 addresses from OpenStreetMap, `tools/addresses.mjs`); size and exact place of the plates are estimates. At the junctions, signs show the real
street names. Churches, schools, museums, public buildings, towers and parks have their real names on the map in the car, and
the buildings also a board. The names come from OpenStreetMap (`tools/places.mjs`); real shops have their name above the window.

## Picture

Drawn with WebGPU, or with WebGL 2 in browsers without it (`?webgl` in the address tests this). In the menu you choose
the time (morning, noon, afternoon, evening, night), the weather (clear, rain, fog) and the graphics. *Automatic* measures the speed and
lowers or raises the quality by itself; it raises it only while the car stands. In rain, the tyres hold less:
braking takes about 60% longer, and ABS works earlier.

While the town is built, pictures of three places in Frankfurt are shown, for day, evening or night (`src/app/loading.ts`,
`src/styles/loading`). Behind the menu, a live film follows a car through the traffic near the start (`src/render/menu`).
It stands still for people who prefer reduced motion.

### Keeping it small

`npm run build` packs the map and the 3D models with gzip, and the browser unpacks them byte for byte (`src/packed.ts`, `vite.config.mjs`). While
developing, the files are as they are. The recording of the street is FLAC, which has exactly the samples of the WAV file it came from.

### Keeping it fast

- **Start:** the map, the models and the surfaces (`surfaces/ahead.ts`, in workers) come at the same time, and the graphics card prepares its
  shaders while the streets are built. The cabin and the mirrors follow behind the menu; a drive waits for them.
- **Few shaders:** each one takes a graphics card about 0.2 seconds on the first visit. A number or colour that differs between similar
  materials is therefore a `uniform`, and equal materials are shared.
- **Things that stand still:** the town is placed once (`matrices.ts`). Its materials may change only through `LIVE` and `BEAM`; one with
  values of its own must set `userData.hasOwnChanges`, or its picture stays old (`sharedChanges.ts`).
- **New streets:** what looks like nothing before is prepared before it is shown (`town/Looks.ts`).

## Simulation limits

The simulator supports up to two lanes per direction. Motorway coverage, bridge heights and terrain vary by location.
See [district road coverage](docs/coverage/roads.md) and [terrain coverage](#hills) for details.
[Bus and tram frequencies](docs/TRANSIT.md) are estimates by default. Steering wheels have no force feedback.

## Files

```
src/
  main.ts        starts the simulator
  core/          the rules; no graphics, no browser
    conditions.ts   time and weather, and what they mean for driving
    town/        the road network (junctions, roads, lanes, kerbs), zebra crossings, houses, traffic light times;
                 practiceTown.ts and city.ts are the two places
    car/         size and movement of the car
    traffic/     other cars: following and changing a lane, giving way, distance
    pedestrians/ people who cross at the zebra crossings
    routing/     the quickest way, routes for a purpose, saved routes, and new ways after a wrong turn
    hazards/     obstacles, doors, tram lines, and how dense the traffic is
    vehicle/     preparing the car
    progress/    what is kept of a drive, recommendations, and the report
    session.ts   everything that makes a drive repeatable
    exam/        examiner, route and result
      tasks/     the driving exercises
      checks/    one file for each group of faults
      advice.ts  what a driving instructor would say now
      steps.ts   where to look and to signal before a turn
      Recorder.ts, explain.ts  the scene of each fault, and what was right
  render/        the picture (three.js)
    View.ts      puts everything together
    conditions.ts, quality.ts   time, weather and graphics levels
    surfaces/    asphalt, bricks, plaster, grass: calculated, not loaded; recipes.ts has all of them
    compile.ts, matrices.ts, sharedChanges.ts   keep the start and the drive fast
    sky/         sky, sun, fog, shadows
    town/        ground, road details, markings, cycle lanes, signs, lamps, houses, gardens, trees, parked cars;
                 blocks/ draws real buildings from their ground plans, CityView.ts what is around the car
    models/      loads the car and people files and joins their small pieces
    car/         outside of the cars, windscreen, mirrors
      cockpit/   dashboard, steering wheel and its keys, instruments, navigation, materials and light inside
    people/      clothes and walking
    hazards/     cyclists, buses, trams, the ambulance, roadworks and rails
  audio/         engine, rain, signals, voice
  app/           screens, keys, settings, steering wheel, one drive
    training/    routes, exercises, progress
  styles/        CSS
tools/           importCity.mjs makes the map of Frankfurt; cycleways.ts finds its cycle lanes
public/          the map (maps/frankfurt), 3D models and the texture reader
test/            tests; helpers/robot.ts is a robot driver, helpers/crookedTown.ts a second town with bent roads
```

`core` never imports from the other folders. `render` and `audio` use `core`, and `app` connects everything.

To add a fault: put its text in `core/exam/faults.ts` and report it from a file in `core/exam/checks/`.

The town, cockpit and vehicle sounds are made in code. The street ambience uses a stereo loop. The cars and people are free models, see [CREDITS.md](CREDITS.md).
The voice is the German system voice of the computer, if there is one. three.js (MIT) and its texture reader Basis
Universal (Apache 2.0) ship with the simulator.

## Frankfurt street detail

The 27 December 2026 OpenStreetMap snapshot adds 19,744 tree points, 2,467 signal points, 288 named tram stop points, 36 shopping and university sites, 1,002 cycleway ways and 3,981 railway, light rail and tram ways. Ways are sections of geometry. Several stops can serve one station.

On close maps, green lines show cycle routes, grey lines show railways and purple lines show tram and light rail corridors. Dashed sections have bridge or layer tags. Small green circles mark stops. The magenta vehicles on the cockpit map follow simulated trams. The signal symbols mark locations only. Look at the 3D lights for the actual simulated phase.

Street geometry is simplified. Mapped trees that conflict with buildings, roads or junctions are omitted from the 3D view. Woodland still uses procedural fill. Poles stay at the kerb, and road markings and moving trams follow the driving network. Surface tracks and separate paths omit grade-separated sections in 3D. Campus and mall markers use feature centres. Building facades, traffic volumes and timetables are approximations.

The base detail layer includes 7,119 named businesses and 275 tram platform records from OpenStreetMap. The simulator uses the richer shop and street furniture layer described above when available. Navigation gives landmarks priority over shops. Platform signs face the nearest surface tram or light rail track. Shelters use the mapped shelter tag and a standard design. Where geometry overlaps a road, a shelter can shift up to three metres or be omitted.

To inspect the station scene locally, run `npm run dev` and open `/frankfurt-visual-qa.html?webgl#Tram`. For a drive nearby, select Frankfurt, enter Münchener Straße and use normal traffic with hazards on. Active trams need a connected track and space to start safely. They never show live departures. To see one at its stop for certain, open *Training and progress → Learn* and choose **Practise tram stops** or **Practise bus stops**.

To refresh the detail file, run the two selections documented in `tools/streetDetails.overpassql` with Overpass and save the outputs as `details.json` and `points.json`. Save the output of `tools/frontages.overpassql` as `frontages.json`. Save `tools/streetscape.overpassql` results as `streetscape.json`. Run `node tools/streetDetails.mjs details.json points.json frontages.json streetscape.json` after rebuilding the base city. The production download includes the detail layers under the same ODbL terms as the base map.

### Accuracy and completeness

`tools/accuracy.mjs` measures scale, distances, roads and buildings against OpenStreetMap ([docs/ACCURACY.md](docs/ACCURACY.md)), and `tools/coverage.mjs` counts
for each square of 400 metres what is missing, misplaced or invented ([docs/coverage](docs/coverage/coverage.md)). OpenStreetMap is the reference, not reality.
The [December 2026 audit](docs/VERIFICATION.md) records 50 checks and the remaining fieldwork.

[Roads, bridges and missing motorways by district](docs/coverage/roads.md) come from `tools/roadReport.mjs`.

```bash
node tools/accuracy.mjs data/city public/maps/frankfurt docs/ACCURACY.md
node tools/coverage.mjs data/city public/maps/frankfurt docs/coverage
node tools/roadReport.mjs data/city
```

### Citywide coverage checks

Choose any of the 46 Frankfurt districts in **Place**. Leave **Street** blank to use that district’s starting position. A specific street overrides the district start. Mapped features load as the car moves.

The December 2026 base layer in `details.json` contains 27,474 street fixtures and transport access points. This table measures the fallback layout. When `life.json` is loaded, the detailed furniture planner replaces those fixtures to avoid duplicates. The all-tile check found space for 21,822 of them across 1,323 cells, including 106 without a building file. These counts describe the simulation’s placement checks, not a survey of every street.

| Feature | Imported | Fits the 3D scene |
| --- | ---: | ---: |
| Street lamps | 9,296 | 6,445 |
| Benches | 5,798 | 5,481 |
| Bicycle parking locations | 5,782 | 4,386 |
| Bins | 4,360 | 3,469 |
| Bus stops | 1,542 | 1,436 |
| Post boxes | 464 | 393 |
| Station entrances | 232 | 212 |

The 3D scene uses standard models and signs. It retains generated lighting in gaps. A stop may shift up to three metres from its mapped point or platform edge to avoid obstructions. Of 275 tram platform records, 263 have a usable site, including 202 with shelters. Tracks and transit markers can appear on the map even where the driving network cannot support a moving tram.

Run `npm test -- test/frankfurtCoverage.test.ts` to check the district starts, tram platforms and tiles. For visual checks, start the development server and open one of these paths.

- `/frankfurt-visual-qa.html?webgl&district=Bornheim` opens the selected district with a district picker.
- `/frankfurt-visual-qa.html?webgl&survey` draws a labelled grid of all 46 starts. This takes several minutes on some systems. It uses the static street scene and omits moving traffic and shadows.
