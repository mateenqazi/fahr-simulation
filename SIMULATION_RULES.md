# Frankfurt driving simulation — 100 verification checks

These are project-specific acceptance checks. They use the scenario, trigger and observable outcome approach of [CARLA ScenarioRunner](https://github.com/carla-simulator/scenario_runner) and its [evaluation criteria](https://github.com/carla-simulator/scenario_runner/blob/master/srunner/scenariomanager/scenarioatomics/atomic_criteria.py). The selection and implementation are local. CARLA supplies neither an official ranking nor a certification for this project. No CARLA code or runtime is required.

## Demonstration guide

- **Roundabout** — Try Eichwaldstraße and Bornheimer Landwehr in Bornheim. Compare the spoken exit with the highlighted path, yield to circulating traffic, then check the right side and signal before leaving. A fitted ring has a central island and a one-way circulating lane. The importer accepted 26 of 40 candidate groups. The other 14 could not be fitted reliably.
- **Tram corridor** — Try Kurt-Schumacher-Straße near Konstablerwache with hazards enabled. The rails and overhead contact wire follow the inner lane on road segments matched to OpenStreetMap track geometry. A tram needs a connected onward segment to spawn. It waits at eligible named stops and brakes at the end of the matched corridor. There are 275 matched segments. A stop is served only in the direction whose platform lies on the right, and only where a whole tram has room; [Buses and trams](docs/TRANSIT.md) lists the rest. Stop duration, passengers and signals are simulated. No live timetable is used.
- **Market** — Look around Friedberger Platz or Höchster Marktplatz. A named marketplace is a map anchor. A striped stall may appear within 12 m when space permits. The 28 anchors cover the query area, including its outskirts. The vendor displays, German shopfronts and advertising panels are illustrative. They do not establish opening hours or current tenants.
- **Training scope** — Road alignment, lanes, buildings and controls are simplified. Check current signs on site before relying on a route. The simulator does not reproduce an official driving test or establish real-world driving readiness.

## Running the checks

Run `npm test` from the repository root. To isolate one group, pass its linked test file after `npm test --`. Run `npm run build` for type checking and production packaging. The linked tests define the starting conditions, actions and expected results. Each item describes what the simulator or its test driver does. Several tests exercise multiple examples. A passing test establishes only the specified behaviour.

## Frankfurt streets and landmarks

1. [Preserves the 26 fitted Frankfurt roundabouts and their central islands](test/streetScene.test.ts)
2. [Keeps market stalls off the carriageway and within 12 metres of a mapped market](test/streetScene.test.ts)
3. [Runs trams on mapped corridors without temporary lane obstructions](test/streetScene.test.ts)
4. [Requires a complete stop on Alte Rothofstraße before Junghofstraße, then yields to cross traffic](test/frankfurtRoadRules.test.ts)
5. [Stops simulated traffic before the line even on an empty road, then lets it continue](test/frankfurtRoadRules.test.ts)
6. [Uses the correct incoming streets in the Bahnhofsviertel and checks all mapped STOPs](test/frankfurtRoadRules.test.ts)
7. [Keeps the inside lane of Dieselstraße for left turns at Felix-Wankel-Straße](test/frankfurtRoadRules.test.ts)
8. [Keeps every mapped lane on the road and every legal exit reachable](test/frankfurtRoadRules.test.ts)
9. [Places a STOP face and solid line on each checked approach](test/frankfurtRoadMarkings.test.ts)
10. [Draws arrows even on short mapped approaches without painting over zebra crossings](test/frankfurtRoadMarkings.test.ts)

## Road study and impact response

11. [Uses the mapped Frankfurt approach and hides the planned exit until announced](test/roadExperience.test.ts)
12. [Shows STOP and right-before-left only on their own approaches](test/roadExperience.test.ts)
13. [Uses the oncoming section of the selected direction for limit changes](test/roadExperience.test.ts)
14. [Gives a jolt at the drawn manhole and settles on level road](test/roadExperience.test.ts)
15. [Distinguishes a parking tap, a glancing blow and a fast head-on closing speed](test/roadExperience.test.ts)
16. [Keeps glass damage after a hard building strike and lets the suspension settle](test/roadExperience.test.ts)
17. [Ends the preview at the selected pin without teaching the next junction or later limit](test/roadExperience.test.ts)
18. [Starts in simulation mode, holds on the brake and creeps in the selected direction](test/dynamics.test.ts)
19. [Interrupts torque on a shift, drops rpm and decelerates on overrun](test/dynamics.test.ts)
20. [Transfers load forward and needs more stopping distance on wet asphalt](test/dynamics.test.ts)

## Vehicle control and weather

21. [Drives north and turns right to the east](test/car.test.ts)
22. [Brakes to a stop and does not roll back](test/car.test.ts)
23. [Drives backwards in reverse gear](test/car.test.ts)
24. [Steers less at high speed](test/car.test.ts)
25. [Stops at a house](test/car.test.ts)
26. [Needs a longer way to stop](test/weather.test.ts)
27. [ABS works for a full brake, not for a normal one, and is off when the car stands](test/weather.test.ts)
28. [The car can still be steered while ABS works, but less than on a dry road](test/weather.test.ts)
29. [The car speeds up less](test/weather.test.ts)
30. [Passes in rain, fog and in the dark](test/weather.test.ts)

## Roundabout entry, circulation and exit

31. [Leads around the island against the clock, on the road and without edges](test/roundabout.test.ts)
32. [Has a yield sign for everybody and an island that is no road](test/roundabout.test.ts)
33. [Counts only exits into which one may drive](test/roundabout.test.ts)
34. [Has nothing to say about a correct way to each exit](test/roundabout.test.ts)
35. [Finds a signal on the way in, a missing one, and one that comes before another exit](test/roundabout.test.ts)
36. [Wants the look over the right shoulder just before leaving](test/roundabout.test.ts)
37. [Explains the faults with words about roundabouts, and marks the places in the ring](test/roundabout.test.ts)
38. [Sees who drives around the island with the clock](test/roundabout.test.ts)
39. [Drives for minutes without a crash or a jam, with several cars in a ring](test/roundaboutTraffic.test.ts)
40. [Signals to the right before it leaves the ring, and never on the way in](test/roundaboutTraffic.test.ts)

## Right of way and traffic controls

41. [Keeps STOP and give way on their own incoming roads and replaces an incorrect road rank](test/roadRules.test.ts)
42. [Ignores a sign facing out, a sign off the road and a sign at the junction itself](test/roadRules.test.ts)
43. [Does not guess which junction an undirected sign between close intersections belongs to](test/roadRules.test.ts)
44. [Ignores restricted and conditional lane arrangements](test/roadRules.test.ts)
45. [Uses the direction of a reversed one-way street and leaves a working signal in charge](test/roadRules.test.ts)
46. [Gives a mapped priority road precedence over the rank estimate](test/roadRules.test.ts)
47. [Uses left-to-right travel order in both directions, including shared lanes](test/roadRules.test.ts)
48. [Keeps two parallel turning lanes separate](test/roadRules.test.ts)
49. [Falls back as a unit for missing lanes, omitted exits, unsupported values or prohibited turns](test/roadRules.test.ts)
50. [Counts a red light exactly where one is drawn, with a stop line](test/trafficLights.test.ts)

## Speed and lane choices

51. [Knows zones, implied limits and both directions](test/speedLimits.test.ts)
52. [Gives short stretches to their longer neighbour](test/speedLimits.test.ts)
53. [Keeps a change on the way, and lets the longer part of a joined street decide otherwise](test/speedLimits.test.ts)
54. [Begins and ends a zone at its edge](test/speedLimits.test.ts)
55. [Has round signs where the data knows no zone](test/speedLimits.test.ts)
56. [Right lane: straight on and right, left lane: straight on and left](test/lanes.test.ts)
57. [A lane that ends behind the junction is only for turning](test/lanes.test.ts)
58. [One turns from the right lane into the right one and from the left lane into the left one](test/lanes.test.ts)
59. [Gives every exit at least one lane](test/lanes.test.ts)
60. [Driving between the lanes is a fault, staying in one is not](test/lanes.test.ts)

## Driver observation

61. [Before the turn is right](test/observation.test.ts)
62. [Never](test/observation.test.ts)
63. [Long before](test/observation.test.ts)
64. [Only while turning](test/observation.test.ts)
65. [Is judged apart from the shoulder check](test/observation.test.ts)
66. [Asks for headlights in the dark, rain and fog](test/observation.test.ts)
67. [Asks for wipers in rain and only there](test/observation.test.ts)
68. [Keeps the glass clear of its mounts and matches the lens to the aperture](test/mirrors.test.ts)
69. [Shows the corresponding adjacent lane in each side mirror](test/mirrors.test.ts)
70. [Keeps refreshing mirrors at 30 fps regardless of which frames are late](test/mirrors.test.ts)

## Cyclists and pedestrians

71. [Ride in the middle of the cycle lane on every kind of road](test/cycleTraffic.test.ts)
72. [Ride at the right side of the lane where there is none, also beside a track](test/cycleTraffic.test.ts)
73. [Are no place for parking, but for the other exercises](test/cycleTraffic.test.ts)
74. [Are not blocked by rows of parked cars](test/cycleTraffic.test.ts)
75. [Belong to an area of the result](test/cycleTraffic.test.ts)
76. [Are found by cars in both directions](test/pedestrians.test.ts)
77. [Cross the road, and only on a zebra](test/pedestrians.test.ts)
78. [Not stopping is a serious fault](test/pedestrians.test.ts)
79. [Nobody can stop at once: no fault](test/pedestrians.test.ts)
80. [Are never hit by the other cars, and nothing jams](test/pedestrians.test.ts)

## Obstacles and other vehicles

81. [Are the same for the same seed, stand on one side only, and never at a zebra crossing](test/hazards.test.ts)
82. [Lets cars from both sides pass one after the other](test/hazards.test.ts)
83. [Has cyclists, buses and trams in the city, and nobody drives into anybody](test/hazards.test.ts)
84. [Keeps tram movements on mapped tracks and stops clear of junctions](test/hazards.test.ts)
85. [Sends an ambulance from behind that passes whoever makes way, and blames whoever does not](test/hazards.test.ts)
86. [Cross only when cars can still stop, and cars stop for them](test/hazards.test.ts)
87. [Needs 1.5 metres beside a cyclist](test/hazards.test.ts)
88. [Lets the driver use the left side around an obstacle, but not in front of oncoming cars](test/hazards.test.ts)
89. [Knows where everybody starts](test/hazards.test.ts)
90. [Passes a careful driver in traffic](test/trafficCareful.test.ts)

## Route guidance and assessment

91. [Goes only where cars may go, in both towns](test/routing.test.ts)
92. [Starts at the exact place, in the right lane and direction](test/routing.test.ts)
93. [Contains everything that was asked for, out-of-town roads too](test/routing.test.ts)
94. [Says what the practice town does not have](test/routing.test.ts)
95. [Never awards a pass for ending a drive manually](test/examValidation.test.ts)
96. [Fails when the minor faults weigh more than five, and the same fault counts more from the third time on](test/examValidation.test.ts)
97. [Requires a separate continuous second of serious speeding](test/examValidation.test.ts)
98. [Rejects the lane centre, a crooked stop, a zebra, a junction and the pavement](test/examValidation.test.ts)
99. [Rejects stale preparations and observations made after stopping](test/examValidation.test.ts)
100. [Requires 1.5 continuous seconds at the edge, excluding traffic waits](test/examValidation.test.ts)
