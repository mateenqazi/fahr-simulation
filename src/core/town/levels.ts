import type { Arrival, Link, Network } from './network';

/**
 * Places where one street passes over another one on a bridge. The land of the game is flat, so both meet in one node there, but
 * they have nothing to do with each other: one only goes straight on. Checked by hand on 28 December 2026 with the OpenStreetMap
 * extract of 25 December 2026: `osm` names the way with the tag `bridge` or `tunnel` that separates them, and no way connects
 * them closer than 200 metres. The numbers of nodes and roads belong to public/maps/frankfurt/streets.json.
 */
export interface LevelPlace {
  node: number;
  /** Where the node must be. With another map, the numbers mean something else, and the place is ignored. */
  at: readonly [x: number, z: number];
  /** The roads of the larger street and those of the other one, which lets the larger one pass (see `mustGiveWay` in core/traffic/priority.ts) */
  large: readonly number[];
  small: readonly number[];
  osm: string;
  /** The turns stay possible, although they are not real: the simplified map has no other way to or from one of these streets. */
  isOpen?: true;
}

export const LEVELS: readonly LevelPlace[] = [
  { node: 11, at: [-5210, 9671], large: [7349, 7560], small: [5195, 5196], osm: 'Elly-Beinhorn-Straße, bridge 942633311, over Am Luftbrückendenkmal', isOpen: true },
  { node: 15, at: [-7060, 7549], large: [7562, 7563], small: [5198, 7724], osm: 'Abflugring, bridge 137735978, over Hugo-Eckener-Ring', isOpen: true },
  { node: 16, at: [-7107, 7404], large: [5198, 8177], small: [5197], osm: 'ramp to the airport, bridge 191990611, over 236522921', isOpen: true },
  { node: 23, at: [-5046, 9271], large: [7559, 7565], small: [5200, 5209], osm: 'Elly-Beinhorn-Straße, bridge 942633307, over Am Luftbrückendenkmal' },
  { node: 289, at: [-8570, 2490], large: [5234, 7539], small: [6875], osm: 'Leunabrücke, bridge 370532887, over Schützenbleiche', isOpen: true },
  { node: 1780, at: [164, 1805], large: [7780, 7934, 8402], small: [5093, 5477], osm: 'Friedensbrücke, bridge 4552661, over Unter der Friedensbrücke, tunnel 1046764938', isOpen: true },
  { node: 2796, at: [-4565, -1395], large: [8341, 8343], small: [5749, 7622], osm: 'Guerickestraße, bridge 10792014, over Lorscher Straße' },
  { node: 2983, at: [-3647, -2345], large: [7511, 7520], small: [2085, 4697], osm: 'Ludwig-Landmann-Straße, bridge 543864412, over Kollwitzstraße, tunnel 4805136' },
  { node: 3366, at: [-659, -2180], large: [5860, 6490], small: [2319, 4212], osm: 'ramp of Rosa-Luxemburg-Straße, bridge 4948257, over Franz-Werfel-Straße' },
  { node: 3815, at: [-692, -4528], large: [5140, 7509], small: [4733, 4734], osm: 'Maybachbrücke, bridge 4714038, over Alt-Eschersheim' },
  { node: 3832, at: [-748, -4568], large: [4987, 5140, 7918], small: [2859, 5986], osm: 'Maybachbrücke, bridge 4714039, over Alexander-Riese-Weg', isOpen: true },
  { node: 4191, at: [1131, -3204], large: [6002, 6003], small: [6001], osm: 'Kirschwaldstraße, bridge 4796843, over Jean-Monnet-Straße', isOpen: true },
  { node: 4413, at: [3384, -3497], large: [7538, 7659], small: [6973, 7086], osm: 'Friedberger Landstraße, bridge 1106847471, over Hofhausstraße' },
  { node: 4592, at: [7769, -1930], large: [8245], small: [5074, 8358], osm: 'ramps, bridge 45379076, over Hanauer Landstraße', isOpen: true },
  { node: 4594, at: [7738, -1978], large: [5074, 8372], small: [4386, 6067], osm: 'ramps, bridge 4903459, over Kilianstädter Straße', isOpen: true },
  { node: 5041, at: [-1154, -7814], large: [6136, 7678], small: [3638, 4398], osm: 'Am Oberschlag, bridge 4919745, over 259399544', isOpen: true },
  { node: 5390, at: [-8516, 2554], large: [7539, 7571], small: [5236], osm: 'Leunabrücke, bridge 370532887, over Batterie', isOpen: true },
  { node: 5391, at: [-1384, 493], large: [5134, 7812], small: [5427, 5429], osm: 'Emser Brücke, bridge 1503404329, over Theodor-Heuss-Allee' },
  { node: 5392, at: [-1370, 1109], large: [8246, 8247, 8510], small: [8509], osm: 'Emser Brücke, bridge 4223171, over Europa-Allee', isOpen: true },
  { node: 5393, at: [-2094, -766], large: [7733, 8565], small: [4015], osm: 'Breitenbachbrücke, bridge 4823516, over An den Bangerten', isOpen: true },
  { node: 5394, at: [-622, -2187], large: [5966, 7867], small: [4212, 4222], osm: 'ramp of Rosa-Luxemburg-Straße, bridge 4948258, over Franz-Werfel-Straße' },
  { node: 6271, at: [-2173, -867], large: [8565, 8567], small: [8564, 8566], osm: 'Breitenbachbrücke, bridge 4823518, over Friedrich-Wilhelm-von-Steuben-Straße', isOpen: true },
];

/** Separates the streets of these places: no turn from one to the other, and nothing to see or to judge where one only drives on. */
export function separateLevels(network: Network, places: readonly LevelPlace[] = LEVELS) {
  for (const { node: id, at, large, small, isOpen } of places) {
    const node = network.nodes[id];
    if (!node || Math.hypot(node.x - at[0], node.z - at[1]) > 1 || node.arms.length !== large.length + small.length) continue;
    const levelOf = (link: Link): 1 | 2 => (large.includes(link.road.id) ? 1 : 2);
    if (!node.arms.every(({ out }) => large.includes(out.road.id) || small.includes(out.road.id))) continue;
    for (const { in: link } of node.arms) {
      link.arrival.level = levelOf(link);
      for (const { out } of node.arms)
        if (!isOpen && levelOf(out) !== levelOf(link)) (link.forbidden ??= new Set()).add(out);
      const onlyGoesOn = (link.arrival.level === 1 ? large : small).length < 3;
      if (onlyGoesOn) Object.assign(link.arrival, { control: 'bend', light: null, turnLanes: undefined });
    }
  }
}

/** Do these two come together only because the land is flat? Cars then keep apart by a silent rule that no examiner asks for: the smaller street waits, and everybody waits for the learner. */
export const areApart = (a: Arrival, b: Arrival) => a.node === b.node && !!a.level && !!b.level && a.level !== b.level;
