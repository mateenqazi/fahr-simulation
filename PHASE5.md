# Phase 5: roads, situations and practice on the present map

Branch `feature/frankfurt-roads-and-elevation`. States: **implemented**, **partial**, **missing**, **blocked**, **unverified**.

**Scope.** On 29 December 2026 the user chose not to download new data. So this phase has no new ground heights, no raised bridges and no motorways. Points that need them are **blocked** by this decision, not finished.

| No. | Requirement | State | Evidence and tests | What is open |
|---|---|---|---|---|
| 1 | Baseline by district | partial | `tools/roadReport.mjs`, [docs/coverage/roads.md](docs/coverage/roads.md): roads, fast roads, lanes, arrows, bridges, tunnels | Signs, trams and slopes are not counted by district |
| 2 | Official heights and pictures | blocked | | Needs downloads |
| 3 | Import of heights with checks | blocked | The pilot at Nibelungenplatz stays as it was | Needs downloads |
| 4 | Road profiles from measured ground | blocked | | Needs downloads |
| 5 | Roads on several levels | missing | 22 checked places where streets pass each other without meeting (`src/core/town/levels.ts`) were there before | No raised decks, no tunnels, no levels for the car |
| 6 | One height for everything | missing | | Only the pilot area has heights |
| 7 | Decks, railings, walls, portals | missing | | Bridges are flat |
| 8 | Slopes in the physics | missing | Nothing new; the pilot and the hill exercise were there before | |
| 9 | Kerbs and furniture on slopes | missing | Nothing new; raised kerbs were there before | |
| 10 | Bridges over the Main and other main places | blocked | The report names what is missing in each district | Needs deck heights |
| 11 | More than two lanes | missing | The report gives the kilometres with three or more lanes: 67.4 | The game still has at most two each way |
| 12 | Lanes from mapped turns | partial | It was there before; now counted: 119 of 764 approaches have usable arrows | No penalties where arrows are not known |
| 13–14 | Motorways and ramps | blocked | | The local extract holds none |
| 15 | Limits for single lanes | missing | | |
| 16 | Lanes in the navigation | missing | Nothing new | |
| 17–18 | Motorway traffic, emergency corridor | missing | | Without motorways there is no place for it |
| 19 | Practice on fast roads | partial | Place "Fast road", `test/practicePlaces.test.ts` | Keeping distance and speed only; no merging, exits or emergency corridor |
| 20 | Examiner on fast roads | partial | `src/core/exam/checks/traffic.ts`, `test/followDistance.test.ts` | Only the distance is new |
| 21 | Situations in long tests | partial | `src/core/exam/situations.ts`, `test/situations.test.ts`, `situationsDry`, `situationsWet`, `plannedObstacle` | A bus that leaves its stop is not planned, because it belongs to the Phase 3 branch |
| 22 | Practice starts | implemented | `src/core/practicePlaces.ts`, `test/practicePlaces.test.ts` | Checked in the map data only, not on the street |
| 23 | Corrections of markings | partial | `src/core/town/markingPatches.ts`, `test/markingPatches.test.ts` | The list is **empty**: nobody has compared pictures yet |
| 24 | Check against control points | missing | | Only counts against OpenStreetMap |
| 25 | Loading at high speed | missing | Edges and gaps of the map are in the report | No new measurements of memory or graphics cards |

## How it works

- **Situations.** A test gets one for about four minutes, at most six: a car from the right, somebody at a crossing, a cyclist, an obstacle, a left turn with oncoming traffic. What happens by itself counts first. Anything else is arranged where houses hide it, at least 40 metres away, with 4.5 seconds and room to stop gently, more on a wet road. There are 40 seconds between two. Without a safe place it is left out. The planner gives no faults, and the report lists only what was met. It works with hazards switched on.
- **How often.** In ten test drives of 20 minutes from Bornheim with a careful test driver, 36 of 50 planned situations were met: pedestrian and cyclist 10 of 10, car from the right 9, left turn 5, obstacle 2. None of these drives had a fault. That driver never overtakes cyclists, and sirens were switched off.
- **Distance.** Too close is less than 0.5 seconds up to 50 km/h, as before, rising to 0.9 seconds from 80 km/h. This is our own limit, not an official one. When somebody else moves in front, there are 5 seconds to fall back. The report names the smallest gap.
- **Corrections of markings.** Each names street, place, what the map said, source, day and reviewer. When the map has changed, it is left out and the test fails.

- **Cost.** The planner needs less than 0.5 ms for each simulated second. The whole simulation showed no clear difference to `main`; the measurements differ by more than that from run to run.

## How to see it

1. *Training and progress → Places*: Kalbach-Riedberg, Rebstock, City centre, Fast road.
2. A test of 20 minutes or more with hazards on. At the end, the report has lines such as "Met at 7:04: Somebody at a crossing".
3. Drive close behind a car on a road with 70 km/h, then open the fault in the report.

## Short manual check

1. Start *Places → Fast road → Practice route*: it begins in Altenhöferallee and leads to a road with 70 km/h.
2. Drive a test of 20 minutes: no car or obstacle appears in front of your eyes.
3. Follow a car at 70 km/h with less than 10 metres for some seconds: the report gives the gap in metres and seconds.

To write the report again (the first folder is only read):

```bash
node tools/roadReport.mjs data/city
```
