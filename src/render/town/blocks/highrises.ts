import { isInside, type Block, type Point } from '../../../core/town';

/**
 * High-rises whose height or plan is missing or wrong in the map. All heights are the published ones of the German Wikipedia,
 * "Liste der Hochhäuser in Frankfurt am Main", unless a line says something else. Places are metres of the city map.
 */
const points = (list: [number, number][]): Point[] => list.map(([x, z]) => ({ x, z }));

/** Towers of the map's skyline with a wrong height. The whole mapped plan gets the height, so a lower wing in it is too high. */
export const HEIGHTS: (Point & { name: string; height: number })[] = [
  // The map had 185 m; published are 190.9 m.
  { name: 'ONE', x: -667, z: 916, height: 191 },
  // The map had 172 m; published are 179.9 m.
  { name: 'Grand Tower', x: -612, z: 1113, height: 180 },
  // The next ones have only a number of storeys in the map, and 3.4 m for each is too little for offices.
  { name: 'Eurotower', x: 782, z: 995, height: 148 },
  { name: 'Garden Tower', x: 691, z: 720, height: 127 },
  // The map had 109 m; published are 112.3 m.
  { name: 'Westhafen Tower', x: 101, z: 1917, height: 112 },
  { name: 'Global Tower', x: 763, z: 843, height: 108.6 },
  { name: 'Senckenberg-Turm', x: -869, z: 227, height: 106 },
  { name: 'BHF-Bank-Hochhaus', x: 393, z: 236, height: 82 },
  { name: 'K26', x: 787, z: 900, height: 75 },
];

export interface Highrise {
  name: string;
  height: number;
  /** Where its own walls begin. Above 0, the low building of the map stays around its foot. */
  from: number;
  tone: string;
  /** The corners with the clock, seen from above */
  ring: Point[];
  /** Metres between two bands around the glass */
  bands?: number;
  /** Vertical frames at the corners */
  posts?: boolean;
  /** Its form is not a plain body: skyline.ts draws it. */
  look?: 'disc' | 'stone';
}

/** High-rises that the map has only as a low block, or not at all. Colours are estimated. */
export const HIGHRISES: readonly Highrise[] = [
  // FOUR: the map has one block of five storeys. The four plans are estimated from the lobes of this block and from the published
  // middle points of the first three; the place of the fourth one is known only as "on Junghofstraße". Other sources give 173, 120 and 100 m for T2 to T4.
  { name: 'FOUR T1', height: 233, from: 17, tone: '#8fa6b0', posts: true, ring: points([[732, 711], [729, 698], [733, 680], [758, 666], [776, 696], [770, 720], [749, 732], [744, 732]]) },
  { name: 'FOUR T2', height: 178, from: 17, tone: '#a9b4b6', posts: true, ring: points([[788, 718], [818, 699], [830, 702], [845, 718], [811, 743], [800, 740]]) },
  { name: 'FOUR T3', height: 128, from: 17, tone: '#b5bab8', posts: true, ring: points([[828, 654], [840, 646], [866, 652], [857, 680], [830, 683]]) },
  { name: 'FOUR T4', height: 104, from: 17, tone: '#93a5ad', posts: true, ring: points([[742, 617], [773, 627], [766, 650], [733, 646]]) },
  // Büro Center Nibelungenplatz, 27 storeys. Estimated: that the whole mapped plan is as high as the tower.
  { name: 'City Gate', height: 110, from: 0, tone: '#8ea2a8', bands: 14.6, ring: points([[2042.4, -1118.4], [2039.1, -1133.8], [2043, -1134.6], [2036.1, -1166.8], [2052.4, -1170.2], [2052.7, -1168.9], [2055.5, -1169.5], [2054.4, -1174.5], [2067.1, -1177.2], [2073, -1149.2], [2068, -1148.1], [2068.3, -1146.7], [2069.3, -1146.9], [2069.3, -1147.7], [2070.9, -1148.1], [2072.4, -1146.4], [2071.8, -1144.1], [2070.1, -1143.8], [2069.8, -1144.6], [2068.8, -1144.4], [2069.1, -1143], [2076.9, -1144.6], [2074.2, -1109.8], [2071.4, -1124.4]]) },
  // 22 storeys. Estimated: that the whole mapped plan is as high as the tower.
  { name: 'Rhein-Main-Center', height: 84, from: 0, tone: '#a3b3b8', bands: 11, ring: points([[71.3, 113.5], [79.5, 114.9], [78.9, 117.9], [86.7, 119.3], [86.2, 122.3], [94.1, 123.7], [93.5, 126.9], [101.8, 128.3], [101.9, 127.6], [108.1, 128.7], [107.2, 134], [111.4, 134.8], [106.6, 162.5], [101, 161.5], [102.3, 162.1], [102.2, 162.6], [69.3, 157], [69.4, 156.3], [64.1, 155.4]]) },
  // The upright blue disc of glass on a low building. Its place along the mapped block, its width and its depth (18 m) are estimated.
  { name: 'Radisson Blu', height: 96, from: 4, tone: '#6f9fc6', look: 'disc', ring: points([[-2600.6, 91.4], [-2520.8, 137.2], [-2529.8, 152.8], [-2609.6, 107]]) },
  // The plan is that of the map data (way 1476889659, still tagged as a building site and therefore not among the blocks). The tag says 123 m.
  { name: 'Europa-Allee-Tower', height: 124, from: 0, tone: '#a7b3b3', bands: 14.6, ring: points([[-1490, 1052.9], [-1477.2, 1049], [-1452.5, 1047.2], [-1450.5, 1075.7], [-1457.2, 1076.3], [-1488.4, 1078.8]]) },
  // The high slab is estimated to be the part of the mapped plan that reaches forward to the Zeil; the rest stays low.
  { name: 'Bienenkorbhaus', height: 43, from: 10.4, tone: '#d9d6c8', bands: 3.65, ring: points([[1648.7, 438.4], [1648.6, 478.7], [1629.6, 478.7], [1629.6, 438.3]]) },
  // The tower of the town hall, on its mapped plan. Its details are estimated; towers.ts draws them.
  { name: 'Langer Franz', height: 60, from: 0, tone: '#e3d3b4', look: 'stone', ring: points([[1190.6, 900.2], [1200.2, 897.7], [1200.7, 904], [1190.6, 904.7]]) },
];

const WHOLE = HIGHRISES.filter((h) => h.from === 0).map(({ ring }) => ring.reduce((p, q) => ({ x: p.x + q.x / ring.length, z: p.z + q.z / ring.length }), { x: 0, z: 0 }));

/** Does the skyline draw this block of the map from the ground up? Then its low walls must not be drawn too. The walls for the car stay as they are. */
export function isRaised({ outline }: Block) {
  const [{ x, z }] = outline;
  return WHOLE.some((p) => Math.abs(p.x - x) < 80 && Math.abs(p.z - z) < 80 && isInside(p, outline));
}
