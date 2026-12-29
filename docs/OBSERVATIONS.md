# Frankfurt observations

The December 2026 import uses the [source credits and terms](../public/maps/LICENSE.txt). These layers supplement the simplified road model. No location has been field verified.

* **Trees.** 160,010 municipal IDs in mapped 400 m cells. Tree height and crown diameter are metres, trunk diameter is centimetres. Nulls use model defaults. Coordinates come from EPSG:25832. A nearby OSM point within 3 m in the same square is treated as a possible duplicate. Tile boundaries may retain duplicates. Road, cycleway and building conflicts can suppress trees. Three visual families approximate species. The CSV supplies no individual measurement date.
* **Traffic.** 407 of 530 municipal sections match 438 simulated roads by name, alignment and midpoint within 23 m. These associations are estimated. Counts apply a bounded factor of 0.65–1.45 to nearby demand and road selection. Direction, hour, day and queues remain simulated. Unmatched roads use the existing model.
* **Risk map.** 2,521 injury crashes involving a passenger car were assigned to the 320 displayed junctions. Records from 2021–2025 go to the nearest eligible junction within 35 m, with a five-report display threshold. Nearby parallel roads can confound assignment. Training approaches are suggestions. The source does not establish fault or specific vehicle paths. No probability is computed because counts are sparse and periods differ.
* **Ground.** 29 infrared masks, 2.5 m cells. High vegetation index becomes green. Bright neutral cells with low absolute index become likely hard surface. Uncertain pixels are transparent. Existing mapped parks, forests and water take precedence. Shadows, roofs and canopies can obscure the ground. This is a conservative classification with an unknown class, not calibrated confidence.

## Refreshing the extracts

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
