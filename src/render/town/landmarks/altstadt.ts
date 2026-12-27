import type { Point } from '../../../core/town';
import { rect, regular, ringOf, spread, type Kit, type Ring } from './kit';

/** Red sandstone from the river Main, as on nearly all old buildings of the city */
export const RED = '#94604f';
export const DARK_RED = '#7d5043';
export const SLATE = '#4d5359';
const GOLD = '#d8ad45';
const PLASTER = '#e8dcc6';

type Corner = readonly [number, number];
export type Outlines = readonly (readonly Point[])[];

/** The front of a gabled house; the steps go up on both sides. Without steps it is a plain triangle. */
function gableLine(w: number, eaves: number, top: number, steps: number): [number, number][] {
  if (!steps) return [[-w / 2, 0], [w / 2, 0], [w / 2, eaves], [0, top], [-w / 2, eaves]];
  const tip = Math.max(0.8, w * 0.09);
  const [dx, dy] = [(w / 2 - tip) / steps, (top - eaves) / steps];
  const right: [number, number][] = [[w / 2, eaves + dy * 0.45]];
  for (let k = 1; k <= steps; k++) right.push([w / 2 - dx * k, eaves + dy * (k - 0.55)], [w / 2 - dx * k, eaves + dy * (k + 0.45)]);
  return [[-w / 2, 0], [w / 2, 0], ...right, ...right.map(([x, y]): [number, number] => [-x, y]).reverse()];
}

interface House {
  outline: readonly Point[];
  /** The two corners of the front, with the clock, and those behind it */
  front: readonly [Corner, Corner];
  back: readonly [Corner, Corner];
  eaves: number;
  top: number;
  steps: number;
  wall: string;
  roof?: string;
}

function house(k: Kit, { outline, front, back, eaves, top, steps, wall, roof = SLATE }: House) {
  const face = k.front(...front);
  k.prism(ringOf(outline), 0, eaves, wall, { top: null });
  const ridge = steps ? top - 1.3 : top - 0.25;
  k.gable([front[0], front[1], back[0], back[1]], eaves, ridge, roof, { wall });
  face.panel(gableLine(face.width, eaves, top, steps), -0.55, 0.06, wall, { back: true });
  if (steps) {
    const tip = Math.max(0.8, face.width * 0.09);
    const [dx, dy] = [(face.width / 2 - tip) / steps, (top - eaves) / steps];
    for (const s of [-1, 1]) for (let n = 0; n < steps; n++) {
      const [x, y] = [s * (face.width / 2 - dx * (n + 0.5)), eaves + dy * (n + 0.45)];
      face.box(dx + 0.16, 0.2, 0.9, x, y, -0.24, RED);
      face.box(0.34, 0.95, 0.34, s * (face.width / 2 - dx * n - 0.2), y + 0.2, -0.2, RED);
    }
    face.box(tip * 2 + 0.3, 0.24, 0.95, 0, top + dy * 0.45, -0.24, RED);
  }
  return face;
}

/**
 * The Römer, town hall since 1405: from the square one sees five gables. In the middle Haus Römer with the balcony and the
 * four emperors, left Alt-Limpurg, right Löwenstein, Frauenstein and the Salzhaus. Gable heights are estimates from photographs
 * against the height of the storeys; the ground plans are exact.
 */
export function* roemer(k: Kit, [limpurg, middle, lion, frauenstein, salzhaus]: Outlines): Generator<void> {
  const gables = [
    { outline: limpurg, front: [[1338.2, 899], [1337.6, 910.6]], back: [[1317.4, 913.8], [1315.3, 900.2]], eaves: 13.4, top: 23.2, side: true },
    { outline: middle, front: [[1343.1, 887.1], [1338.2, 899]], back: [[1315.3, 900.2], [1314, 890]], eaves: 13.4, top: 25.2, side: false },
    { outline: lion, front: [[1348.3, 874.7], [1343.1, 887.1]], back: [[1318.6, 889.5], [1316.9, 879.2]], eaves: 13.4, top: 23.8, side: true },
  ] as const;
  for (const { side, ...plan } of gables) {
    yield;
    const face = house(k, { ...plan, steps: 6, wall: PLASTER });
    const half = face.width / 2;
    // Sandstone corners and bands between the storeys
    for (const s of [-1, 1]) face.box(0.5, plan.eaves, 0.16, s * (half - 0.25), 0, 0.12, RED);
    for (const y of [5, 9.6, plan.eaves]) face.box(face.width, 0.26, 0.24, 0, y, 0.14, RED);
    // The pointed gates of the medieval halls
    for (const x of side ? [-half * 0.5, half * 0.5] : [-3.3, 3.3]) {
      face.window(x, 0.1, 0.06, side ? 2.5 : 3, side ? 3.9 : 4.3, { arch: 'pointed', frame: RED, edge: 0.42, deep: 0.24, bars: [1.25, 9] });
      if (!side) face.box(0.9, 2.2, 0.2, x > 0 ? 0 : -half + 1, 1.3, 0.14, DARK_RED);
    }
    if (side) for (const x of [-half * 0.86, 0, half * 0.86]) face.window(x, 1.4, 0.06, 0.8, 2, { frame: RED });
    const main = side ? spread(4, -half + 0.6, half - 0.6) : spread(5, -half + 0.4, half - 0.4);
    for (const x of main) face.window(x, 5.9, 0.06, side ? 1.35 : 1.5, side ? 2.7 : 3.3, { frame: RED, edge: 0.22, bars: [0.72, 0.9] });
    if (side) for (const x of main) face.window(x, 10.3, 0.06, 1.35, 2.2, { frame: RED, edge: 0.22, bars: [0.72, 0.9] });
    // Rows of small windows, fewer in each floor of the gable
    [[4, 14.4, 0.62], [3, 17.4, 0.42], [side ? 1 : 2, 20.2, 0.18]].forEach(([count, y, share], row) => {
      if (row === 1 && !side) return;
      for (const x of spread(count, -half * share, half * share)) face.window(x, y, 0.06, 1, 1.45, { frame: RED, edge: 0.16 });
    });
    if (side) continue;
    // The balcony of the emperors, and later of football champions
    face.box(face.width - 1.4, 0.35, 1.5, 0, 5, 0.75, RED);
    face.box(face.width - 1.4, 0.16, 0.25, 0, 6.35, 1.38, RED);
    for (const x of spread(15, -half + 0.8, half - 0.8)) face.box(0.2, 1, 0.16, x, 5.35, 1.38, RED);
    for (const x of spread(6, -half + 0.3, half - 0.3)) face.box(0.42, 0.8, 0.8, x, 4.25, 0.46, DARK_RED);
    // Four emperors under small roofs of stone
    for (const x of [-3, -1, 1, 3].map((n) => (n * (half - 0.4)) / 5)) {
      face.box(0.75, 0.4, 0.7, x, 9.7, 0.4, DARK_RED);
      face.lathe([[0.34, 10.1], [0.38, 10.7], [0.28, 11.3], [0.3, 11.5], [0.17, 11.65], [0.2, 11.95], [0, 12.1]], x, 0.42, '#c4a583', { count: 8 });
      face.cone(regular(x, 0.42, 0.55, 6), 12.35, x, 13.5, 0.42, DARK_RED, 'stone');
    }
    // The clock between two eagles, and the bell on top
    face.at(0, 17.9, 0.08).panel(regular(0, 0, 1.05, 20), 0, 0.12, GOLD, { layer: 'lamp' });
    face.at(0, 17.9, 0.2).panel(regular(0, 0, 0.86, 20), 0, 0.03, '#23416f');
    face.beam(0, 17.85, 0, 18.6, 0.24, GOLD, 0.1).beam(-0.05, 17.9, 0.45, 17.6, 0.24, GOLD, 0.1);
    for (const s of [-1, 1]) {
      face.box(1.2, 1.5, 0.14, s * 2.2, 17.2, 0.12, RED);
      face.box(0.85, 1.1, 0.08, s * 2.2, 17.4, 0.22, '#e9e1d0');
    }
    face.box(1, 1.7, 0.9, 0, 26, -0.25, RED).cone(rect(-0.75, -0.9, 0.75, 0.4), 27.7, 0, 30, -0.25, SLATE);
  }
  yield;
  // The younger neighbours have quiet fronts.
  for (const { count, paint, ...plan } of [
    { outline: frauenstein, front: [[1350.2, 867.4], [1348.3, 874.7]], back: [[1333.2, 876.8], [1332.3, 869.9]], eaves: 13.6, top: 20.8, count: 3, paint: '#dccbb0' },
    { outline: salzhaus, front: [[1351.2, 859.7], [1350.2, 867.4]], back: [[1332.3, 869.9], [1331, 861.9]], eaves: 14.2, top: 22.4, count: 3, paint: '#cdb7a0' },
  ] as const) {
    const face = house(k, { ...plan, steps: 0, wall: paint });
    const half = face.width / 2;
    face.box(face.width, 0.3, 0.2, 0, 4.1, 0.12, RED);
    for (const x of [-half * 0.5, half * 0.5]) face.window(x, 0.1, 0.06, 2, 3.4, { arch: 'round', frame: RED, edge: 0.3 });
    for (const y of [5, 8, 11]) for (const x of spread(count, -half + 0.4, half - 0.4)) face.window(x, y, 0.06, 1.3, 1.9, { frame: RED });
    for (const x of [-1.1, 1.1]) face.window(x, 14.6, 0.06, 1, 1.4, { frame: RED });
    face.window(0, 17.4, 0.06, 0.9, 1.2, { frame: RED });
    // The dark carved gable of the Salzhaus
    if (plan.outline === salzhaus) for (const [y, w] of [[14.2, 7.4], [17, 4.6], [19.6, 2.1]]) face.box(w, 0.24, 0.16, 0, y, 0.12, '#6b4632');
  }
  // Windows on the north side, along the street
  const [a, b] = [salzhaus.at(-1)!, salzhaus[0]];
  const side = k.front([a.x, a.z], [b.x, b.z]);
  for (const y of [1, 5, 8, 11]) for (const x of spread(5, -side.width / 2 + 0.6, side.width / 2 - 0.6)) side.window(x, y, 0.02, 1.2, 1.9, { frame: RED });
}

/** One half-timbered house: beams, crosses and rows of small windows, each storey a little farther out than the one below */
function timbered(k: Kit, outline: readonly Point[], front: readonly [Corner, Corner], back: readonly [Corner, Corner], eaves: number, top: number, look: { beam: string; fill: string; base: string }) {
  const { beam, fill, base } = look;
  const ground = 3.5;
  k.prism(ringOf(outline), 0, eaves, fill, { top: null });
  k.gable([front[0], front[1], back[0], back[1]], eaves, top, SLATE, { wall: fill });
  const face = k.front(...front);
  const half = face.width / 2;
  face.panel(rectLine(-half, 0, half, ground), -0.3, 0.05, base);
  const gates = Math.max(1, Math.round(face.width / 3));
  for (const x of spread(gates, -half + 0.2, half - 0.2)) face.window(x, 0.1, 0.05, Math.min(2, (face.width / gates) * 0.66), 2.9, { arch: 'round', frame: DARK_RED, edge: 0.22, bars: [0.9, 1.4] });
  const floors = Math.max(2, Math.round((eaves - ground) / 2.9));
  const high = (eaves - ground) / floors;
  const posts = Math.max(3, Math.round(face.width / 1.25));
  const wide = face.width / posts;
  for (let n = 0; n < floors; n++) {
    const [y, z] = [ground + n * high, 0.12 + n * 0.12];
    face.box(face.width, high, z + 0.2, 0, y, z / 2 - 0.1, fill);
    face.box(face.width + 0.06, 0.3, 0.16, 0, y, z + 0.05, beam);
    face.beam(-half, y + 0.95, half, y + 0.95, z, beam, 0.16);
    for (let p = 0; p <= posts; p++) {
      const x = Math.max(-half + 0.1, Math.min(half - 0.1, -half + p * wide));
      face.beam(x, y + 0.2, x, y + high, z, beam);
      if (p === posts) continue;
      const m = -half + (p + 0.5) * wide;
      if (p % 2 === n % 2 && (p === 0 || p === posts - 1)) face.beam(m - wide / 2, y + 0.3, m + wide / 2, y + high - 0.05, z, beam, 0.17);
      else {
        face.window(m, y + 1.05, z, wide - 0.34, high - 1.3, { frame: '#f2ede0', edge: 0.06, deep: 0.05, bars: [0.4, 0.5] });
        // Crosses below the windows
        face.beam(m - wide / 2, y + 0.28, m + wide / 2, y + 0.9, z, beam, 0.12).beam(m - wide / 2, y + 0.9, m + wide / 2, y + 0.28, z, beam, 0.12);
      }
    }
  }
  // The gable with its own beams
  const z = 0.12 + floors * 0.12;
  const rise = top - eaves;
  face.panel([[-half, eaves], [half, eaves], [0, top + 0.05]], -0.3, z, fill);
  face.box(face.width + 0.06, 0.3, 0.16, 0, eaves, z + 0.05, beam);
  for (const s of [-1, 1]) {
    face.beam(s * (half + 0.25), eaves - 0.2, 0, top + 0.12, z, SLATE, 0.3, 0.2);
    for (const share of [0.28, 0.62]) face.beam(s * half * share, eaves, s * half * share, eaves + rise * (1 - share) - 0.1, z, beam);
    face.beam(s * half * 0.62, eaves + 0.2, s * half * 0.28, eaves + rise * 0.42, z, beam, 0.15);
  }
  face.beam(-half * 0.58, eaves + rise * 0.42, half * 0.58, eaves + rise * 0.42, z, beam);
  face.window(0, eaves + 0.6, z, Math.min(1.1, half * 0.4), Math.min(1.5, rise * 0.3), { frame: beam, edge: 0.1, deep: 0.08, bars: [0.4, 0.5] });
}
const rectLine = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/**
 * The east side of the Römerberg, rebuilt from 1981 to 1984: from the north Großer Engel, Goldener Greif, Wilder Mann, Kleiner Dachsberg
 * with Schlüssel, Großer and Kleiner Laubenberg. OSM has 21 m for the first ones.
 */
export function* ostzeile(k: Kit, outlines: Outlines): Generator<void> {
  const rows: [Corner, Corner, Corner, Corner, number, number][] = [
    [[1401.1, 885.7], [1400.3, 880], [1407.9, 879.9], [1408.9, 886.8], 15.4, 21.6],
    [[1401.7, 890], [1401.1, 885.7], [1408.9, 886.8], [1409.3, 890.3], 15.6, 21.3],
    [[1402.1, 897.2], [1401.7, 890], [1409.3, 890.3], [1410.2, 896.1], 13.6, 20.4],
    [[1402.5, 906.3], [1402.1, 897.2], [1410.2, 896.1], [1411.5, 906.2], 13.2, 20.8],
    [[1402.8, 911.5], [1402.5, 906.3], [1411.5, 906.2], [1411.8, 911], 13.8, 19.6],
    [[1403, 918.9], [1402.8, 911.5], [1411.8, 911], [1412.6, 917.6], 13, 19.8],
  ];
  const looks = [['#5a3527', '#efe6d3'], ['#7a3b2a', '#f3ecdc'], ['#4a3a31', '#e9dcc0'], ['#8a4433', '#f1e9d8'], ['#54402f', '#ead9b8'], ['#6d3527', '#f2ebdb']];
  for (const [n, [a, b, c, d, eaves, top]] of rows.entries()) {
    yield;
    timbered(k, outlines[n], [a, b], [c, d], eaves, top, { beam: looks[n][0], fill: looks[n][1], base: n % 2 ? '#b98a72' : RED });
  }
}

/** The fountain of Justice in the middle of the Römerberg; her statue holds the scales and looks to the town hall. */
export function fountain(k: Kit) {
  const f = k.at(1369.1, 0.14, 898.3);
  f.prism(regular(0, 0, 3.5, 8, Math.PI / 8), 0, 0.22, '#9b8f84');
  f.lathe([[2.75, 0.2], [2.8, 0.4], [2.6, 0.55], [2.6, 1.05], [2.8, 1.2], [2.35, 1.2], [2.35, 0.95]], 0, 0, RED, { count: 8 });
  f.flat(regular(0, 0, 2.4, 8), 0.95, '#38505a', 'glass');
  f.lathe([[0.95, 0.9], [0.95, 1.9], [0.5, 2.1], [0.42, 3], [0.66, 3.2], [0.66, 3.45], [0, 3.5]], 0, 0, RED, { count: 8 });
  f.lathe([[0.42, 3.5], [0.34, 4.2], [0.22, 4.6], [0.3, 4.95], [0.13, 5.15], [0.18, 5.4], [0, 5.55]], 0, 0, '#4f6f62', { count: 8 });
  f.at(0, 0, 0, -Math.PI / 2).beam(-0.65, 5.35, 0.7, 4.95, -0.05, '#4f6f62', 0.1, 0.1).beam(0.7, 4.4, 0.7, 6, -0.05, GOLD, 0.05, 0.05).beam(-0.95, 5, -0.35, 5, -0.05, GOLD, 0.05, 0.05);
}

/** A round or many-sided helmet of slate with a golden cross */
export function spire(k: Kit, x: number, z: number, r: number, count: number, y0: number, y1: number, paint = SLATE) {
  k.cone(regular(x, z, r, count, Math.PI / count), y0, x, y1 - 1.8, z, paint);
  k.box(0.14, 2, 0.14, x, y1 - 2, z, GOLD).box(0.9, 0.14, 0.14, x, y1 - 0.8, z, GOLD);
}

/** Alte Nikolaikirche: a light court chapel with a stone gallery in front of the steep roof. The tower is 48 m high (OSM). */
export function* nikolai(k: Kit, [church, tower]: Outlines): Generator<void> {
  const light = '#e9dfcc';
  k.prism(ringOf(church), 0, 10.4, light, { top: '#8d8a84' });
  for (const wall of k.fronts(ringOf(church))) {
    yield;
    if (wall.width > 2) wall.box(wall.width + 0.1, 0.35, 0.5, 0, 10.2, 0.12, RED);
    const count = Math.floor(wall.width / 4.6);
    for (const x of spread(count, -wall.width / 2 + 0.6, wall.width / 2 - 0.6)) wall.window(x, 2.4, 0.02, 1.7, 6.2, { arch: 'pointed', frame: RED, edge: 0.26, bars: [0.56, 1.1] });
    if (wall.width < 1.4) continue;
    // Open stonework between small towers
    wall.box(wall.width, 0.2, 0.22, 0, 11.6, 0.1, RED);
    for (const x of spread(Math.ceil(wall.width / 0.8), -wall.width / 2, wall.width / 2)) wall.box(0.16, 1.1, 0.16, x, 10.55, 0.1, RED);
    wall.cone(regular(wall.width / 2, 0.05, 0.45, 4, 0.78), 10.5, wall.width / 2, 14.4, 0.05, RED, 'stone');
  }
  yield;
  // The roof keeps free the way behind the gallery.
  k.gable([[1375.6, 956.6], [1372.8, 943.6], [1391.6, 939.8], [1393.4, 949.6]], 10.5, 21.5, SLATE, { hip: 0.18 });
  const [t] = [tower].map((p) => p.reduce((m, c) => ({ x: m.x + c.x / p.length, z: m.z + c.z / p.length }), { x: 0, z: 0 }));
  k.prism(ringOf(tower), 0, 21, light, { top: '#8d8a84' });
  k.prism(regular(t.x, t.z, 2.7, 8, Math.PI / 8), 21, 31.5, light);
  for (const y of [20.7, 31.2]) k.prism(regular(t.x, t.z, 3.05, 8, Math.PI / 8), y, y + 0.4, RED);
  for (const [n, wall] of k.fronts(regular(t.x, t.z, 2.7, 8, Math.PI / 8)).entries()) {
    wall.window(0, n % 2 ? 26 : 24.6, 0.02, 0.95, 3.6, { arch: 'pointed', frame: RED, edge: 0.16, bars: [9, 0.5] });
    wall.cone([[-0.9, 0.1], [0.9, 0.1], [0, -0.7]], 31.6, 0, 34.4, -0.4, RED, 'stone');
  }
  spire(k, t.x, t.z, 2.7, 8, 31.6, 48);
}

/** The middle of the west tower of the cathedral; the upper part is drawn with the skyline and is seen from far away. */
export const DOM = { x: 1569.4, z: 874.2, turn: 0.128, half: 7.1, square: 39, top: 95 };

/**
 * Kaiserdom St. Bartholomäus: red sandstone, a transept that is longer than the nave, and the west tower of 95 m (well-known height).
 * The skyline draws the tower from the square storeys up.
 */
export function* dom(k: Kit, [church]: Outlines): Generator<void> {
  // The chapels fill the whole ground plan.
  k.prism(ringOf(church), 0, 9, RED, { top: '#6d6660' });
  for (const wall of k.fronts(ringOf(church))) if (wall.width > 3.4) {
    wall.box(wall.width, 0.4, 0.4, 0, 8.7, 0.1, DARK_RED);
    for (const x of spread(Math.max(1, Math.floor(wall.width / 5)), -wall.width / 2, wall.width / 2)) wall.window(x, 2.8, 0.02, 1.8, 5, { arch: 'pointed', frame: '#aa7a69', edge: 0.24, bars: [0.6, 1] });
  }
  yield;
  // Along the axis of the church: x to the east, z to the south
  const c = k.at(DOM.x, 0, DOM.z, DOM.turn);
  const [eaves, ridge] = [19, 32.3];
  const body = (ring: Ring, roof: Ring, wall = RED) => c.prism(ring, 0, eaves, RED, { top: null }).gable(roof, eaves, ridge, SLATE, { wall });
  const tall = (kit: Kit, x: number, w = 2.4, y = 5.5, h = 11.5) => kit.window(x, y, 0.05, w, h, { arch: 'pointed', frame: '#ae7d6b', edge: 0.3, deep: 0.2, bars: [w / 3, 1.3] });
  // Transept: 14 by 64 m on the ground plan
  body(rect(27.2, -31, 40.6, 32.3), [[40.6, 32.3], [27.2, 32.3], [27.2, -31], [40.6, -31]]);
  // Nave and choir
  body(rect(5, -7.6, 30, 7.6), [[5, 7.6], [5, -7.6], [30, -7.6], [30, 7.6]]);
  const apse: [number, number][] = [[36, 7], [36, -7], [61, -7], [66.4, -3.2], [66.4, 3.2], [61, 7]];
  c.prism(apse, 0, eaves, RED, { top: null });
  c.gable([[36, 7], [36, -7], [61, -7], [61, 7]], eaves, ridge, SLATE);
  for (const [a, b] of [[[61, -7], [66.4, -3.2]], [[66.4, -3.2], [66.4, 3.2]], [[66.4, 3.2], [61, 7]]] as const) c.face([[a[0], eaves, a[1]], [b[0], eaves, b[1]], [61, ridge, 0]], [1, 1, 0], SLATE, 'roof');
  yield;
  const pier = (kit: Kit, x: number, h = eaves - 2) => {
    kit.box(1.1, h, 1.5, x, 0, 0.6, RED);
    kit.cone(rect(x - 0.6, -0.15, x + 0.6, 1.4), h, x, h + 4.2, 0.6, DARK_RED, 'stone');
  };
  for (const end of [c.front([40.6, 32.3], [27.2, 32.3]), c.front([27.2, -31], [40.6, -31])]) {
    tall(end, 0, 5.4, 9.8, 10.8);
    for (const x of [-4.9, 4.9]) tall(end, x, 1.4, 9.8, 7);
    for (const x of [-6.3, -3.5, 3.5, 6.3]) pier(end, x, Math.abs(x) > 5 ? 19 : 16);
    end.window(0, 23.4, 0.05, 1.6, 4, { arch: 'pointed', frame: '#ae7d6b' });
    for (const s of [-1, 1]) end.beam(s * 6.8, eaves - 0.2, 0, ridge + 0.4, -0.3, DARK_RED, 0.5, 0.55);
    end.window(0, 0.1, 0.1, 3, 5.4, { arch: 'pointed', frame: DARK_RED, edge: 0.7, deep: 0.5, bars: [0.75, 9] });
  }
  yield;
  for (const wall of [c.front([27.2, 32.3], [27.2, 9]), c.front([40.6, 9], [40.6, 32.3]), c.front([40.6, -31], [40.6, -9]), c.front([27.2, -9], [27.2, -31])]) {
    for (const x of spread(3, -wall.width / 2, wall.width / 2)) tall(wall, x, 2.4, 9.6, 8.2);
    for (const x of [-wall.width / 6, wall.width / 6]) pier(wall, x);
  }
  for (const wall of [c.front([40.8, -7], [61, -7]), c.front([61, 7], [40.8, 7])]) {
    for (const x of spread(3, -wall.width / 2, wall.width / 2)) tall(wall, x, 2.4, 9.4, 8.4);
    for (const x of [-wall.width / 6, wall.width / 6, wall.width / 2]) pier(wall, x);
  }
  for (const wall of [c.front([61, -7], [66.4, -3.2]), c.front([66.4, -3.2], [66.4, 3.2]), c.front([66.4, 3.2], [61, 7])]) tall(wall, 0, 2.6, 6, 11.5);
  // The small tower over the crossing
  c.prism(regular(33.9, 0, 1.3, 6), ridge - 1.5, ridge + 5, '#59656a', { layer: 'roof' });
  spire(c, 33.9, 0, 1.6, 6, ridge + 5, ridge + 16);
  yield;
  // The square storeys of the tower, with strong corners
  const { half, square } = DOM;
  c.prism(rect(-half, -half, half, half), 0, square, RED, { top: DARK_RED });
  for (const [x, z] of [[-half, -half], [half, -half], [half, half], [-half, half]]) {
    c.prism(regular(x, z, 1.75, 8, Math.PI / 8), 0, square - 3, RED);
    c.cone(regular(x, z, 1.75, 8, Math.PI / 8), square - 3, x, square + 9, z, DARK_RED, 'stone');
  }
  for (const [n, wall] of c.fronts(rect(-half, -half, half, half)).entries()) {
    yield;
    for (const y of [12.4, 25, square - 0.6]) wall.box(2 * half, 0.6, 0.6, 0, y, 0.2, DARK_RED);
    for (const x of [-2.9, 2.9]) {
      tall(wall, x, 2.7, 14, 9.6);
      tall(wall, x, 2.7, 27, 10);
    }
    for (const x of [-5.4, 0, 5.4]) wall.box(0.5, square - 13, 0.45, x, 12.8, 0.2, '#a47261');
    // The gate looks to the west, to the Römerberg.
    if (n === 3) wall.window(0, 0.1, 0.1, 4.4, 9, { arch: 'pointed', frame: DARK_RED, edge: 0.9, deep: 0.6, bars: [0.9, 2] });
  }
}

/** Paulskirche: an oval of red sandstone, 28 m to the eaves (OSM), and the square tower on the south side, 55 m with the cross (bundestag.de). */
export function* paulskirche(k: Kit, [church]: Outlines): Generator<void> {
  const [light, stone] = ['#b99b8b', '#a68272'];
  const ring = ringOf(church);
  k.prism(ring, 0, 9.4, stone, { top: '#77706a' });
  const hall = Array.from({ length: 32 }, (_, n): [number, number] => {
    const a = (n / 32) * 2 * Math.PI + 0.1;
    return [1270 + 19.7 * Math.cos(a), 812.4 + 16.5 * Math.sin(a)];
  });
  k.prism(hall, 0, 27.2, light, { top: null });
  const wider = (m: number): [number, number][] => hall.map(([x, z]) => [1270 + (x - 1270) * m, 812.4 + (z - 812.4) * m]);
  for (const [y, h, m] of [[9.3, 0.7, 1.014], [23.4, 0.4, 1.01], [26.8, 1.2, 1.035]]) k.prism(wider(m), y, y + h, stone, { top: '#6a6d6e', bottom: true });
  yield;
  // The low roof was added after the war; it hides behind the edge.
  k.loft(wider(0.99), 28, wider(0.3), 31.6, '#68706f', 'roof').flat(wider(0.3), 31.6, '#68706f', 'roof');
  for (const [n, wall] of k.fronts(hall).entries()) {
    if (n % 2) continue;
    wall.window(wall.width / 2, 12.4, 0.12, 2.6, 9.4, { arch: 'round', frame: '#9c7161', edge: 0.4, deep: 0.25, bars: [0.65, 0.95] });
  }
  for (const wall of k.fronts(ring)) if (wall.width > 3.3) {
    const count = Math.max(1, Math.round(wall.width / 4.4));
    for (const x of spread(count, -wall.width / 2, wall.width / 2)) wall.window(x, 2.6, 0.03, 1.5, 3.2, { frame: '#9c7161', edge: 0.28, bars: [0.5, 0.8] });
  }
  yield;
  const tower: Corner[] = [[1268.6, 830.6], [1279.2, 828.1], [1281.3, 837.5], [1270.7, 840]];
  const [x, z] = [1274.95, 834.05];
  const smaller = (m: number): [number, number][] => tower.map(([a, b]) => [x + (a - x) * m, z + (b - z) * m]);
  k.prism(tower, 0, 29.6, light, { top: '#77706a' });
  for (const [y, m] of [[9.4, 1.04], [29.2, 1.07]]) k.prism(smaller(m), y, y + 0.9, stone, { bottom: true });
  k.prism(smaller(0.86), 30, 41, light);
  k.prism(smaller(0.95), 40.6, 41.6, stone, { bottom: true });
  for (const [n, wall] of k.fronts(tower).entries()) {
    if (!n) continue;
    const isFront = n === 2;
    wall.window(0, isFront ? 0.1 : 3, 0.03, isFront ? 3.2 : 2, isFront ? 6 : 3.4, { arch: isFront ? 'round' : 'flat', frame: '#9c7161', edge: 0.5, deep: 0.3, bars: [0.8, 1.2] });
    wall.window(0, 12.6, 0.03, 2.4, 8.6, { arch: 'round', frame: '#9c7161', edge: 0.4, deep: 0.25 });
    for (const s of [-1, 1]) wall.box(0.9, 18.6, 0.3, s * (wall.width / 2 - 0.7), 10.4, 0.1, stone);
  }
  for (const wall of k.fronts(smaller(0.86))) {
    wall.window(0, 32.2, 0.03, 2.7, 6.6, { arch: 'round', frame: '#9c7161', edge: 0.4, deep: 0.3, bars: [9, 0.4] });
    wall.at(0, 26.2, 1.02).panel(regular(0, 0, 1.25, 20), -0.8, 0.02, '#e9e2d2', { layer: 'lamp' }).beam(0, 0, 0, 0.95, 0.03, '#26282b', 0.12, 0.03).beam(0, 0, 0.6, -0.3, 0.03, '#26282b', 0.14, 0.03);
  }
  // A round temple and its dome carry the cross.
  k.lathe([[3.9, 41.6], [3.9, 40.6], [3, 40.6], [3, 47], [3.6, 47], [3.6, 47.7]], x, z, light, { count: 16 });
  for (const [a, b] of regular(x, z, 3.15, 8)) k.box(0.55, 4.6, 0.55, a, 40.6, b, stone);
  k.lathe([[3.6, 47.7], [3.3, 49.3], [2.3, 50.9], [0.9, 51.7], [0.5, 52.6], [0, 53.2]], x, z, '#59655f', { count: 16, layer: 'roof' });
  k.box(0.16, 2.2, 0.16, x, 52.8, z, GOLD).box(1.1, 0.16, 0.16, x, 54, z, GOLD);
}
