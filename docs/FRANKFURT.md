# Frankfurt map data and rendering

The simulator uses Three.js with WebGPU or WebGL. The lighting, road wear, foliage, signs, vehicle response and traffic are approximations. No point, object or metric gets surveyed status from the renderer.

## Driving

Select Free drive, open Settings → Traffic and enable Frankfurt sunlight for the solar direction and seasonal foliage at session start. The optional weather control requests Frankfurt city centre from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It sends no player coordinates. Wait for the weather readout before starting. Manual choices apply on failure. The snapshot changes clouds, fog, wind and tyre grip. Snow uses rain graphics with lower grip. These options leave scripted exams alone.

## Observation data

The December 2026 import uses the [source credits and terms](../public/maps/LICENSE.txt). These layers supplement the simplified road model. No location has been field verified.

* **Trees.** 160,010 municipal IDs in mapped 400 m cells. Tree height and crown diameter are metres, trunk diameter is centimetres. Nulls use model defaults. Coordinates come from EPSG:25832. A nearby OSM point within 3 m in the same square is treated as a possible duplicate. Tile boundaries may retain duplicates. Road, cycleway and building conflicts can suppress trees. Three visual families approximate species. The CSV supplies no individual measurement date.
* **Traffic.** 407 of 530 municipal sections match 438 simulated roads by name, alignment and midpoint within 23 m. These associations are estimated. Counts apply a bounded factor of 0.65–1.45 to nearby demand and road selection. Direction, hour, day and queues remain simulated. Unmatched roads use the existing model.
* **Risk map.** 2,521 injury crashes involving a passenger car were assigned to the 320 displayed junctions. Records from 2021–2025 go to the nearest eligible junction within 35 m, with a five-report display threshold. Nearby parallel roads can confound assignment. Training approaches are suggestions. The source does not establish fault or specific vehicle paths. No probability is computed because counts are sparse and periods differ.
* **Ground.** 29 infrared masks, 2.5 m cells. High vegetation index becomes green. Bright neutral cells with low absolute index become likely hard surface. Uncertain pixels are transparent. Existing mapped parks, forests and water take precedence. Shadows, roofs and canopies can obscure the ground. This is a conservative classification with an unknown class, not calibrated confidence.

### Refreshing the extracts

Run from the repository root with Python 3, pyproj, NumPy, Pillow, SciPy and curl. Live sources may change. Use a fresh cache when updating imagery.

```sh
export FRANKFURT_CACHE="$(mktemp -d)"
curl -fLsS 'https://offenedaten.frankfurt.de/dcat/dataset/de-he-frankfurtam-baumkataster_op/content.csv' -o "$FRANKFURT_CACHE/trees.csv"
curl -fLsS 'https://geowebdienste.frankfurt.de/Verkehrsmengen?service=WFS&version=2.0.0&request=GetFeature&typeNames=opendata_zaehlstellen:zs_kfz24&outputFormat=application/json' -o "$FRANKFURT_CACHE/traffic"
for y in 2021 2022 2023 2024 2025
do
  curl -fLsS "https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/Unfallorte${y}_EPSG25832_CSV.zip" -o "$FRANKFURT_CACHE/$y.zip"
done
python3 tools/observations/trees.py
python3 tools/observations/traffic.py
python3 tools/observations/crashes.py
python3 tools/observations/aerial.py
npm test -- test/observations.test.ts
```

Review changed totals and obsolete tiles before publishing. The browser only requests local assets. Aerial masks and tree tiles stream as the driver moves.

## Data preparation

Run commands from the repository root. Keep source imagery and rasters outside public unless their redistribution terms have been checked. The tools require Python 3 and the packages indicated below. See [data credits](../CREDITS.md).

- `uv run --with pyproj python tools/citygml.py survey.gml > buildings.ndjson` extracts inline LoD2 XYZ polygon rings with EPSG:25832 horizontal coordinates. It does not resolve external references, infer facade details or replace the live meshes.
- `python3 tools/opendrive.py frankfurt.xodr` exports east/north metres relative to the map origin. Widths and counts use simulator assumptions. The result lacks junction connectivity, surveyed lane boundaries and full traffic semantics. It is unsuitable for navigation.
- `uv run --with pyproj --with rasterio python tools/dgm.py tile.tif 17 42 > profiles.json` samples example road IDs from a 1 m EPSG:25832 terrain raster. Substitute road indices reviewed for coverage and grade separation. Ground elevation cannot determine bridge decks or tunnels. For local testing put the output in public/maps/frankfurt and append `?terrain` to the URL. This affects player gravity in free drive only. Roads and terrain meshes stay at their existing elevations. No profiles ship with this build.
- The horizontal conversion uses ETRS89 geographic coordinates then the existing east/south local projection at 50.1185 N, 8.663 E. One unit represents one metre locally. Projection distortion and source uncertainty remain.

## Hessen screening report

The [district sample](../tools/frankfurt-districts.jsonl) covers 200 m squares around the starting junction of each district. The [origin sample](../tools/frankfurt-sample.json) covers a 360 m square. To refresh them, run `python3 -B tools/check_buildings.py --districts` and `python3 -B tools/check_buildings.py 0 0 180`. Both read the [Hessen INSPIRE LoD2 service](../CREDITS.md#building-heights-and-roofs). Capture date was 28 December 2026 in Frankfurt.

The screening uses the existing survey parser and local map footprints. A candidate needs at least 75% bounding-box intersection over union and a unique pairing in the sample. The report ranks estimated discrepancies using the larger of horizontal box-centre separation and absolute model height difference. Positive height deltas mean the simulation is taller. The map already uses some data from this source, so agreement is not independent validation. Unresolved records include split buildings, footprint differences and buildings outside the map. They cannot be counted as confirmed missing. District windows may overlap. No accuracy percentage is inferred.

## Measuring discrepancies

Run `uv run --with pyproj --with pillow python tools/validate_twin.py controls.json > report.json`. Provide independently identified points, including samples along roads, building corners and sign posts. All IDs must correspond across lists. The following example is synthetic and intentionally skipped.

```json
{
  "reference": [{"id":"A","kind":"sign","sign":"206","status":"estimated","source":"example","easting":475908,"northing":5551861,"height":100}],
  "simulation": [{"id":"A","kind":"sign","sign":"205","x":0,"z":0,"height":99,"source":"approximate"}],
  "cameras": []
}
```

Only assign reference status `surveyed` after independently confirming the source and measurement. Horizontal positions use EPSG:25832, heights use metres in a shared vertical datum. Missing objects and classification errors appear separately from distances sorted largest first. No controls means unassessed.

Each camera pair has reference and simulation objects with file paths relative to the manifest, xyz arrays in easting, northing, height order, and yaw, pitch, roll, fov in degrees using matching conventions. Reference status and source follow the same rules as points. The tool rejects camera differences over 25 cm or 0.5 degrees and unequal resolutions. Mean RGB error is sensitive to weather and exposure. It cannot certify geometric accuracy. No real photo pairs were available for this release.

Run `uv run --with pyproj --with rasterio --with pillow python -B tools/test_twin.py` for synthetic checks. Run `npm test` for the simulator and `PAGES_BUILD=1 npm run build` for the GitHub project site at /fahr-simulation/. Publish only dist contents and a .nojekyll marker.

## Rendering limits

The browser renderer has no Lumen, Nanite, Virtual Shadow Maps, hardware ray-traced reflections or TSR. *Settings → Picture → Graphics → Very high* adds the nearest browser equivalents (`src/render/realism.ts`, WebGPU only): bounced light and contact shade (SSGI, 9 m) and reflections in puddles and glass (SSR, 25 m). Both are calculated from the visible picture, so what is outside of it neither lights nor is reflected. On an Apple M1 at 1280 × 720 a picture then took about 33 ms instead of about 18 to 27 ms in a rough measurement, so the automatic mode never chooses it. The current build also uses environment lighting, streamed tiles, PCF shadows and existing mirrors. It has no measured 60 FPS guarantee, calibrated driving-school vehicle, complete German road audit, continuous weather transitions or independent citywide accuracy certification. The terrain, CityGML and camera workflows need source data and validation before any citywide claims.

## Road crossings at different heights

Eight reviewed through crossings have separate drivable surfaces. They are at Elly-Beinhorn-Straße,
Guerickestraße, Ludwig-Landmann-Straße, two Rosa-Luxemburg-Straße ramps, Maybachbrücke,
Friedberger Landstraße and Emser Brücke. At Emser Brücke the lower road carries more traffic.
The map's priority classification does not determine the upper road.

Decks rise 5.6 m above the local terrain at the centre, with a 0.45 m slab. These are simulation
dimensions. The ramps fit between existing junctions and can be steeper than the actual streets.
The renderer, vehicle pitch, gravity and collision checks use the same height profile. Direction
and distance to each centre line distinguish overlapping roads. Foot traffic remains at ground level.

The 14 entries marked `isOpen` in the level inventory retain their connections and yield behaviour.
Removing these connections would cut off routes until the connecting ramps are mapped.
This model does not provide surveyed clearance data or citywide elevation coverage.

## Practice around Frankfurt-Rebstock

Training → Places offers Am Römerhof, Schmidtstraße and Emdener Straße. The distance shown is
the straight-line distance from Am Römerhof 15 in the bundled address index, rounded to 10 m.
A [theory test directory](https://learn-to-drive.com/de/pruefungsstelle/frankfurt-rebstock/)
lists number 15. [TÜV Hessen](https://www.tuev-hessen.de/287/standort/tuev-hessen-service-center-frankfurt-rebstock/)
lists its neighbouring vehicle service centre at 15a. Neither establishes a practical test departure point.

For an appointment, use the [meeting point arranged with your driving school](https://www.tuev-hessen.de/32/fahrerlaubnis).
Enter the Frankfurt street and house number to practise nearby. Lookup uses the local map.
The simulator requires an exact house number and a suitable lane on that street within 130 m.
All three modes use simulated starts and generated routes. No official routes are supplied.
