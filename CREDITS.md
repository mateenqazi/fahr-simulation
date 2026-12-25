# Credits

## 3D models

All from [tevy.dev](https://tevy.dev), licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain),
version 1, downloaded on 24 December 2026 and checked against the published checksums. CC0 asks for no credit; this list
is here so that everybody can find the originals.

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
The number at the end of a name is the level of detail; 0 is the finest.

## Map

`data/frankfurt-osm.json` and `src/core/town/frankfurt.json` (made from it) contain data from
[OpenStreetMap](https://www.openstreetmap.org), © OpenStreetMap contributors, licence
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), downloaded through overpass-api.de on 25 December 2026. The
licence asks that this credit stays visible in the game, and that changed versions of the data stay under the same licence.

## Code

- [three.js](https://threejs.org), MIT
- [Basis Universal](https://github.com/BinomialLLC/basis_universal) transcoder in `public/basis`, copied from three.js, Apache 2.0
