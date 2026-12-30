# Buses and trams

How the simulator decides where buses and trams run, stop and open their doors, what the examiner says about it, and what is only estimated.
Stop places come from OpenStreetMap. Nothing here was checked on site, and nothing shows a live departure.

## What is a fact, what is matched, what is made up

| Part | Kind | Where |
|---|---|---|
| Places and names of stops, platforms and tracks | OpenStreetMap, 27 December 2026 | `public/maps/frankfurt/life.json`, `details.json`, `src/core/town/transport.json` |
| Side of the platform for each direction | derived from the mapped platforms | `src/core/transit/boarding.ts`, `docs/inventory/transit-stops.json` |
| Streets of a line, places of its stops on the simplified roads | matched by distance, side, direction and order | `src/core/transit/match.ts` |
| Departures in an hour | mean of a published timetable, once one is imported | `tools/transit/` |
| Number of vehicles, their distance, delays, people, dwell times, capacity, hazard lights at a stop | simulated or estimated | `src/core/traffic`, `src/core/transit` |

## Coverage

`node tools/transit/audit.mjs docs/inventory/transit-stops.json` writes the list again. On the present map:

| | Trams | Buses |
|---|---|---|
| Stops of the map | 288 points with a name | 1,627 poles |
| Places where the simulator stops, for each direction | 117 (72 names) on 81.5 km of track | 690 |
| … with a pavement that reaches the doors | 113 | 676 |
| Left out | 83 belong to the other direction, 28 have no room between two junctions | 285 too close to a junction, 239 on a short road, 30 before a crossing, 299 without a road beside them, 48 on closed roads, 36 in the middle of a road |

- **Pavement** (76 tram stops, all bus stops): the vehicle stands at the kerb. People get on and off over the gutter.
- **Island** (39 tram stops, for example Am Hauptbahnhof): the real platform lies between the track and a lane. The simplified road has no island, so doors open there, but no people are shown and none is sent over the lane. Real islands need the road geometry of a later phase.
- **Carriageway** (2 tram stops, Hanauer Landstraße/Daimlerstraße): the map knows no platform. People step over the right lane when everybody there stands or can still stop softly. Whether that is so on the real street is **unverified**.
- **Uncertain:** 8 tram stops stand at the kerb without a mapped platform. 70 names of tram stops have no connected track on the simulated roads, such as Willy-Brandt-Platz, Zoo and Südbahnhof; the report lists them.
- Bus bays are not in the source data. Every bus stops in its lane.

## At a stop

`src/core/transit/StopVisit.ts`: brake, stand still, release and open the doors, let people off, let people on, warn, close, wait for a free way, leave.

- No door moves before the wheels stand still, and no vehicle starts before all doors are shut.
- Nobody gets on before the others are off. Somebody in a door opens it again. After 35 seconds nobody new gets on.
- A vehicle does not leave while somebody crosses in front of it, or at a red light that is closer than 25 metres. After 150 seconds at the stop it goes on to the line.
- A bus signals to the left for at least two seconds, lets those pass who cannot stop softly any more, and then goes.
- Where the side of the platform is unknown, the doors stay shut.
- People come along the pavement from a place out of sight, queue beside the doors, and walk on afterwards. Farther than 140 metres from the driver, only their number counts.

## Rules

Read on 29 December 2026. The official text at <https://www.gesetze-im-internet.de/stvo_2013/__20.html> could not be reached that day (several attempts timed out), so the
wording was read in the copy at <https://dejure.org/gesetze/StVO/20.html>. **Compare it with the official page before relying on it.**

| Section 20 StVO | In the simulator |
|---|---|
| (1) Pass buses and trams at stops only with care, also from ahead | a hint of the instructor, no fault: the law names no number |
| (2) Where people get on and off, pass on the right only at walking pace, wait if necessary | `stopPass` above 15 km/h beside open doors; `passengerDanger` when a person on the road is closer than 0.9 m to the side of the car |
| (3) Do not overtake a bus that comes to its stop with hazard lights | `busOvertake`, serious |
| (4) Pass a standing bus with hazard lights at walking pace, both directions of the same carriageway | `busPass` above 15 km/h |
| (5) Let buses leave marked stops, wait if necessary | `busLeave` |
| (6) Wait on the pavement, the verge or an island | where people stand |

15 km/h is walking pace with room for the speedometer; the law gives no number. A fault needs a situation that could be seen and avoided: with 1.2 seconds to react and
3.5 m/s² of braking, less on a wet road. Each fault counts once for each stop, and the report says who was there, where, and what was expected. At a platform of its own,
beside a bus without hazard lights and on another carriageway, nothing is asked. Which stops need hazard lights is decided by the authority and not in the map: the simulator
**assumes** them where a bus blocks the only lane of a road with 50 km/h or more. Trams obey their own signals, see *Traffic lights* in the README.

## Timetable

`tools/transit/import.mjs` reads a GTFS file offline: stops, routes, trips, stop times, calendars, exceptions, frequencies and shapes. It keeps the identifiers of the source,
counts broken references, puts double departures together, and writes the mean number of departures for each line, direction, hour and kind of day (school day, school holidays,
Saturday, Sunday and public holidays of Hesse). The night after a day of service belongs to it. The menu names the hour that a drive assumes.

**No timetable is imported.** The owner decided on 29 December 2026 to keep the estimate for now. The importer is tested with a fictional timetable in `test/fixtures/gtfs` (the same files are bundled in `feed.zip`) and with invented lines on the real streets: for 37 random lines with 272 stops,
every stop was matched to the right street and direction. The old estimate decides how many buses and trams there are, the signs show no line,
and the menu says so. A possible source is the local transit feed of [gtfs.de](https://gtfs.de/en/feeds/de_nv/), made from data of DELFI e.V. under CC BY 4.0
(275 MB on 26 December 2026, valid for about 30 days, without shapes). The RMV itself offers a list of stops and a keyed interface, but no open timetable file.

```sh
# feed.zip: https://download.gtfs.de/germany/nv_free/latest.zip, kept outside of Git
node --max-old-space-size=6000 tools/transit/import.mjs feed.zip source.json public/maps/frankfurt/observations/transit.json docs/inventory/transit-lines.json
```

`source.json` names publisher, url, licence, attribution and the day of the download. Add the credit to `CREDITS.md` and `public/maps/LICENSE.txt` together with the file.
The tool matches lines to the numbers of the present roads: run it again after each new import of the streets, and after `tools/tramTurns.mjs`.

## Cost

Computing time for one second of the simulation, measured on 29 December 2026 on one computer without a picture, before and after this work: Münchener Straße 118 to 126 ms
(rush hour 287 to 294), Kurt-Schumacher-Straße 101 to 104 (295 to 305), Schweizer Straße 49 to 54 (174 to 192). The rate of pictures was not measured.

## Known gaps

- Cars that join a street sometimes touch a cyclist there in the densest traffic: 3 of 30 drives of 90 seconds in the Innenstadt, on `main` as well.
- People do not use the crossings to reach a stop on the other side; they come along the pavement of the stop.
- Two groups wait at a stop that buses and trams share, one for each.
- Which door side a real vehicle uses, real dwell times and capacities were not checked.

## Checks

`npm test -- test/transitCalendar.test.ts test/gtfs.test.ts test/transitStops.test.ts test/stopVisit.test.ts test/passengers.test.ts test/transitRules.test.ts test/timetable.test.ts test/transitSound.test.ts test/transitValidation.test.ts`
