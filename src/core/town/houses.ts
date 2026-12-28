import type { Block } from './buildings';

/** What a building is used for, as the map says it; `unknown` where it only says that there is a building */
export type Use = 'apartments' | 'house' | 'terrace' | 'office' | 'retail' | 'industrial' | 'public' | 'unknown';
const USES: Record<string, Use> = { a: 'apartments', h: 'house', t: 'terrace', o: 'office', r: 'retail', i: 'industrial', s: 'public' };

/**
 * The time from which a house seems to be. The map knows it for only 402 buildings, so this is an ESTIMATE from the use
 * of the house, its height and its part of the city:
 * - `founders`: tall houses from 1870 to 1914 with sandstone and ledges, as in the Nordend and Westend
 * - `village`: small houses in the old centres of former villages
 * - `postwar`: plain houses with light plaster from after 1945, everywhere where the city was destroyed or has grown
 * - `modern`: white cubes with flat roofs from after 2000, as on the Riedberg
 */
export type Era = 'founders' | 'village' | 'postwar' | 'modern';

/** The usual time of a part of the city, and the share of its tall houses that are from it; the others are from after the war. */
const PARTS: Record<string, [Era, number]> = {
  'Nordend Ost': ['founders', 0.72], 'Nordend West': ['founders', 0.8], 'Westend Nord': ['founders', 0.6], 'Westend Süd': ['founders', 0.72], Bornheim: ['founders', 0.6],
  Bockenheim: ['founders', 0.6], Ostend: ['founders', 0.45], 'Sachsenhausen Nord': ['founders', 0.66], Bahnhofsviertel: ['founders', 0.7], Gutleutviertel: ['founders', 0.4],
  Gallus: ['founders', 0.25], Höchst: ['founders', 0.5], Rödelheim: ['founders', 0.35], Oberrad: ['founders', 0.3],
  Seckbach: ['village', 1], 'Bergen-Enkheim': ['village', 1], Berkersheim: ['village', 1], Harheim: ['village', 1], 'Nieder-Erlenbach': ['village', 1], 'Nieder-Eschbach': ['village', 1],
  Sindlingen: ['village', 1], Eschersheim: ['village', 1], Schwanheim: ['village', 1], Bonames: ['village', 1],
  'Kalbach-Riedberg': ['modern', 0.85], Europaviertel: ['modern', 1],
  // Streets in the middle of the old villages and of old Höchst: a list by hand in tools/houseTypes.mjs
  'Alter Ortskern': ['village', 1],
};
/** Houses in blocks from the 19th century have at least four storeys. */
const TALL = 10.5;

export interface HouseFile {
  districts?: string[];
  /**
   * For each square, one character for each building: its use, the source of its height with the storeys in the roof, and the number
   * of the wall with the door (`-` where the rule of the game finds it); then the number of its part of the city, or one number for all.
   */
  squares?: Record<string, [uses: string, heights: string, doors: string, ...parts: number[]]>;
}

/** From where the height of a building is: measured by the state of Hesse, from the map in metres or in storeys, or estimated from its kind and place */
export const HEIGHT_SOURCES = ['survey', 'tagged', 'levels', 'estimated'] as const;
export type HeightSource = (typeof HEIGHT_SOURCES)[number];
const sources = new WeakMap<Block, HeightSource>();
/** Undefined in the practice town, where everything is invented */
export const heightSourceOf = (block: Block) => sources.get(block);

const WALLS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const doors = new WeakMap<Block, number>();
/** The number of the wall that looks to the street of the address; undefined where only the rule in blocks/plan.ts knows a front */
export const doorWallOf = (block: Block) => doors.get(block);

/** Always the same number from 0 to 1 for a building; `style` alone also chooses its colour. */
const chance = ({ style, outline: [p] }: Block) => Math.abs(Math.sin(style * 12.9898 + p.x * 0.713 + p.z * 1.171) * 43758.5453) % 1;

export function eraOf(block: Block, use: Use, part: string): Era | undefined {
  if (block.kind === 'shed' || block.tower || block.grand || use === 'industrial') return undefined;
  const { year, roof } = block;
  // The map knows the year of a few hundred houses.
  if (year) return year >= 1995 ? 'modern' : year >= 1919 ? 'postwar' : block.height >= TALL ? 'founders' : 'village';
  const [usual, share] = PARTS[part] ?? ['postwar', 1];
  // The white cubes have flat roofs: a mapped roof tells that a house is older.
  if (usual === 'modern') return chance(block) < share && (!roof || roof === 'flat') ? 'modern' : 'postwar';
  // Offices and other large new buildings keep their glass and stone.
  if (block.kind === 'modern') return undefined;
  if (usual === 'founders') {
    if (use !== 'house' && block.height >= TALL && chance(block) < share) return 'founders';
    return use === 'house' && chance(block) < share ? 'village' : 'postwar';
  }
  return usual === 'village' && block.height < TALL ? 'village' : 'postwar';
}

/** Adds to the buildings of a square what the map knows about their use, and from this their probable time. */
export function describeHouses(file: HouseFile | undefined, key: string, blocks: Block[]) {
  const [uses, heights, walls, ...parts] = file?.squares?.[key] ?? ['', '', ''];
  // A list from another version of the map would give each house the look of its neighbour.
  if (!uses || uses.length !== blocks.length) return;
  blocks.forEach((block, n) => {
    const part = file!.districts?.[parts[n] ?? parts[0]] ?? '';
    const code = heights.charCodeAt(n) - 97;
    if (code >= 0) sources.set(block, HEIGHT_SOURCES[code >> 2]);
    if (code > 0 && code & 3) block.roofLevels = (code & 3) - 1;
    const wall = WALLS.indexOf(walls[n]);
    if (wall >= 0) doors.set(block, wall);
    block.use = USES[uses[n]] ?? 'unknown';
    block.era = eraOf(block, block.use, part);
  });
}
