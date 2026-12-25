import { districtName, FIRST_PLACE } from './districtNames';
import type { Architecture, Block, Tower } from './buildings';
import type { Point } from './geometry';
import { Network, type NodeDefinition, type RoadDefinition } from './network';
import { Town, type Land, type Square } from './Town';

/** The files that tools/importCity.mjs writes */
export interface CityFiles {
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
  square(key: string): Promise<{ blocks: [string, number, number, ...number[]][]; trees: number[] }>;
}

const KINDS: Record<string, Block['kind']> = { o: 'old', m: 'modern', s: 'shed' };
const LANDS: Record<string, Land['kind']> = { w: 'water', f: 'forest', p: 'park' };
const pairs = (list: readonly number[], unit: number, from = 0): Point[] =>
  Array.from({ length: (list.length - from) / 2 }, (_, k) => ({ x: list[from + 2 * k] / unit, z: list[from + 2 * k + 1] / unit }));

/** A real city. Its streets are there at once; the houses load around the driver. */
export function createCity({ streets, land, square }: CityFiles, district: string) {
  const network = new Network(streets.junctions, streets.roads, streets.restrictions);
  const known = new Set(streets.squares);
  const name = districtName(district);
  const begin = streets.districts.find((d) => d.name === name) ?? streets.districts.find((d) => d.name === FIRST_PLACE) ?? streets.districts[0];
  return new Town({
    name: `Frankfurt ${begin.name}`,
    credit: '© OpenStreetMap contributors',
    network,
    buildings: [],
    crossings: streets.crossings,
    start: begin,
    squares: {
      size: streets.square,
      skyline: streets.skyline?.map(([crown, height, style, ...outline]) => ({ crown, height, style, outline: pairs(outline, 10) })),
      has: (key) => known.has(key),
      load: async (key): Promise<Pick<Square, 'blocks' | 'trees'>> => {
        const { blocks, trees } = await square(key);
        return {
          blocks: blocks.map(([kind, height, style, ...outline], i) => ({
            kind: KINDS[kind], height, style, outline: pairs(outline, 10), ...streets.architecture?.[key]?.[i],
          })),
          trees: pairs(trees, 10),
        };
      },
    },
    land: land.map(([kind, ...rings]) => ({ kind: LANDS[kind], rings: rings.map((r) => pairs(r, 1)) })),
    hasParkedCars: true,
    cars: 26,
  });
}
