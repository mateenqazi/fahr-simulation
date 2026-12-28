# Phase 2: improvements 21 to 50

The app runs in a browser with three.js. This page says what is there, what comes next, and which data it needs.
**Mapped** means taken from a source, **estimated** means derived by a rule, **invented** means made up. Mapped data was not checked on site.

**The audit of all 50 points, with evidence and what is open, is in [docs/VERIFICATION.md](docs/VERIFICATION.md).** Where a line below says something else, that page is newer.

## Data sources

| Source | Provider and terms | Use here | State |
|---|---|---|---|
| OpenStreetMap (Overpass) | OSM contributors, ODbL 1.0, attribution and share-alike | streets, buildings, addresses, shops, stops, surfaces, parking, tracks | in use; extracts of 25 and 27 December 2026 |
| Hessen INSPIRE 3D buildings, LoD2 | HVBG, Datenlizenz Deutschland Zero 2.0 | heights and roofs near the starts | in use for 8,360 buildings |
| Hessen DGM1, 1 m terrain grid | HVBG, Datenlizenz Deutschland Zero 2.0 (product sheet of 04/2026) | hills, bridges, ramps (11, 27) | `tools/dgm.py` is ready; no data downloaded |
| Hessen DOP20 aerial pictures | HVBG, Datenlizenz Deutschland Zero 2.0 | checking roofs, markings, trees (43, 50) | not used |
| Frankfurt tree register | City of Frankfurt, open data portal; Datenlizenz Deutschland Namensnennung 2.0, credit "Stadt Frankfurt a.M., Grünflächenamt"; to be kept in its own file, not merged with OSM trees | species, size and place of each tree (43) | not used |
| RMV timetable API | RMV; needs a key, asks for its logo and name, gives no rights to the timetable data itself | lines and departures (39, 41) | not used: the terms do not allow a copy in this repository |
| GTFS for Germany | DELFI e.V., CC BY, registration needed; gtfs.de offers the same data under CC BY 4.0, whose licence link should be checked once more. Whether all Frankfurt lines are complete was not checked | timetable without a key (37, 39, 41) | not used |
| Roadworks of the region FrankfurtRheinMain (ivm) | Mobilithek; free use according to the catalogue, read only as a search result. A record of 2023 names only Friedrichsdorf and Wiesbaden, so Frankfurt is doubtful | roadworks (36) | not used |
| Open-Meteo | CC BY 4.0; the free service only for non-commercial use | current weather, only when switched on | in use |
| Mapillary and other street pictures | CC BY-SA and own terms | comparison (50), facades (24) | not used |

Nothing is downloaded without the owner's consent. Where two sources disagree, survey data comes before OpenStreetMap, and both before an estimate.

## Order of work

1. **Data that is already here** (this branch): addresses, surfaces, parking, use of buildings, vehicles, sounds, demand.
2. **Own signals, crossings with lights, refuges, bus lanes** from the existing OSM extract (30, 31, 32, 34, 37): done as far as the table says. Open: U-Bahn trains and level crossings (40).
3. **Terrain**, because bridges, the river banks and underpasses depend on it (11, 26, 27).
4. **Trees** after the owner agrees to the download, **roadworks** when a source for Frankfurt is found (36, 43).
5. **Timetables** after the owner agrees to the download of the national GTFS data (39, 41).
6. **Comparison with real pictures** along the six areas of the request (50).

## Status

| No. | Improvement | State | What is there, and what is missing |
|---|---|---|---|
| 21 | Skyline | partly | Real positions; own shapes for the best-known towers; FOUR and some others only as plain towers; not compared with photographs |
| 22 | District architecture | done, estimated | Use and district of 99.7% of the buildings; time of building estimated (`core/town/houses.ts`) |
| 23 | Addresses and entrances | done | 88,339 addresses, search, house numbers; entrances are not mapped, doors are placed by rule |
| 24 | Facades | partly | Four looks by estimated time; floors where tagged; no photographs or facade models used |
| 25 | Shops | partly | 7,684 real shops with names; no outdoor seating, loading zones or opening hours |
| 26 | River Main | partly | Real outline and moving water; flat banks, no ships |
| 27 | Bridges and tunnels | open | Everything is flat; needs terrain first |
| 28 | Landmarks | partly | 15 own models; Messe only with the Festhalle; University of Applied Sciences, Eiserner Steg and Deutsche Bank Park are missing |
| 29 | Road surface | done | Mapped surface for 8,324 of 8,604 roads; grip and sound estimated |
| 30 | Junction geometry | partly | Real places and 26 roundabouts; simplified lanes; 70 mapped traffic islands (not drawn where a tram or a bus needs the space); bus lanes on 10 mapped directions with line, word and sign 245, 29 more have no room on the simplified road |
| 31 | Traffic lights | partly | Real junctions with one simple estimated program; lights for people at mapped crossings, tram signals at 101 junctions, estimated cycle signals at 499; no tram priority |
| 32 | Cycling | partly | Lanes, tracks and stands; estimated cycle signals and 5 mapped green arrows; no hand signs or protected lanes |
| 33 | Parking | done, partly mapped | 6,424 road sides fully known; meters, garages and time limits are missing |
| 34 | Pedestrian infrastructure | partly | Zebra crossings; 1,307 mapped crossings with lights at junctions, 177 with lights and 68 without along roads; islands, tactile plates; light programs estimated; pavements of one width, lowered kerbs not drawn |
| 35 | Restriction zones | open | No environmental zone; closed and pedestrian streets cannot be driven |
| 36 | Roadworks | partly | Invented roadworks from a seed; no real ones |
| 37 | Tram network | partly | Real tracks and stops, trams on matched streets with their own signals; no switches, turning trams or priority |
| 38 | Public transport vehicles | partly | Generic bus and tram; not modelled on VGF vehicles |
| 39 | Buses | partly | Buses stop at real stops, signal and use real bus lanes; no real lines |
| 40 | Surface U-Bahn | partly | Tracks and entrances are drawn; no trains or level crossings |
| 41 | Timetables | open | The national GTFS data has clear terms (CC BY); not downloaded, completeness for Frankfurt not checked |
| 42 | Cars and trams | partly | Priority at lights and junctions; no rule for people who board at the road |
| 43 | Trees | partly | 19,744 mapped trees; species and size mostly unknown |
| 44 | Name and direction signs | partly | Real street names; no yellow or blue direction signs |
| 45 | Street furniture | partly | Mapped places, own simple models; not measured in Frankfurt |
| 46 | Vehicles | done, estimated | Made-up German plates, taxis, colours, vans; no motorcycles |
| 47 | Sounds by district | done, not listened to | Birds, hum, trams, water, bells, planes; only their levels were measured |
| 48 | Traffic by place and time | done, estimated | From roads, shops, towers and stations; no traffic counts |
| 49 | Seasons and weather | partly | Seasonal leaves and optional live weather; snow looks like rain, no slow changes |
| 50 | Comparison mode | partly | Tools for control points and camera pairs; no reference pictures, no heat map |

## Measured on 28 December 2026

On an Apple M1 at 1280 x 720 with automatic quality, standing still: Berger Straße 18.6 ms for a picture, Spohrstraße 17.9 ms, Riedbergallee 16.6 ms (median). With crossings, islands, bus lanes and signals, on battery, Kurt-Schumacher-Straße: 33.3 ms, the same as the version before this branch at the same moment; preparing the picture took 12.3 ms instead of 10.1 ms.
The menu was there after 9.6 seconds. These are single measurements, not a guarantee. No position was compared with a survey for this phase.
