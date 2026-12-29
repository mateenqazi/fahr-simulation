# Phase 3: realistic public transport

Branch `feature/realistic-public-transport`. Details, rules and coverage: [docs/TRANSIT.md](docs/TRANSIT.md). States: **implemented**, **partial**, **missing**, **blocked**, **unverified**.

| No. | Requirement | State | Evidence and tests | What is open |
|---|---|---|---|---|
| 1 | Audit of lines, directions, platforms, curves, islands, access | partial | `tools/transit/audit.mjs`, `docs/inventory/transit-stops.json`, `test/transitStops.test.ts` | Lines need the timetable |
| 2 | Timetable feed and offline GTFS importer | partial, no data by decision | `tools/transit/gtfs.mjs`, `zip.mjs`, `import.mjs`, `test/gtfs.test.ts` | The owner decided on 29 December 2026 to keep the estimate and not to download a timetable |
| 3 | Service calendars | implemented | `src/core/transit/calendar.ts`, `test/transitCalendar.test.ts` | School holidays are known for 2026/2027 only |
| 4 | Stops matched to tracks, direction and pavements | implemented, unverified with real lines | `src/core/transit/match.ts`, `boarding.ts`, `test/timetable.test.ts` | Report of real lines after the import |
| 5 | Departures by stop, line, direction, hour and kind of day | implemented, no real data by decision | `tools/transit/departures.mjs`, `test/gtfs.test.ts` | Real frequencies |
| 6 | Seeded buses and trams with headways and limits | implemented | `src/core/traffic/Traffic.ts`, `test/timetable.test.ts` | Runs on the old estimate until the import |
| 7 | Steps at a stop, door interlock, safe departure | implemented | `src/core/transit/StopVisit.ts`, `test/stopVisit.test.ts` | |
| 8 | Moving doors on the verified side of each section | implemented | `src/core/transit/doors.ts`, `src/render/hazards/vehicles.ts`, `test/stopVisit.test.ts` | Doors on the left side do not exist |
| 9 | Passengers | partial | `src/core/transit/Passengers.ts`, `test/passengers.test.ts` | They do not use crossings to reach a stop |
| 10 | Pavement, island and carriageway boarding | partial | `test/transitRules.test.ts`, `test/passengers.test.ts` | No people at 39 island stops: the simplified roads have no islands |
| 11 | Buses at stops, section 20 StVO | partial | `src/core/exam/checks/transit.ts`, `test/transitRules.test.ts` | No bus bays in the data; law text read in a copy, the official page did not answer |
| 12 | Signs and sounds | partial | `src/audio/transit.ts`, `test/transitSound.test.ts` | Signs show lines after the import; nobody has listened to the sounds |
| 13 | Coaching, evidence, replay, practice | implemented | `test/transitRules.test.ts`, *Training and progress → Learn* | |
| 14 | Validation | partial | `test/transitValidation.test.ts`, seven places in rush hour, night, rain and fog | Rate of pictures not measured |

## How to see it

1. *Training and progress → Learn → Practise bus stops* or *Practise tram stops*: a vehicle stands at the stop in each round.
2. *Free drive*, street *Münchener Straße*, time *Morning*: trams, people and doors in the rush hour.
3. The line below the time of day in the menu names the hour of the timetable, or says that buses and trams are estimated.

## Short manual check

1. Follow a bus with hazard lights to its stop, wait behind it, pass it at walking pace. There must be no fault.
2. Pass it at 30 km/h: one fault, once, with an explanation in the report.
3. Stay behind a bus that signals to the left, then drive past another one: only the second one is a fault.
4. Listen to doors, warning tones and the bus motor from inside and outside; pause, and everything is silent.
5. Watch a tram in a bend: each door stays at its own part.
