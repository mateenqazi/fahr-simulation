import { separateLevels } from './levels';
import { setAccess, withAccess, type AccessFile } from './access';
import { setBusLanes, type BusLaneFile } from './busLanes';
import { StreetDetails, type DetailFile } from './details';
import { describeHouses, type HouseFile } from './houses';
import { Fords, type FordFile } from './fords';
import { StreetLife, type LifeFile } from './life';
import { Relief, type ReliefFile } from './relief';
import { RoadTags, type RoadTagFile } from './roadTags';
import { districtName, FIRST_PLACE } from './districtNames';
import { isInside, type Architecture, type Block, type Tower } from './buildings';
import type { Point } from './geometry';
import { Network, type NodeDefinition, type RoadDefinition } from './network';
import { addressLabel, type Address } from './addresses';
import { setStreetNames, type StreetNameFile } from './streetNames';
import { withMarkingPatches } from './markingPatches';
import { startAt, startIn } from './streetStart';
import { Terrain, type TerrainFile } from './terrain';
import { Town, type Land, type Landmark, type Square } from './Town';

/** The files that tools/importCity.mjs writes */
export interface CityFiles {
  inventory?: (key: string) => Promise<import('./inventory').SurveyTree[]>;
  details?: DetailFile;
  life?: LifeFile;
  houses?: HouseFile;
  fords?: FordFile;
  roads?: RoadTagFile;
  buslanes?: BusLaneFile;
  access?: AccessFile;
  names?: StreetNameFile;
  objects?: ReliefFile;
  terrain?: TerrainFile;
  streets: {
    square: number;
    architecture?: Record<string, Record<number, Architecture>>;
    skyline?: [Tower['crown'], number, number, ...number[]][];
    squares: string[];
    districts: { name: string; from: number; to: number; along: number }[];
    junctions: NodeDefinition[];
    roads: RoadDefinition[];
    restrictions: [number, number][];
    crossings: { road: number; along: number }[];
  };
  /** Kind, border and islands; x and z one after the other, in metres */
  land: [string, ...number[][]][];
  /** Kind, name, x and z of places that people know, and 1 for a historic building */
  places?: [string, string, number, number, number?][];
  square(key: string): Promise<{ blocks: [string, number, number, ...number[]][]; trees: number[] }>;
}

const KINDS: Record<string, Block['kind']> = { o: 'old', m: 'modern', s: 'shed' };
const LANDS: Record<string, Land['kind']> = { w: 'water', f: 'forest', p: 'park' };
const pairs = (list: readonly number[], unit: number, from = 0): Point[] =>
  Array.from({ length: (list.length - from) / 2 }, (_, k) => ({ x: list[from + 2 * k] / unit, z: list[from + 2 * k + 1] / unit }));

/** A real city. Its streets are there at once; the houses load around the driver. A drive begins in the district, in a `street`, or at a `house`. */
export function createCity({ streets: mapped, land, places = [], square, inventory, details, life, houses, fords, roads, buslanes, access, names, objects, terrain }: CityFiles, district: string, street = '', house?: Address | null) {
  // What somebody has checked on a picture or in the street goes before the map.
  const { streets } = withMarkingPatches(mapped);
  const rules = access?.roads === streets.roads.length ? access : null;
  const network = new Network(streets.junctions, rules ? withAccess(streets.roads, rules) : streets.roads, streets.restrictions);
  if (rules) setAccess(rules, network.roads);
  // Before the bus lanes, the crossings and the town ask for the turns and lights
  separateLevels(network);
  // Before anybody asks which lane leads where
  if (buslanes && buslanes.roads === network.roads.length) setBusLanes(buslanes, network.roads);
  if (names && names.roads === network.roads.length) setStreetNames(names, network.roads);
  const known = new Set(streets.squares);
  const name = districtName(district);
  const begin = streets.districts.find((d) => d.name === name) ?? streets.districts.find((d) => d.name === FIRST_PLACE) ?? streets.districts[0];
  const historic = places.filter((p) => p[4] || p[0] === 'church').map(([, , x, z]) => ({ x, z }));
  const atHouse = house ? startAt(network, house, streets.crossings) : null;
  const inStreet = !atHouse && street ? startIn(network, street, network.nodes[begin.from], streets.crossings) : null;
  const town = new Town({
    name: `Frankfurt ${atHouse ? addressLabel(house!) : inStreet ? street : begin.name}`,
    credit: '© OpenStreetMap contributors',
    network,
    buildings: [],
    crossings: streets.crossings,
    start: atHouse ?? inStreet ?? begin,
    squares: {
      size: streets.square,
      skyline: streets.skyline?.map(([crown, height, style, ...outline]) => ({ crown, height, style, outline: pairs(outline, 10) })),
      has: (key) => known.has(key),
      load: async (key): Promise<Pick<Square, 'blocks' | 'trees'>> => {
        const [{ blocks, trees }, surveyed] = await Promise.all([square(key), inventory?.(key)]);
        const list = blocks.map(([kind, height, style, ...outline], i) => {
            const block: Block = { kind: KINDS[kind], height, style, outline: pairs(outline, 10), ...streets.architecture?.[key]?.[i] };
            // Churches and historic buildings are neither offices nor flats.
            if (block.kind !== 'shed' && !block.tower && (block.total ?? height) >= 9 && historic.some((p) => isInside(p, block.outline))) Object.assign(block, { kind: 'old', grand: true });
            return block;
        });
        describeHouses(houses, key, list);
        return {
          blocks: list,
          trees: surveyed?.length ? surveyed : pairs(trees, 10),
        };
      },
    },
    land: land.map(([kind, ...rings]) => ({ kind: LANDS[kind], rings: rings.map((r) => pairs(r, 1)) })),
    landmarks: [
      ...places.map(([kind, name, x, z]) => ({ kind: kind as Landmark['kind'], name, x, z })),
      ...details?.destinations.map(([kind, name, x, z]) => ({ kind, name: name.replace('Johann-Wolfgang-Goethe-Universität Campus Westend', 'Goethe-Uni Campus Westend'), x: x / 10, z: z / 10 })) ?? [],
      ...details?.stops.map(([name, x, z]) => ({ kind: 'tramStop' as const, name, x: x / 10, z: z / 10 })) ?? [],
    ],
    hasParkedCars: true,
    cars: 26,
  });
  if (details) town.details = new StreetDetails(details);
  if (life) town.life = new StreetLife(life);
  // Tags of another map would belong to other streets.
  if (roads && roads.roads === network.roads.length) town.tags = new RoadTags(roads, network.roads);
  if (fords) town.fords = new Fords(fords, network);
  if (terrain) town.terrain = new Terrain(terrain);
  if (objects) town.relief = new Relief(objects, network);
  return town;
}
