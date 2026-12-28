import type { Outlines } from './altstadt';
import { ringOf, spread, type Kit, type Ring } from './kit';

const [TRAVERTINE, LIGHT, ROOF] = ['#d3c3a0', '#e0d3b6', '#8d8a83'];

/**
 * IG Farben building of 1931, today the university: a curved body with six wings, 35 m high, all in travertine with flat rows
 * of windows. Plan from the map; height and eight storeys that get lower towards the top are published. Portico, rotunda and
 * the exact places of the windows are estimated.
 */
export function* igFarben(k: Kit, [plan]: Outlines): Generator<void> {
  const all = ringOf(plan);
  // The low round hall at the back belongs to the same plan.
  const isHall = ([x, z]: readonly [number, number]) => x > 305 && x < 331 && z < -785;
  const ring = all.filter((p) => !isHall(p));
  k.prism(ring, 0, 35, TRAVERTINE, { top: ROOF });
  yield;
  const hall = all.filter(isHall);
  k.prism([...hall, [331, -778], [308, -773]], 0, 9, TRAVERTINE, { top: ROOF });
  for (const wall of k.fronts(hall)) if (wall.width < 8) wall.window(0, 1, 0, wall.width * 0.8, 6.6, { frame: null, bars: [1.2, 1.6] });
  yield;
  for (const wall of k.fronts(ring)) {
    if (wall.width < 4) continue;
    // Between the wings lies the long body: its top storey, the archive, has no windows.
    const isBody = wall.width > 25;
    const places = spread(Math.floor((wall.width - 1) / 3.2), -wall.width / 2 + 0.5, wall.width / 2 - 0.5);
    let y = 0;
    for (let floor = 0; floor < 8; floor++) {
      const high = 4.6 - floor * 0.0643;
      if (floor < 7 || !isBody) for (const x of places) wall.window(x, y + 1.35, 0, 2.2, high - 2.2, { frame: null, bars: [1.1, 1.2] });
      y += high;
    }
    // A thin edge of stone in front of the flat roof
    wall.box(wall.width, 0.5, 0.16, 0, 34.5, 0.08, LIGHT);
    yield;
  }
  // The main door in the middle of the south side, behind four square pillars
  const south = k.fronts(ring).find((wall) => Math.abs(wall.width - Math.hypot(33.6, 7.7)) < 0.2);
  if (!south) return;
  for (const x of [-7.5, -2.5, 2.5, 7.5]) south.box(1.3, 7.4, 1.3, x, 0, 3.4, LIGHT);
  south.box(17.6, 1.2, 4.4, 0, 7.4, 2.2, LIGHT);
  south.box(17.6, 0.12, 4.4, 0, 0, 2.2, LIGHT);
  for (const x of [-5, 0, 5]) south.box(2.6, 5, 0.1, x, 0.1, 0.06, '#5d4a35');
  yield;
}

/**
 * Deutsche Bank Park: a bowl behind a row of pillars and a white roof of membrane with an opening above the pitch. The line of
 * the map is 250 m long and 32 m high; the opening, the pillars and the heights of the parts are estimated.
 */
export function* stadium(k: Kit, [plan]: Outlines): Generator<void> {
  const outer = ringOf(plan);
  const [x, z] = [0, 1].map((n) => outer.reduce((sum, p) => sum + p[n] / outer.length, 0));
  const scaled = (s: number): Ring => outer.map(([a, b]) => [x + (a - x) * s, z + (b - z) * s] as const);
  const [walls, back, inner] = [scaled(0.94), scaled(0.93), scaled(0.42)];
  k.prism(walls, 0, 7, '#b9bab6', { top: null });
  k.loft(walls, 7, scaled(0.985), 21, '#9fa5a7');
  yield;
  // Steps for the visitors, down to the pitch, which shows only through the opening
  k.loft([...inner].reverse(), 1.2, [...back].reverse(), 22, '#6f7477');
  k.flat(inner, 1.2, '#5c8a48');
  yield;
  // The membrane from both sides: down at the edge, up at the ring around the opening
  k.loft(scaled(0.995), 24.5, scaled(0.5), 32, '#eef0ee');
  outer.forEach((_, n) => {
    const m = (n + 1) % outer.length;
    const [low, high] = [scaled(0.995), scaled(0.5)];
    k.face([[low[n][0], 24.3, low[n][1]], [low[m][0], 24.3, low[m][1]], [high[m][0], 31.8, high[m][1]], [high[n][0], 31.8, high[n][1]]], [0, -1, 0], '#cfd3d2');
  });
  yield;
  for (const wall of k.fronts(outer)) if (wall.width > 8) wall.box(0.9, 24.4, 0.9, 0, 0, -1.4, '#d8dad8');
  yield;
}
