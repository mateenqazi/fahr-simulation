import { DARK_RED, RED, SLATE, spire, type Outlines } from './altstadt';
import { rect, regular, ringOf, spread, type Kit } from './kit';

/** Dreikönigskirche, 1880: red sandstone in the style of the Middle Ages, and a slim tower of 81 m (well-known) on the bank of the Main */
export function* dreikoenig(k: Kit, [outline]: Outlines): Generator<void> {
  const ring = ringOf(outline);
  k.prism(ring, 0, 10, RED, { top: '#6d6660' });
  for (const side of k.fronts(ring)) if (side.width > 3) {
    side.box(side.width, 0.4, 0.4, 0, 9.7, 0.1, DARK_RED);
    for (const x of spread(Math.max(1, Math.round(side.width / 4.4)), -side.width / 2, side.width / 2)) side.window(x, 2.6, 0.02, 1.7, 5.8, { arch: 'pointed', frame: '#aa7a69', edge: 0.24, bars: [0.57, 1] });
  }
  yield;
  // x along the church to the east, z to the south; the tower stands in the west
  const f = k.at(1555.4, 0, 1253, -0.025);
  const [eaves, ridge] = [18, 31];
  f.prism(rect(4, -7, 40, 7), 9.8, eaves, RED, { top: null }).gable([[4, 7], [4, -7], [40, -7], [40, 7]], eaves, ridge, SLATE, { wall: RED });
  f.prism(rect(17, -13.6, 31, 13.6), 9.8, eaves, RED, { top: null }).gable([[31, 13.6], [17, 13.6], [17, -13.6], [31, -13.6]], eaves, ridge - 0.4, SLATE, { wall: RED });
  f.prism([[40, -6], [44, -3], [44, 3], [40, 6]], 9.8, eaves, RED).cone([[40, -6], [44, -3], [44, 3], [40, 6]], eaves, 38.5, ridge - 3, 0, SLATE);
  for (const side of [f.front([31, 13.6], [17, 13.6]), f.front([17, -13.6], [31, -13.6])]) {
    side.window(0, 11, 0.04, 5, 10, { arch: 'pointed', frame: '#aa7a69', edge: 0.4, deep: 0.25, bars: [0.83, 1.2] });
    for (const s of [-1, 1]) side.beam(s * 7, eaves - 0.2, 0, ridge, -0.3, DARK_RED, 0.5, 0.5);
  }
  for (const [a, b] of [[5, 16.5], [31.5, 39.5]]) for (const side of [f.front([a, -7], [b, -7]), f.front([b, 7], [a, 7])])
    for (const x of spread(Math.round(side.width / 4), -side.width / 2, side.width / 2)) side.window(x, 11, 0.04, 1.8, 5.6, { arch: 'pointed', frame: '#aa7a69', edge: 0.26, bars: [0.6, 1] });
  yield;
  const half = 4.1;
  f.prism(rect(-half, -half, half, half), 0, 41, RED);
  for (const [n, side] of f.fronts(rect(-half, -half, half, half)).entries()) {
    yield;
    for (const y of [10, 20.5, 30, 40.4]) side.box(2 * half + 0.4, 0.5, 0.5, 0, y, 0.1, DARK_RED);
    for (const s of [-1, 1]) side.box(1.1, 34, 0.9, s * (half - 0.5), 0, 0.4, RED).cone(rect(s * (half - 0.5) - 0.6, -0.1, s * (half - 0.5) + 0.6, 0.9), 34, s * (half - 0.5), 38, 0.2, DARK_RED, 'stone');
    side.window(0, 12, 0.02, 1.9, 6.6, { arch: 'pointed', frame: '#aa7a69', edge: 0.26 }).window(0, 31.4, 0.02, 2.6, 7.8, { arch: 'pointed', frame: '#aa7a69', edge: 0.34, deep: 0.25, bars: [1.3, 0.4] });
    side.at(0, 25.4, 0.05).panel(regular(0, 0, 1.4, 20), 0, 0.1, '#e9e2d2', { layer: 'lamp' }).beam(0, 0, 0, 1, 0.1, '#26282b', 0.14, 0.03).beam(0, 0, 0.65, 0.3, 0.1, '#26282b', 0.16, 0.03);
    if (n === 3) side.window(0, 0.1, 0.1, 2.6, 6, { arch: 'pointed', frame: DARK_RED, edge: 0.6, deep: 0.4, bars: [0.65, 1.4] });
    side.cone([[-3, 0.2], [3, 0.2], [0, -2.6]], 41, 0, 50, -1.4, RED, 'stone');
  }
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.cone(regular(x * (half - 0.5), z * (half - 0.5), 0.9, 6), 41, x * (half - 0.5), 49, z * (half - 0.5), DARK_RED, 'stone');
  spire(f, 0, 0, half - 0.2, 8, 41, 81);
}

/** Städel, 1878: a long front of light sandstone to the river, with a high middle part under a small dome and a pavilion at each end */
export function* staedel(k: Kit, [outline]: Outlines): Generator<void> {
  const [wall, stone] = ['#cfb995', '#b9a27d'];
  const ring = ringOf(outline);
  k.prism(ring, 0, 13.6, wall, { top: '#74787a' });
  for (const side of k.fronts(ring)) {
    yield;
    if (side.width < 1) continue;
    for (const [y, h, d] of [[0, 1.2, 0.2], [6.3, 0.5, 0.3], [12.9, 0.9, 0.6]]) side.box(side.width + 0.1, h, d, 0, y, d / 2 - 0.02, stone);
    if (side.width < 2.6) continue;
    const count = Math.max(1, Math.round(side.width / 4.2));
    for (const x of spread(count, -side.width / 2, side.width / 2)) {
      side.window(x, 1.8, 0.02, 1.7, 3.5, { frame: stone, edge: 0.3 }).window(x, 7.6, 0.02, 1.8, 4.4, { arch: 'round', frame: stone, edge: 0.34, deep: 0.2, bars: [0.6, 0.9] });
      side.box(0.5, 6, 0.26, x - side.width / count / 2 + 0.3, 6.8, 0.1, stone);
    }
  }
  yield;
  // z to the Main in the north-west
  const f = k.at(769.2, 0, 1683.7, Math.atan2(-0.594, -0.804));
  f.prism(rect(-7.6, -13, 7.6, -1.6), 13.4, 18.6, wall, { top: '#74787a' }).prism(rect(-8.1, -13.4, 8.1, -1.2), 18, 18.9, stone, { bottom: true });
  const middle = f.at(0, 0, -1.6);
  for (const x of [-4.8, 0, 4.8]) middle.window(x, 14.4, 0.02, 1.8, 2.9, { arch: 'round', frame: stone, edge: 0.3 });
  middle.panel([[-5, 18.9], [5, 18.9], [0, 21.4]], -2, 0.5, stone);
  f.prism(regular(0, -7.2, 4.6, 8, Math.PI / 8), 18.8, 21.4, wall);
  f.lathe([[5, 21.4], [4.6, 23.6], [3.4, 25.6], [1.5, 26.8], [1.5, 28.4], [0, 29.6]], 0, -7.2, '#5f6d6b', { count: 16, layer: 'roof' });
  for (const s of [-1, 1]) f.at(s * 5.6, 0, 1.4).lathe([[0.8, 0.1], [0.8, 0.9], [0.4, 1.2], [0.5, 2.4], [0.2, 2.8], [0.2, 3.1], [0, 3.2]], 0, 0, '#5f7a6c', { count: 8 });
  yield;
  for (const plan of [[[738.3, 1705.3], [747.7, 1698.3], [756.8, 1710.8], [747.5, 1717.8]], [[791.1, 1666.2], [800.1, 1659.5], [809.2, 1671.8], [800.3, 1678.5]]] as const) {
    k.prism(plan, 13.4, 15.2, wall, { top: null });
    const [x, z] = [(plan[0][0] + plan[2][0]) / 2, (plan[0][1] + plan[2][1]) / 2];
    k.loft(plan, 15.2, plan.map(([a, b]): [number, number] => [x + (a - x) * 0.55, z + (b - z) * 0.55]), 20, SLATE, 'roof').flat(plan.map(([a, b]): [number, number] => [x + (a - x) * 0.55, z + (b - z) * 0.55]), 20, SLATE, 'roof');
  }
}

/** The old castle of Höchst with its round tower: 49 m (well-known), white, with a baroque helmet of several storeys. The mapped plan has the round corner in which the tower stands. */
export function* hoechst(k: Kit, [outline]: Outlines): Generator<void> {
  const [white, x, z] = ['#ece6d8', -8281.9, 2251.6];
  const ring = ringOf(outline);
  k.prism(ring, 0, 12, white, { top: SLATE });
  for (const side of k.fronts(ring)) {
    yield;
    if (side.width < 2.4) continue;
    side.box(side.width, 0.4, 0.3, 0, 11.7, 0.1, RED);
    for (const y of [1.2, 5, 8.6]) for (const s of spread(Math.max(1, Math.round(side.width / 3.4)), -side.width / 2, side.width / 2)) side.window(s, y, 0.02, 1.2, 2, { frame: RED });
  }
  yield;
  k.gable([[-8295, 2248], [-8283.2, 2241], [-8279.2, 2250.5], [-8287.6, 2259.2]], 12, 19, SLATE, { wall: white });
  const t = k.at(x, 0, z);
  t.lathe([[3.7, 0], [3.5, 1.4], [3.5, 26.6], [4.1, 27.4], [4.1, 28.6], [3.6, 28.7]], 0, 0, white, { count: 24 });
  for (const [n, side] of t.fronts(regular(0, 0, 3.5, 12)).entries()) {
    yield;
    if (n % 3 === 0) for (const y of [13.6, 18.4, 23]) side.window(0, y, 0.12, 0.7, 1.4, { frame: RED, edge: 0.16 });
    side.window(0, 27.5, 0.62, 0.5, 0.8, { frame: null });
  }
  yield;
  // Three storeys of slate, each smaller than the one below
  t.lathe([[3, 28.6], [4, 28.6], [3.6, 30.4], [2.6, 32]], 0, 0, SLATE, { count: 16, layer: 'roof' });
  t.prism(regular(0, 0, 2.5, 8), 31.8, 36, white);
  t.lathe([[1.6, 36], [3, 36], [2.7, 37.6], [1.8, 39.2]], 0, 0, SLATE, { count: 16, layer: 'roof' });
  t.prism(regular(0, 0, 1.7, 8), 39, 42, white);
  t.lathe([[1.2, 42], [2.1, 42], [1.9, 43.4], [0.8, 44.8], [0.35, 46.4], [0, 48.6]], 0, 0, SLATE, { count: 16, layer: 'roof' });
  for (const [r, y] of [[2.5, 32.8], [1.7, 39.8]]) for (const side of t.fronts(regular(0, 0, r, 8))) side.window(0, y, 0.02, r * 0.4, r * 0.95, { arch: 'round', frame: null });
}
