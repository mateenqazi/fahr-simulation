import { RED, SLATE, type Outlines } from './altstadt';
import { rect, regular, ringOf, spread, type Kit } from './kit';

const GOLD = '#d8ad45';
const COPPER = '#7fa593';

/** A figure of metal or stone that one only sees from far below */
function statue(k: Kit, x: number, y: number, z: number, h: number, paint: string) {
  k.lathe([[0.2, 0], [0.24, 0.35], [0.15, 0.6], [0.2, 0.8], [0.06, 0.86], [0.1, 0.94], [0, 1]].map(([r, up]): [number, number] => [r * h * 0.8, y + up * h]), x, z, paint, { count: 5 });
}

/** A horse seen from the side; with wings it is Pegasus. */
function horse(k: Kit, x: number, y: number, z: number, size: number, paint: string, wings = false) {
  const line = [[-1, 0], [-0.8, 0], [-0.75, 0.7], [-0.2, 0.75], [0.35, 0.95], [0.75, 0.75], [0.95, 0.95], [1.05, 0.85], [0.8, 0.5], [0.45, 0.6], [0.72, 1.3], [1.05, 1.55], [1.3, 1.45], [1.25, 1.75], [0.95, 2.05], [0.7, 1.9], [0.35, 1.5], [-0.6, 1.25], [-0.95, 1.3], [-1.25, 0.8], [-1.05, 0.9], [-1, 0.6]] as const;
  k.panel(line.map(([a, b]) => [x + a * size, y + b * size] as const), z - 0.2 * size, z + 0.2 * size, paint, { back: true });
  if (!wings) return;
  for (const s of [-1, 1]) k.face([[x - 0.1 * size, y + 1.35 * size, z + s * 0.2 * size], [x + 0.45 * size, y + 1.3 * size, z + s * 0.2 * size], [x - 0.3 * size, y + 2.6 * size, z + s * 1.3 * size], [x - 1.2 * size, y + 2.2 * size, z + s * 1.1 * size]], [0, 0.4, s], paint)
    .face([[x - 0.1 * size, y + 1.35 * size, z + s * 0.2 * size], [x + 0.45 * size, y + 1.3 * size, z + s * 0.2 * size], [x - 0.3 * size, y + 2.6 * size, z + s * 1.3 * size], [x - 1.2 * size, y + 2.2 * size, z + s * 1.1 * size]], [0, -0.4, -s], paint);
}

/**
 * Alte Oper, 34 m high (OSM): five arches in front, two pediments one behind the other, the panthers on the lower and Pegasus on
 * the upper one, and light sandstone (OSM colour). The front looks to the Opernplatz in the south.
 */
export function* oper(k: Kit, [outline]: Outlines): Generator<void> {
  const [wall, stone, roof] = ['#eadfc0', '#d9caa6', COPPER];
  const ring = ringOf(outline);
  k.prism(ring, 0, 19.4, wall, { top: '#8c8f88' });
  for (const side of k.fronts(ring)) {
    yield;
    if (side.width < 0.9) continue;
    for (const [y, h, d] of [[0, 1.3, 0.24], [6.6, 0.5, 0.34], [13.8, 0.3, 0.2], [18.7, 0.9, 0.6]]) side.box(side.width + d, h, d, 0, y, d / 2 - 0.02, stone);
    if (side.width < 3) continue;
    const count = Math.max(1, Math.round(side.width / 5.2));
    const wide = side.width / count;
    for (const x of spread(count, -side.width / 2, side.width / 2)) {
      side.window(x, 1.7, 0.02, 1.9, 4.2, { arch: 'round', frame: stone, edge: 0.32, bars: [0.63, 0.9] });
      side.window(x, 7.9, 0.02, 2.1, 5.2, { arch: 'round', frame: stone, edge: 0.36, deep: 0.2, bars: [0.7, 0.9] });
      side.window(x, 14.9, 0.02, 1.6, 2.3, { frame: stone, edge: 0.24, deep: 0.1 });
      side.box(0.5, 11.4, 0.3, x - wide / 2 + 0.3, 7.2, 0.13, stone);
    }
    for (const x of spread(Math.max(2, Math.round(side.width / 2.8)), -side.width / 2, side.width / 2)) side.box(0.7, 0.9, 0.26, x, 19.6, -0.2, stone);
    side.box(side.width, 0.22, 0.4, 0, 20.5, -0.2, stone);
  }
  yield;
  // x to the right, z to the square in front of the house
  const f = k.at(625.5, 0, 320.3, Math.atan2(-0.336, 0.942));
  // The large hall rises behind the front part.
  const [w, back, front] = [13.6, -88, -15];
  f.prism(rect(-w, back, w, front), 19.4, 28.2, wall, { top: null });
  f.prism(rect(-w - 0.5, back - 0.4, w + 0.5, front + 0.5), 27.6, 28.4, stone, { bottom: true });
  f.gable([[-w - 0.6, front + 0.6], [w + 0.6, front + 0.6], [w + 0.6, back], [-w - 0.6, back]], 28.4, 34, roof, { wall: stone });
  for (const side of [f.front([-w, front], [w, front]), f.front([w, front], [w, back]), f.front([w, back], [-w, back]), f.front([-w, back], [-w, front])]) {
    yield;
    const count = Math.round(side.width / 5.4);
    for (const x of spread(count, -side.width / 2, side.width / 2)) {
      side.window(x, 21.6, 0.02, 1.9, 3.9, { arch: 'round', frame: stone, edge: 0.3 });
      side.box(0.5, 7.6, 0.26, x + side.width / count / 2, 20, 0.1, stone);
    }
  }
  // The wall behind that corner is turned to the inside: the front gable stands before it.
  const high = f.at(0, 0, front + 0.6);
  high.panel([[-w - 0.8, 28.3], [w + 0.8, 28.3], [0, 34.4]], -0.7, 0.3, stone).panel([[-w + 1.6, 28.9], [w - 1.6, 28.9], [0, 33.2]], 0.3, 0.34, '#c6b48d');
  for (const x of [-6, -3, 0, 3, 6]) statue(high, x, 28.7, 0.7, Math.max(1.3, 3.3 - Math.abs(x) * 0.22), '#efe6cd');
  horse(high, 0.2, 34.3, -0.3, 1.75, '#5f8d7c', true);
  for (const x of [-w - 0.2, w + 0.2]) statue(high, x, 28.6, -0.1, 3, '#e4d8b8');
  yield;
  // Portico: five open arches, the great windows above them, and the lower pediment
  const p = f.at(0, 0, 0.1);
  const half = 9.2;
  p.box(2 * half, 0.45, 4.6, 0, 0.14, 1, '#b5ab97').box(2 * half + 1.4, 0.24, 6, 0, 0.1, 1.4, '#b5ab97');
  for (const x of [-2, -1, 0, 1, 2]) {
    p.window(x * 3.5, 0.6, 0.9, 2.4, 5.6, { arch: 'round', frame: stone, edge: 0.42, deep: 0.4, bars: [1.2, 1.4] });
    p.window(x * 3.5, 8.3, 0.9, 2.2, 7, { arch: 'round', frame: stone, edge: 0.4, deep: 0.35, bars: [0.73, 1.1] });
  }
  p.box(2 * half, 20.4, 1.1, 0, 0, 0.36, wall);
  for (const x of [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]) {
    p.lathe([[0.5, 0.6], [0.5, 1.2], [0.4, 1.3], [0.36, 6.3], [0.55, 6.8]], x * 3.5, 1.2, stone, { count: 8 });
    p.lathe([[0.48, 7.6], [0.48, 8.2], [0.4, 8.4], [0.35, 15.8], [0.62, 16.8], [0.62, 17.1]], x * 3.5, 1.2, '#efe6cd', { count: 8 });
  }
  p.box(2 * half + 0.6, 0.9, 2, 0, 6.8, 0.9, stone).box(2 * half + 0.6, 1.7, 2, 0, 17.1, 0.9, stone).box(2 * half + 1.2, 0.4, 2.6, 0, 18.8, 0.9, stone);
  for (const x of spread(14, -half, half)) p.box(0.24, 0.8, 0.24, x, 7.7, 1.75, stone);
  p.box(2 * half, 0.2, 0.36, 0, 8.4, 1.75, stone);
  p.panel([[-half - 0.7, 19.2], [half + 0.7, 19.2], [0, 23.6]], -3, 2, stone, { back: true }).panel([[-half + 1.6, 19.7], [half - 1.6, 19.7], [0, 22.7]], 2, 2.04, '#c6b48d');
  for (const x of [-5.4, -3.6, -1.8, 0, 1.8, 3.6, 5.4]) statue(p, x, 19.7, 2.3, Math.max(0.9, 2.5 - Math.abs(x) * 0.28), '#efe6cd');
  // The goddess on her carriage with four panthers
  for (const x of [-1.5, -0.5, 0.5, 1.5]) horse(p.at(x, 0, 0, -Math.PI / 2), 0.7, 23.3, 0, 0.8, '#5f8d7c');
  p.box(1.8, 1.3, 1.4, 0, 23.4, -1, '#5f8d7c');
  statue(p, 0, 24.4, -1, 2.6, '#5f8d7c');
}

/** Eschenheimer Turm, the city gate from 1428: 47 m high (well-known), a round tower on a square gate, with four small towers around the pointed roof */
export function* eschenheimer(k: Kit, [outline]: Outlines): Generator<void> {
  const [rubble, plaster] = ['#a4917c', '#c2b299'];
  const [x, z] = [1193.4, 172.9];
  const ring = ringOf(outline);
  k.prism(ring, 0, 9.6, rubble, { top: '#6d6a66' });
  const f = k.at(x, 0, z, 0.166);
  for (const s of [-1, 1]) for (const t of [-1, 1]) for (let n = 0; n < 9; n++) f.box(n % 2 ? 0.7 : 1.1, 0.98, n % 2 ? 1.1 : 0.7, s * 4.75, n * 1.06, t * 4.75, RED);
  for (const [n, wall] of f.fronts(rect(-5.15, -5.15, 5.15, 5.15)).entries()) {
    yield;
    wall.box(10.5, 0.35, 0.4, 0, 9.3, 0.06, RED);
    // The way through the gate goes from the city to the north.
    if (n % 2 === 0) wall.window(0, 0.02, 0.02, 4.1, 6.4, { arch: 'pointed', frame: RED, edge: 0.6, deep: 0.35, bars: [9, 9] });
    else wall.window(0, 4, 0.02, 0.9, 1.5, { frame: RED });
    if (n % 2 === 0) wall.box(1.2, 1.4, 0.2, 0, 7.4, 0.1, '#e8e2d5');
  }
  yield;
  const r = 4.3;
  f.lathe([[r + 0.35, 9.6], [r, 10.2], [r, 27.4], [r + 0.2, 27.6], [r + 1, 28.9], [r + 1, 31.4], [r + 0.75, 31.4], [r + 0.75, 30.6]], 0, 0, plaster, { count: 28 });
  f.flat(regular(0, 0, r + 0.8, 28), 30.6, '#6d6a66');
  const round = regular(0, 0, r, 12, Math.PI / 12);
  for (const [n, wall] of f.fronts(round).entries()) for (let floor = 0; floor < 6; floor++) if ((n + floor) % 3 === 0) wall.window(0, 11.6 + floor * 2.7, 0.14, 0.75, 1.25, { frame: RED, edge: 0.18 });
  // Stones that carry the way around the top, and a frieze of small arches
  for (const [a, b] of regular(0, 0, r + 0.55, 24)) f.box(0.34, 1.1, 0.34, a, 27.7, b, RED);
  for (const [n, wall] of f.fronts(regular(0, 0, r + 1, 24)).entries()) {
    yield;
    if (n % 2 === 0) wall.box(0.8, 0.8, 0.3, 0, 31.2, -0.1, plaster);
    else wall.window(0, 29.5, 0.03, 0.4, 0.8, { frame: null });
  }
  yield;
  // Four small towers and the large roof between them
  for (const a of [1, 3, 5, 7].map((n) => (n * Math.PI) / 4)) {
    const [c, d] = [(r + 0.9) * Math.cos(a), (r + 0.9) * Math.sin(a)];
    f.lathe([[0.15, 26.4], [0.8, 27.8], [1.25, 28.8], [1.25, 33.4], [1.4, 33.6]], c, d, plaster, { count: 12 });
    for (const [n, wall] of f.fronts(regular(c, d, 1.25, 6)).entries()) if (n % 2) wall.window(0, 31.2, 0.12, 0.4, 0.9, { frame: null });
    f.lathe([[1, 33.5], [1.5, 33.5], [0.75, 36.4], [0, 40.2]], c, d, SLATE, { count: 12, layer: 'roof' });
    f.lathe([[0.16, 40], [0.16, 40.4], [0, 40.6]], c, d, GOLD, { count: 6 });
  }
  f.lathe([[r - 0.1, 30.5], [r - 0.1, 33.8], [r + 0.3, 33.9]], 0, 0, plaster, { count: 20 });
  f.lathe([[r - 0.2, 33.8], [r + 0.35, 33.8], [3, 37], [1.7, 41.2], [0, 46.2]], 0, 0, SLATE, { count: 20, layer: 'roof' });
  f.lathe([[0.2, 45.8], [0.24, 46.3], [0, 46.6]], 0, 0, GOLD, { count: 8 });
  for (const a of [0, 1, 2, 3].map((n) => (n * Math.PI) / 2)) {
    const d = f.at(0, 0, 0, a);
    d.box(1, 1.3, 1.6, 0, 34.8, 3, plaster).cone(rect(-0.7, 2, 0.7, 4), 36.1, 0, 37.8, 2.4, SLATE);
    d.window(0, 35, 3.82, 0.5, 0.8, { frame: null });
  }
}

/** Hauptwache, built in 1730: one storey of red stone and light plaster under a large mansard roof. The gable stands over the middle of the long sides. */
export function* hauptwache(k: Kit, [outline]: Outlines): Generator<void> {
  const [wall, high] = ['#e6d6bd', 5.3];
  const f = k.at(1125.25, 0, 557.05, Math.atan2(-3.5, 21.4));
  const [w, d] = [10.84, 6.68];
  k.prism(ringOf(outline), 0, high, wall, { top: null });
  const out = (m: number) => rect(-w - m, -d - m, w + m, d + m);
  f.prism(out(0.55), high - 0.15, high + 0.35, RED, { bottom: true });
  // The steep part below, the flat part above
  f.loft(out(0.5), high + 0.35, out(-1.7), high + 4.4, SLATE, 'roof');
  f.prism(out(-1.55), high + 4.3, high + 4.55, '#6a6f73');
  f.gable([[-w + 1.6, d - 1.6], [-w + 1.6, -d + 1.6], [w - 1.6, -d + 1.6], [w - 1.6, d - 1.6]], high + 4.5, high + 7.6, SLATE, { hip: 0.24 });
  yield;
  for (const [n, side] of f.fronts(out(0)).entries()) {
    yield;
    const half = side.width / 2;
    const isLong = n % 2 === 0;
    side.box(side.width, 0.7, 0.2, 0, 0, 0.08, RED);
    for (const s of [-1, 1]) side.box(0.8, high, 0.24, s * (half - 0.4), 0, 0.1, RED);
    const places = isLong ? [-8.4, -5.8, 5.8, 8.4] : [-3.6, 0, 3.6];
    for (const x of places) {
      side.window(x, 1.5, 0.02, 1.35, 2.7, { frame: RED, edge: 0.26, bars: [0.45, 0.55] });
      // Dormers
      const roofAt = isLong ? 1.1 : 1.1;
      side.box(1.5, 2, 1.8, x, high + 1.1, -roofAt - 0.35, wall).gable([[x - 0.95, 0.75 - roofAt], [x + 0.95, 0.75 - roofAt], [x + 0.95, -2.4], [x - 0.95, -2.4]], high + 3.1, high + 3.9, SLATE, { wall });
      side.window(x, high + 1.4, 0.56 - roofAt, 0.85, 1.4, { frame: RED, edge: 0.14, bars: [0.43, 0.47] });
    }
    if (!isLong) continue;
    // The middle part with its arches and the coat of arms
    side.box(8.2, high + 0.5, 0.6, 0, 0, 0.1, wall);
    for (const x of [-3.9, -1.35, 1.35, 3.9]) side.box(0.7, high + 0.4, 0.3, x, 0, 0.5, RED);
    for (const x of [-2.62, 0, 2.62]) side.window(x, 0.12, 0.4, 1.65, 4, { arch: 'round', frame: RED, edge: 0.2, bars: [0.55, 0.8] });
    side.box(8.7, 0.4, 1, 0, high + 0.2, 0.2, RED);
    side.panel([[-4.35, high + 0.6], [4.35, high + 0.6], [0, high + 3.3]], -3, 0.5, RED).panel([[-3.3, high + 0.8], [3.3, high + 0.8], [0, high + 2.85]], 0.5, 0.54, wall);
    side.box(1.1, 1.2, 0.16, 0, high + 1, 0.6, RED).box(0.7, 0.8, 0.1, 0, high + 1.2, 0.72, GOLD);
  }
  for (const x of [-5, 5]) f.box(1, 2.6, 0.8, x, high + 6, 0, RED);
}

/** St. Katharinen, 1681: a hall with pointed windows, and a tower of 54 m (well-known) in the middle of the north side */
export function* katharinen(k: Kit, [outline]: Outlines): Generator<void> {
  const [wall, eaves, ridge] = ['#e3d8c6', 14, 25.5];
  const ring = ringOf(outline);
  k.prism(ring, 0, eaves, wall, { top: '#77746f' });
  for (const side of k.fronts(ring)) {
    yield;
    if (side.width < 2) {
      // The buttresses are only as wide as this on the plan.
      side.box(side.width + 0.1, eaves + 0.02, 0.14, 0, 0, 0.02, RED);
      continue;
    }
    side.box(side.width, 0.5, 0.36, 0, eaves - 0.4, 0.1, RED).box(side.width, 1, 0.16, 0, 0, 0.06, RED);
    const count = Math.max(1, Math.round(side.width / 5.6));
    for (const x of spread(count, -side.width / 2, side.width / 2)) side.window(x, 3.4, 0.02, Math.min(2.3, side.width * 0.5), 8.2, { arch: 'pointed', frame: RED, edge: 0.3, deep: 0.2, bars: [0.57, 1] });
  }
  yield;
  // The axis goes from the front in the west to the round end in the east.
  const f = k.at(1174, 0, 589.4, Math.atan2(20.4, 39.8));
  f.prism([[-20.6, 9], [-20.6, -9], [14, -9], [21, -4.6], [21.5, 4.6], [14, 9]], eaves - 0.3, eaves + 0.35, RED);
  f.loft([[-20.5, 9.5], [-20.5, -9.5], [14, -9.5], [21.4, -4.6], [21.8, 4.6], [14, 9.5]], eaves + 0.3, [[-20.5, 0.01], [-20.5, -0.01], [12, -0.01], [13, -0.01], [13, 0.01], [12, 0.01]], ridge, SLATE, 'roof');
  f.face([[-20.6, eaves, 9.5], [-20.6, eaves, -9.5], [-20.6, ridge, 0]], [-1, 0, 0], wall);
  const west = f.front([-20.7, 9], [-20.7, -9]);
  for (const s of [-1, 1]) west.beam(s * 9.6, eaves, 0, ridge + 0.4, -0.2, RED, 0.5, 0.4);
  west.window(0, eaves + 2, 0.02, 1.6, 3.6, { arch: 'pointed', frame: RED });
  west.window(0, 0.1, 0.12, 2.6, 5, { arch: 'round', frame: RED, edge: 0.6, deep: 0.4, bars: [0.65, 1.2] });
  yield;
  const [x, z, half] = [1167.6, 577.4, 4.45];
  const t = k.at(x, 0, z, Math.atan2(4.1, 7.9));
  t.prism(rect(-half, -half, half, half), eaves, 27, wall, { top: '#77746f' });
  for (const [n, side] of t.fronts(rect(-half, -half, half, half)).entries()) {
    yield;
    for (const s of [-1, 1]) side.box(0.8, 27, 0.2, s * (half - 0.36), 0, 0.06, RED);
    for (const y of [eaves, 20.4, 26.6]) side.box(2 * half + 0.5, 0.5, 0.5, 0, y, 0.1, RED);
    side.window(0, 15.2, 0.02, 1.6, 4, { arch: 'pointed', frame: RED });
    side.at(0, 23.6, 0.05).panel(regular(0, 0, 1.45, 20), 0, 0.1, '#e9e2d2', { layer: 'lamp' }).beam(0, 0, 0, 1.1, 0.1, '#26282b', 0.14, 0.03).beam(0, 0, 0.7, -0.3, 0.1, '#26282b', 0.16, 0.03);
    if (n === 0) side.window(0, 0.1, 0.1, 2.2, 4.4, { arch: 'round', frame: RED, edge: 0.5, deep: 0.35, bars: [0.55, 1.1] });
  }
  // The eight-sided bell storey with its gallery and the curved helmet
  const eight = (r: number) => regular(0, 0, r, 8, Math.PI / 8);
  for (const a of eight(5)) t.box(0.18, 1, 0.18, a[0] * 0.92, 27.1, a[1] * 0.92, RED);
  t.prism(eight(3.7), 27, 36.6, wall);
  for (const side of t.fronts(eight(3.7))) side.window(0, 29.4, 0.02, 1.3, 5, { arch: 'round', frame: RED, bars: [9, 0.4] });
  t.prism(eight(4.1), 36.4, 37, RED, { bottom: true });
  t.lathe([[3, 37], [4.1, 37], [3.9, 38.6], [2.9, 40.8], [1.7, 42]], 0, 0, SLATE, { count: 8, layer: 'roof' });
  t.prism(eight(1.55), 42, 45.4, wall).prism(eight(1.9), 45.3, 45.7, RED, { bottom: true });
  for (const side of t.fronts(eight(1.55))) side.window(0, 42.5, 0.02, 0.6, 2.3, { arch: 'round', frame: null });
  t.lathe([[1, 45.7], [1.9, 45.7], [1.75, 46.8], [0.7, 48.2], [0.3, 50.6], [0, 52.4]], 0, 0, SLATE, { count: 8, layer: 'roof' });
  t.box(0.12, 2.2, 0.12, 0, 51.8, 0, GOLD).box(0.9, 0.12, 0.12, 0, 53, 0, GOLD);
}
