# Verification of the Frankfurt simulator, December 2026

This audit records the state of the simulator at the time of review. It used code inspection and measurements against OpenStreetMap. The reviewers did no field measurements or listening tests.

For the current data sources and limitations, see [Frankfurt map data](FRANKFURT.md), [public transport](TRANSIT.md) and [source credits](../CREDITS.md).

States: **verified** (a test or a measurement named here proves it), **unverified** (it works, but nothing proves that it is like reality),
**partly**, **open**, **blocked**.

## Points 1 to 50

| No. | Point | Before | Now | Evidence and what is missing |
|---|---|---|---|---|
| 1 | Global illumination | partly | partly | Only at "Very high" with WebGPU, in screen space. The balance of sun and shade was wrong and is new (`test/picture.test.ts`) |
| 2 | Dense geometry | unverified | unverified | About 950 draw calls in the centre; the limit of a laptop |
| 3 | Materials | unverified | unverified | Brightness of asphalt, slabs and paint checked by calculation, not against photographs with a grey card |
| 4 | Shadows | partly | partly | They end about 90 m ahead; the size now follows the quality |
| 5 | Reflections | unverified | unverified | Puddles; streets reflect only at "Very high" |
| 6 | Scale 1:1 | verified | verified | Worst scale error 0.17 %; road centre lines 0.43 m (median) from OpenStreetMap, 5 % more than 7.5 m; buildings 0.05 m (median). `docs/ACCURACY.md` |
| 7 | Architecture | partly | partly | 123,202 buildings (499 more). Heights: 7 % measured, about 31 % from tags, the rest estimated with a better table (audit: mean error 3.1 m to 2.1 m). `heightSourceOf` says which |
| 8 | Roads and lanes | partly | partly | Turns below the smallest circle of the car were rounded, 7 one-way roads turned round, false junctions at 22 bridges treated. Open: lanes on 106 km, widths, 11.5 km of road where real houses stand (needs a new import) |
| 9 | Signs and markings | partly | partly | Centre lines 3 m and 6 m, no arrows and no fault where lanes are only estimated, cycle streets, residents' streets. Real places of signs are almost unknown |
| 10 | Street details | partly | partly | 85 % of the lamps are invented by a rule. All 45 raised crossings (6 of them as whole raised junctions, 2 of these larger than in reality because the junction is simplified), one hump and the lowered kerbs of 1,187 of 1,223 crossings, also around corners, stand at the places of OpenStreetMap with estimated heights, moved by 3.8 m (median) and 36.8 m (most); the rest is listed with the reason in `docs/inventory/street-objects.json` (`test/relief.test.ts`) |
| 11 | Terrain | placeholder | partly | Real heights (DGM1) within 500 m of the Nibelungenplatz: 923 places on roads, median 0.06 m from the measured height, 95 % within 0.21 m (`tools/importTerrain.mjs`, `test/terrain.test.ts`). From 500 to 980 m the slopes are made up, everything else is flat; houses lean with the hill |
| 12 | Day and night | wrong | verified | The sun stood in the south-east in the afternoon; now within the tolerance of an own calculation. Clock, bells and traffic use Berlin time with real sunlight |
| 13 | Weather | partly | partly | Snow looks and drives like snow, fog limits the speed of others. No slow changes during a drive |
| 14 | Vegetation, seasons | partly | partly | 160,010 municipal records in mapped squares, 19,744 OSM points before overlap filtering, approximate crown models, no hedges in the data |
| 15 | View of the driver | partly | partly | Eye at 1.24 m; the own light is visible at the line, mirrors have real angles (`test/signalView.test.ts`, `test/mirrors.test.ts`) |
| 16 | Vehicle physics | partly | verified | `test/carFigures.test.ts`: 0-100 km/h in about 10 s (ADAC, VW Golf 8 with 116 PS: 9.9 s), stability control, grip in rain and snow. Braking from 100 km/h is longer than on a test track |
| 17 | Traffic | partly | partly | No jumps and no deadlocks measured; passes standing cars, brakes evenly, never starts at yellow. All drivers are much alike |
| 18 | Sound | partly | unverified | Direction, Doppler and a limiter; only calculated |
| 19 | Picture and speed | wrong tone | partly | New tone curve; long steps while driving are cut up. At the same place and moment, an Apple M1 needed 13.8 ms for drawing instead of 15.2 (Kurt-Schumacher-Straße) and 16.4 instead of 22.8 (Berger Straße) |
| 20 | Checks against reality | partly | partly | `tools/accuracy.mjs`, `tools/coverage.mjs`; no surveyed points exist |
| 21 | Skyline | partly | partly | Visible up to about 9 km instead of 3; four FOUR towers, nine heights, City Gate and others. Plans of some towers are estimated (`highrises.ts` says which) |
| 22 | Districts | partly | partly | Old village centres and years of building where mapped |
| 23 | Addresses, entrances | partly | partly | Doors on the wall of the address street; wrong street names went from 23.6 km to 0.1 km |
| 24 | Facades | partly | partly | Four looks by estimated time |
| 25 | Shops | unverified | unverified | 7,684 shops of the map |
| 26 | Main | partly | partly | The water is solid now; flat banks |
| 27 | Bridges, tunnels | open | partly | Railings, Eiserner Steg; no heights, no railway bridges over streets |
| 28 | Landmarks | partly | partly | New: IG Farben building, Langer Franz, Bienenkorbhaus. Missing: stadium, university campus Nibelungenplatz in detail |
| 29 | Road surfaces | verified | verified | `test/roadTags.test.ts` against the tags |
| 30 | Junctions | partly | partly | See 8 and 31 |
| 31 | Traffic lights | wrong | partly | Cycle 60 to 80 s, yellow 3, 4 or 5 s, no crossing ways green together, people clear the road (`test/signalPrograms.test.ts`, all junctions). The real programs are not public |
| 32 | Cycling | partly | partly | Riders still use the road beside a track |
| 33 | Parking | partly | partly | No meters, no garages |
| 34 | Pedestrians | partly | partly | People on the pavements of shopping streets and at stops, nobody inside houses (`test/strollers.test.ts`). One width of pavement |
| 35 | Restricted zones | open | partly | Residents' and cycle streets; the environmental zone is not in the data |
| 36 | Roadworks | invented | invented | Needs a source |
| 37 | Trams | partly | partly | 30 m, jointed, turns along mapped track |
| 38 | Vehicles of the VGF | placeholder | partly | Own simple shape with sliding doors; colour estimated |
| 39 | Buses | partly | partly | Stops with doors and passengers, hazard lights estimated, no bays in the data (`docs/TRANSIT.md`) |
| 40 | Surface U-Bahn | partly | partly | Tracks without trains |
| 41 | Timetable | open | blocked | Needs a source with clear terms |
| 42 | Cars and trams | partly | partly | Trams do not stop at a zebra (StVO section 26). Passing stops is assessed after section 20 (`test/transitRules.test.ts`); platforms in the middle of the road show no people |
| 43 | Trees | partly | partly | Municipal register integrated. Placement conflicts and species models still need field verification |
| 44 | Name and direction signs | partly | partly | Names are right; no yellow direction signs |
| 45 | Street furniture | partly | partly | Poles of signs are solid. Open: 151 objects inside parked cars, lamps on unlit roads |
| 46 | Vehicles | unverified | unverified | No motorcycles |
| 47 | Sound of districts | unverified | unverified | Not listened to |
| 48 | Rush hour | partly | partly | Workday evenings are busy now; no traffic counts |
| 49 | Seasons | partly | partly | Snow, light and leaves |
| 50 | Comparison | partly | partly | Completeness by square and a map picture (`docs/coverage`); the page with a photograph beside the game is designed, not built |

## What is still open, by priority

- **P0/P1:** 11.5 km of road lie where real houses stand, and 267 roads are closed that are open in the map. Both need a complete new import, which gives all roads new numbers: a task of its own.
- **P1:** railway bridges over 58 streets; rails that cross a road although one of them is on a bridge (28 places); lanes on 106 km; U-Bahn trains; cyclists on tracks.
- **P2:** furniture inside parked cars, lamps on unlit roads and in crossings, trees at the kerb, ticket machines and charging stations, height limit signs, slow changes of weather, motorcycles, the comparison page.
- `tools/improveBuildings.mjs` does not know the parking places yet: 70 added buildings that stood on them were taken out by hand.
- At 14 of the 22 bridges the false turns stay possible, because the simplified map has no other way to a street there.

## Field survey: what only somebody on site can find out

1. Programs of the traffic lights at about 20 junctions: length, phases, own phases for left turns (a film of three minutes each).
2. Kind, place and direction of each sign along five test routes.
3. Lane widths, kerb radii and stop lines at about 30 junctions, with satellite positioning of 5 cm (EPSG:25832).
4. Storeys, eaves, colour, doors and windows of the streets around the driving schools.
5. Heights of bridges over streets; places where people board trams from the road; stops where buses use hazard lights.
6. Noise in the car at 0, 30, 50 and 100 km/h, dry and wet, and a person who listens to the simulator.

## Independent instructor review

The automated cases express simulator expectations. They do not establish professional agreement.
The first panel covers speeding, stopping on yellow and cyclist risk after a missed shoulder check.
These are isolated decisions under stated conditions. Whole-drive judgments, other faults and
real-world accuracy require separate review.

1. Run `EXAM_REVIEW=prepare npm run review:examiner` from the project root.
2. Give only `instructor-review.local.html` to a qualified driving instructor. Confirm their
   qualifications independently. The offline form hides simulator decisions. Ask the instructor
   to complete it independently, note missing facts by question number and return the downloaded
   JSON. Keep the original response private and outside version control.
3. Run `EXAM_REVIEW="/absolute/path/to/instructor-review.local.json" npm run review:examiner`
   for each response. Record the commit and reviewer code with the result. The question digest
   checks compatibility, not reviewer identity. A changed question set requires fresh answers.
4. Inspect the numbered disagreements and the instructor's notes. A positive means yes to the
   question asked, including whether a safe stop was possible. A false positive means the
   simulator said yes and the instructor said no. A false negative is the reverse.
   Uncertain responses are counted separately and excluded from both. The command fails on
   disagreement, incompatible input or a fully uncertain response. A green run can still have
   unanswered judgments. Report their count and resolve gaps before signing off.
5. For each discrepancy, check the scene assumptions and record a regression case before changing
   scoring. Preserve disputed labels and seek a second independent opinion if needed. Repeat on
   unseen scenarios before drawing conclusions about accuracy. Never use automated fixtures as
   instructor responses.
