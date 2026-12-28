# The simulator compared with OpenStreetMap

**OpenStreetMap is the reference here, not reality.** What nobody has mapped cannot be missed, and what is mapped wrongly counts as right.
No place was compared with a survey, a photograph or the street. Extracts of 2026-12-25 and 2026-12-27. Trees and street furniture are those that are drawn.

| Category | Unit | Expected | Right | Joined | Misplaced | Wrong | Missing | Duplicate | Without source | Median distance | Squares: checked / partly / estimated |
|---|---|---|---|---|---|---|---|---|---|---|---|
| roads | m | 1,395,712 | 997,235 (71.4%) | 250,620 | 39,384 | 42,806 | 65,667 (4.7%) | 0 | 1,592 | 0.64 m | 412 / 728 / 0 |
| lanes | m | 713,468 | 582,870 (81.7%) | 0 | 0 | 130,598 | 0 (0.0%) | 0 | 1,301,183 | – | 428 / 403 / 264 |
| speed limits | m | 1,847,795 | 1,833,584 (99.2%) | 0 | 0 | 14,210 | 0 (0.0%) | 0 | 166,857 | – | 1027 / 47 / 21 |
| bus lanes | m | 7,067 | 1,931 (27.3%) | 0 | 0 | 0 | 5,136 (72.7%) | 0 | 382 | – | 6 / 30 / 5 |
| signals | places | 1,422 | 688 (48.4%) | 474 | 141 | 0 | 119 (8.4%) | 0 | 60 | 12.27 m | 129 / 325 / 13 |
| crossings | places | 4,165 | 1,545 (37.1%) | 1,048 | 612 | 9 | 951 (22.8%) | 2 | 139 | 6.96 m | 87 / 515 / 26 |
| signs | signs | 179 | 72 (40.2%) | 3 | 7 | 8 | 89 (49.7%) | 0 | 821 | 7.06 m | 39 / 80 / 306 |
| buildings | outlines | 124,519 | 119,490 (96.0%) | 0 | 55 | 3,320 | 1,654 (1.3%) | 0 | 337 | 0.02 m | 1009 / 189 / 0 |
| trees | things | 19,744 | 16,573 (83.9%) | 0 | 0 | 0 | 3,171 (16.1%) | 0 | 0 | 0.04 m | 338 / 257 / 0 |
| lamps | things | 8,934 | 5,837 (65.3%) | 0 | 1,884 | 0 | 1,213 (13.6%) | 0 | 0 | 0.05 m | 113 / 216 / 0 |
| benches | things | 4,510 | 3,986 (88.4%) | 0 | 213 | 0 | 311 (6.9%) | 0 | 18 | 0.04 m | 386 / 155 / 0 |
| bins | things | 3,876 | 2,648 (68.3%) | 0 | 541 | 0 | 687 (17.7%) | 0 | 22 | 0.05 m | 252 / 263 / 0 |
| bicycle stands | things | 6,095 | 4,856 (79.7%) | 88 | 125 | 0 | 1,026 (16.8%) | 0 | 3 | 0.43 m | 255 / 246 / 0 |
| bollards | things | 2,627 | 1,794 (68.3%) | 0 | 347 | 0 | 486 (18.5%) | 0 | 0 | 0.05 m | 254 / 258 / 0 |
| shelters | things | 1,187 | 914 (77.0%) | 16 | 31 | 0 | 226 (19.0%) | 0 | 77 | 2.61 m | 308 / 189 / 1 |
| stops | things | 1,847 | 1,480 (80.1%) | 121 | 149 | 0 | 97 (5.3%) | 0 | 37 | 0.05 m | 403 / 205 / 1 |
| tram tracks | m | no source | – | – | – | – | – | – | 235,909 | – | 304 without source |

- **roads**: Streets for cars that the importer wants. Right: at most 8 m beside the original. Joined: one side of an avenue whose two sides are one street here. Wrong: another or no name.
- **lanes**: Metres of each open direction where the source has a clear number of lanes; the game knows one or two. Wrong: another number.
- **speed limits**: Metres of each open direction where the source has a number; without one, the game follows a rule. Wrong: another number (walking pace counts as 7 to 10 km/h).
- **bus lanes**: Metres of a direction with a bus lane in the source.
- **signals**: Junctions and crossings with traffic lights; 2237 points of the source, those within 25 m of each other are one place. Programs are not in the source.
- **crossings**: Marked crossings on streets of the game: zebra, with lights, or other markings ("uncontrolled" without more says only that there are some). Joined: the second half of an avenue. Wrong: another kind.
- **signs**: Only stop and give-way signs: the source has no points for other signs. Most give-way signs of the game follow from the kind of the streets.
- **buildings**: Paired by the middle of the outline and three digits of the number in the source. Right: moved at most 2 m. Wrong: the area differs by more than 20%. Heights and roofs are not compared. 34 pairs of the same outline lie on each other.
- **trees**: Compared with what is drawn. Woods and courtyards get more trees by rule, which are not counted. In the map files: 19,744 of 19,744. Without a partner: 2,533 on the road of the game, 207 no room for another reason, 431 less than 1.2 m from its kerb.
- **lamps**: Compared with what is drawn. Streets without mapped lamps get invented ones, which are not counted. In the map files: 8,934 of 8,934. Without a partner: 1,206 on the road of the game, 1 less than 1.2 m from its kerb, 6 no room for another reason.
- **benches**: Compared with what is drawn. In the map files: 4,510 of 4,510. Without a partner: 261 on the road of the game, 46 no room for another reason, 4 less than 1.2 m from its kerb.
- **bins**: Compared with what is drawn. In the map files: 3,872 of 3,876. Without a partner: 658 on the road of the game, 29 no room for another reason.
- **bicycle stands**: Compared with what is drawn. One place with stands is one thing. In the map files: 6,095 of 6,095. Without a partner: 1,043 on the road of the game, 55 no room for another reason, 16 less than 1.2 m from its kerb.
- **bollards**: Compared with what is drawn. In the map files: 2,627 of 2,627. Without a partner: 484 on the road of the game, 2 no room for another reason.
- **shelters**: Compared with what is drawn. Shelters of public transport, and stops and platforms that have one by their tags. In the map files: 985 of 1,187. Without a partner: 136 on the road of the game, 91 no room for another reason, 15 less than 1.2 m from its kerb.
- **stops**: Compared with what is drawn. Signs of bus and tram stops. Trams have one point on the rails for a sign beside them, so up to 35 m belong together. In the map files: 1,847 of 1,847. Without a partner: 184 on the road of the game, 5 less than 1.2 m from its kerb, 29 no room for another reason.
- **tram tracks**: The extracts on this computer have no railway lines, so the tracks of the game cannot be checked. Their source was asked for once and not kept.

Squares of 400 m: 415 checked against the source, 928 partly, 0 estimated, 10 no source. "Checked" means that at least 95% agree and at most 5% are double, in every category that the source has there.

## Left out on purpose

- roads: tunnel, km: 1.8; fast road without junctions, km: 79.1; private or closed, km: 28.8
- signals: not on a street of the game: 230
- crossings: not on a street of the game: 1,122; without markings: 1,613; kind unknown: 484
- signs: not on a street of the game: 248
- buildings: smaller than 12 square metres: 2,959; building=roof: 717; building=bridge: 100; building=parking: 2; building=construction: 53; building=no: 64; building=ruins: 9; underground: 2
- lamps: far from all streets, not drawn: 362
- benches: far from all streets, not drawn: 1,347; inside or below ground: 25
- bins: far from all streets, not drawn: 473; inside or below ground: 33
- bicycle stands: far from all streets, not drawn: 134; inside or below ground: 3
- bollards: far from all streets, not drawn: 142
- shelters: far from all streets, not drawn: 37; inside or below ground: 2
- stops: far from all streets, not drawn: 68

## Squares with the lowest share

| Square | Middle (latitude, longitude) | Share |
|---|---|---|
| -17_-4 | 50.1311, 8.5707 | 0% |
| -21_11 | 50.0771, 8.5483 | 0% |
| -25_0 | 50.1167, 8.5260 | 0% |
| -3_16 | 50.0592, 8.6490 | 0% |
| -3_17 | 50.0556, 8.6490 | 0% |
| -1_15 | 50.0628, 8.6602 | 16% |
| -22_11 | 50.0771, 8.5428 | 26% |
| -11_17 | 50.0556, 8.6043 | 37% |
| -13_-7 | 50.1419, 8.5931 | 40% |
| 5_-15 | 50.1706, 8.6938 | 40% |
| 14_4 | 50.1023, 8.7441 | 42% |
| -21_10 | 50.0807, 8.5483 | 45% |
