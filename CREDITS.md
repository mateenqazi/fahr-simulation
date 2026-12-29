# Credits

## 3D models

All from [tevy.dev](https://tevy.dev), licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain),
version 1, downloaded on 24 December 2026. All 23 GLB files match the SHA-256 checksums in the original model pages.

| In the game | Original |
|---|---|
| `public/models/cars/hatchback-*.glb` | [Five-Door Hatchback](https://tevy.dev/models/hatchback) |
| `public/models/cars/sedan-*.glb` | [Family Sedan](https://tevy.dev/models/family-sedan), without its finest level |
| `public/models/cars/estate-*.glb` | [Family Estate Car](https://tevy.dev/models/estate-car) |
| `public/models/cars/suv-*.glb` | [Mid-Size SUV](https://tevy.dev/models/suv) |
| `public/models/cars/van-*.glb` | [High-Roof Delivery Van](https://tevy.dev/models/delivery-van) |
| `public/models/people/casual-walker-*.glb` | [Casual Walker](https://tevy.dev/models/casual-walker) |
| `public/models/people/hiker-*.glb` | [Hiker](https://tevy.dev/models/hiker) |
| `public/models/people/dog-walker-*.glb` | [Dog Walker](https://tevy.dev/models/dog-walker) |

The files are unchanged. The game gives the cars other paint and turn signals, and the people other clothes, while it runs.
The suffix counts detail levels starting at 0. For the sedan, local levels 0 and 1 correspond to source levels 1 and 2.

## Frankfurt map

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The extracts were obtained through
Overpass on 25 December 2026 (streets, road tags, bus lanes, crossings with lights, addresses) and 27 December 2026
(street details, shops and uses in `details.json` and `life.json`). The derived Frankfurt database in [public/maps/frankfurt](public/maps/frankfurt)
is distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

The [importer](tools/importCity.mjs) converts coordinates, simplifies roads and intersections, derives starting
positions and groups scenery into squares. See the [map notice](public/maps/LICENSE.txt) for the file format.
The **Credits and licenses** page offers the complete database for the running release as a gzip-compressed JSON file.

## Hills

The ground around the Nibelungenplatz comes from the digital terrain model DGM1 of the Hessische Verwaltung für Bodenmanagement
und Geoinformation, under [Datenlizenz Deutschland – Zero – Version 2.0](https://www.govdata.de/dl-de/zero-2-0). It was taken
on 29 December 2026 from the [coverage service](https://inspire-hessen.de/raster/dgm1/ows?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCapabilities)
of the state, averaged, and faded out towards the flat rest of the city.

## Building heights and roofs

The [Hessen INSPIRE 3D building survey, LoD2](https://www.geoportal.hessen.de/mapbender/php/mod_inspireDownloadFeed.php?id=06184092-4b18-48e5-aa23-fb3a3ef572f7&type=SERVICE&generateFrom=wfs&wfsid=831)
is provided by the Hessisches Landesamt für Bodenmanagement und Geoinformation under
[Datenlizenz Deutschland – Zero – Version 2.0](https://www.govdata.de/dl-de/zero-2-0).
The 25 December 2026 import derives total heights and roof rises from selected 3D surfaces. It matches
them to OpenStreetMap footprints near district starts and in central Frankfurt. The combined Frankfurt
map database remains under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

The simulator generates the facade, glass, roof and shop textures, vegetation and simplified landmark
crowns locally. Business names, transport stops, street furniture and tram platform details come from OpenStreetMap (27 December 2026). Sign designs, generic shop fronts and shelter models are illustrative and use no business logos. No third-party imagery or proprietary 3D tiles are included.

## Sound

The simulator synthesizes engine, rain, signal, door and bus motor sounds with Web Audio, also the voices of people at stops. Spoken instructions use the browser’s
speech synthesis API and an available system voice.

The music of the loading page and the menu, `public/audio/frankfurt.m4a`, was composed for this project. `tools/music.mjs`
calculates every sound of it, without samples or other recordings.

The origin and the licence of the entry sound `public/audio/entry.wav` are not documented yet. The owner of the project has to
supply them.

## Live weather

[Open-Meteo](https://open-meteo.com/), data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), only when the
player switches it on. The free service is for non-commercial use.

## Head tracking

`public/models/face/face_landmarker.task` is the [Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) model of Google (float16, version 1), under
[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). It was downloaded unchanged on 29 December 2026 from
`https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`: 3,758,596 bytes,
SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`. It is loaded only when a player switches the camera on.

## Software distributed with the site

| Component | License and notices |
|---|---|
| [three.js](https://threejs.org/) | [MIT](public/licenses/three.txt) |
| [Earcut 3.0.2](https://github.com/mapbox/earcut/tree/v3.0.2) via three.js | [ISC](public/licenses/earcut.txt) |
| [meshoptimizer decoder](https://github.com/zeux/meshoptimizer/tree/v1.3) via three.js | [MIT](public/licenses/meshoptimizer.txt) |
| [Basis Universal](https://github.com/BinomialLLC/basis_universal) transcoder in `public/basis` via three.js | [Apache 2.0](public/licenses/Apache-2.0.txt) and [NOTICE](public/licenses/basis-NOTICE.txt) |
| [ktx-parse](https://github.com/donmccurdy/ktx-parse) via the KTX2 loader | [MIT](public/licenses/ktx-parse.txt) |
| [zstddec](https://github.com/donmccurdy/zstddec) and Zstandard via the KTX2 loader | [MIT and BSD](public/licenses/zstddec.txt) |
| [MediaPipe Tasks Vision 1.5.0](https://www.npmjs.com/package/@mediapipe/tasks-vision), **changed**: the sending of usage statistics to Google is taken out (`tools/quietVision.mjs`) | [Apache 2.0](public/licenses/Apache-2.0.txt); its notices are published as `licenses/mediapipe-NOTICE.txt` |
| [Vite](https://vite.dev/) runtime helpers | [MIT](public/licenses/vite.txt) |

These notices apply to their respective components. When updating dependencies or replacing models, check the
upstream notices and the links on the [credits page](public/credits.html).

## Frankfurt tram corridors and markets

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under ODbL 1.0. The source snapshot dates to 26 December 2026. The derived track, stop and marketplace data are in `src/core/town/transport.json`. The roundabouts use the street extract processed by `tools/importCity.mjs`.

To reproduce the transport overlay, save these two Overpass queries as separate JSON results. They cover the Frankfurt area including parts of neighbouring municipalities.

```overpass
[out:json][timeout:25];
way["railway"="tram"](50.04,8.5,50.2,8.8);
out geom;
```

```overpass
[out:json][timeout:25];
(nwr["amenity"="marketplace"](50.04,8.5,50.2,8.8);
 node["railway"="tram_stop"](50.04,8.5,50.2,8.8););
out center;
```

Run `node tools/transport.mjs rails.json locations.json` after rebuilding the street network. Road identifiers depend on import order. The matcher samples every six metres and requires at least 78% of road samples to be within ten metres of similarly aligned track. A stop candidate must be within twelve metres of a sample. Updated extracts may change the counts.

[CARLA ScenarioRunner](https://github.com/carla-simulator/scenario_runner) informed the structure of the project verification checklist. No CARLA assets or source code are bundled.

## Street ambience

The 20-second stereo loop in `public/audio/street.flac` was generated with OpenAI Sound, then crossfaded and level-adjusted for playback in the simulator. The simulator synthesizes nearby tyre noise and impact sounds in Web Audio.
