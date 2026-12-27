import { SLATE, type Outlines } from './altstadt';
import { rect, regular, ringOf, spread, type Kit, type Ring } from './kit';

/** Half of a round roof as a line of corners, from the right foot over the top to the left one */
const arc = (half: number, foot: number, top: number, steps = 14): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, n) => [half * Math.cos((Math.PI * n) / steps), foot + (top - foot) * Math.sin((Math.PI * n) / steps)]);

/** A round roof along z with ribs, and glass in the middle as in all large stations */
function vault(k: Kit, x: number, half: number, foot: number, top: number, from: number, to: number, paint: string, ribs: number) {
  const line = arc(half, foot, top);
  for (let n = 0; n < line.length - 1; n++) {
    const [[ax, ay], [bx, by]] = [line[n], line[n + 1]];
    const isGlass = n > 3 && n < line.length - 5;
    k.face([[x + ax, ay, from], [x + bx, by, from], [x + bx, by, to], [x + ax, ay, to]], [ax + bx, half, 0], isGlass ? '#8a5f50' : paint, isGlass ? 'glass' : 'roof', isGlass ? [[0, from], [half / 7, from], [half / 7, to], [0, to]] : undefined);
  }
  const wide = line.map(([a, b]): [number, number] => [a * 1.012, foot + (b - foot) * 1.03]);
  for (let r = 0; r <= ribs; r++) {
    const z = from + ((to - from) * r) / ribs;
    for (let n = 0; n < line.length - 1; n++) k.face([[x + wide[n][0], wide[n][1], z - 0.25], [x + wide[n + 1][0], wide[n + 1][1], z - 0.25], [x + wide[n + 1][0], wide[n + 1][1], z + 0.25], [x + wide[n][0], wide[n][1], z + 0.25]], [line[n][0] + line[n + 1][0], half, 0], '#6f777a');
  }
}

/** The glass at the end of a round roof, looking to z */
function lunette(k: Kit, x: number, half: number, foot: number, top: number, z: number, frame: string, bars: [number, number]) {
  const line = arc(half, foot, top);
  const inner = arc(half * 0.95, foot, foot + (top - foot) * 0.94);
  const glass = { r: bars[0] / 8, g: bars[0] / 8, b: bars[1] / 8 };
  const paint = '#' + [0.62, glass.g, glass.b].map((v) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0')).join('');
  for (let n = 0; n < inner.length - 1; n++) {
    const [a, b] = [inner[n], inner[n + 1]];
    k.face([[x + a[0], a[1], z], [x + b[0], b[1], z], [x + b[0], foot, z], [x + a[0], foot, z]], [0, 0, 1], paint, 'glass', [a, b, [b[0], foot], [a[0], foot]]);
    const [c, d] = [line[n], line[n + 1]];
    k.face([[x + a[0], a[1], z + 0.4], [x + b[0], b[1], z + 0.4], [x + d[0], d[1], z + 0.4], [x + c[0], c[1], z + 0.4]], [0, 0, 1], frame);
    k.face([[x + a[0], a[1], z], [x + b[0], b[1], z], [x + b[0], b[1], z + 0.4], [x + a[0], a[1], z + 0.4]], [-a[0], -a[1] + foot, 0], frame);
  }
}

/**
 * Hauptbahnhof, 1888: the entrance hall with its large arch of glass between two towers, Atlas with the globe above the clock,
 * wings of three storeys, and behind them five round roofs. The three old ones are 56 m wide, 186 m long and 28 m high, those from
 * 1924 at the sides are 31 m wide (well-known numbers); together they are exactly as wide as the ground plan.
 */
export function* hauptbahnhof(k: Kit, [outline]: Outlines): Generator<void> {
  const [wall, stone] = ['#d9c9a8', '#c4b08c'];
  const ring = ringOf(outline);
  k.prism(ring, 0, 9.6, wall, { top: '#6f7375' });
  // x to the right (north), z to the Kaiserstraße; 0 is the front of the entrance hall
  const f = k.at(76.5, 0, 1249.5, Math.atan2(0.853, -0.521));
  yield;
  for (const side of k.fronts(ring)) {
    yield;
    if (side.width < 3.4) continue;
    const count = Math.max(1, Math.min(40, Math.round(side.width / 4.6)));
    side.box(side.width, 0.6, 0.3, 0, 9.1, 0.1, stone);
    for (const x of spread(count, -side.width / 2, side.width / 2)) side.window(x, 1.5, 0.02, Math.min(2.6, side.width * 0.6), 5.8, { arch: 'round', frame: side.width > 9 ? null : stone, edge: 0.36, bars: [0.86, 1.1] });
  }
  yield;
  // Round roofs over the platforms, with the light glass ends to the south-west
  const [from, to] = [-243.4, -58];
  for (const [x, half, top] of [[0, 28, 28.6], [56, 28, 28.6], [-56, 28, 28.6], [100, 15.6, 20.5], [-100, 15.6, 20.5]]) {
    yield;
    vault(f, x, half - 0.4, 9.6, top, from, to, '#747b7d', half > 20 ? 7 : 5);
    lunette(f.at(x, 0, to), 0, half - 0.4, 9.6, top, 0.1, '#7f8584', [4, 3]);
    lunette(f.at(x, 0, from, Math.PI), 0, half - 0.4, 9.6, top, 0.1, '#7f8584', [4, 3]);
  }
  yield;
  // The wings: arches below, windows in pairs above, and a pavilion at each end
  for (const s of [-1, 1]) {
    const [inner, outer, front] = [29.5, 88, -24];
    const plan: Ring = rect(Math.min(s * inner, s * outer), front - 13, Math.max(s * inner, s * outer), front);
    f.prism(plan, 9.4, 17.6, wall, { top: '#6f7375' });
    const side = f.at((s * (inner + outer)) / 2, 0, front);
    const half = (outer - inner) / 2;
    side.box(2 * half, 0.5, 0.5, 0, 9.4, 0.2, stone).box(2 * half + 0.4, 0.8, 0.9, 0, 17, 0.2, stone);
    for (const x of spread(15, -half, half)) {
      side.window(x, 11, 0.02, 2, 4.8, { arch: 'round', frame: stone, edge: 0.4, deep: 0.2, bars: [0.67, 1] });
      side.box(0.5, 7.4, 0.3, x - half / 15, 9.6, 0.12, stone);
      side.box(3.9, 0.9, 0.3, x, 17.9, -0.1, stone);
    }
    const p = f.at(s * 95, 0, front + 1.6);
    f.prism(rect(s * 95 - 7.4, front - 12.6, s * 95 + 7.4, front + 1), 9.4, 21.4, wall, { top: '#6f7375' });
    const q = p.at(0, 0, -0.6);
    q.box(15.2, 0.9, 1, 0, 20.8, 0.2, stone);
    for (const x of [-4.4, 0, 4.4]) q.window(x, 11, 0.02, 2.4, 6.6, { arch: 'round', frame: stone, edge: 0.44, deep: 0.25, bars: [0.8, 1.1] });
    f.loft(rect(s * 95 - 7.4, front - 12.6, s * 95 + 7.4, front + 1), 21.6, rect(s * 95 - 4, front - 9, s * 95 + 4, front - 2.6), 26.6, SLATE, 'roof');
    f.flat(rect(s * 95 - 4, front - 9, s * 95 + 4, front - 2.6), 26.6, SLATE, 'roof');
  }
  yield;
  // The entrance hall
  const [low, crown] = [11.4, 29.4];
  f.prism(rect(-20, -34, 20, -1.4), 9.4, 21, wall, { top: null });
  vault(f, 0, 19.6, 17.5, 29.6, -58, -1.6, '#68706f', 5);
  const e = f.at(0, 0, -0.6);
  // The wall around the arch
  const arch = arc(12.6, 14.6, 26.4, 16);
  e.panel([[-20.4, 0], [20.4, 0], [20.4, 24.6], [15, crown - 0.4], [5, crown + 1], [-5, crown + 1], [-15, crown - 0.4], [-20.4, 24.6]], -1.4, 0, wall, { back: true });
  e.panel([[12.6, low], ...arch, [-12.6, low]], 0, 0.1, '#39444a');
  lunette(e, 0, 12.4, 14.6, 26.2, 0.16, stone, [2.05, 2.1]);
  e.window(0, low, 0.13, 24.4, 3.2, { frame: null, bars: [2.05, 1.6] });
  for (const x of [-10.2, -6.1, -2.05, 2.05, 6.1, 10.2]) e.box(0.34, x * x > 80 ? 9 : 13, 0.4, x, low, 0.3, stone);
  for (const [n, [ax, ay]] of arc(13.7, 14.6, 27.6, 18).entries()) if (n && n < 18) e.box(1.1, 1.1, 0.5, ax, ay - 0.55, 0.2, n % 2 ? stone : '#e4d6b6');
  e.box(41, 0.8, 1.1, 0, 10.2, 0.3, stone);
  // Three gates under a roof of glass and iron
  for (const x of [-8.4, 0, 8.4]) e.window(x, 0.1, 0.04, 6.2, 7.6, { arch: 'round', frame: stone, edge: 0.7, deep: 0.45, bars: [1.03, 1.5] });
  for (const x of [-16.6, 16.6]) e.window(x, 1.4, 0.04, 2.6, 6, { arch: 'round', frame: stone, edge: 0.5, deep: 0.3 });
  e.box(30, 0.3, 4.4, 0, 8.6, 2.4, '#48525a');
  for (const x of [-14.4, -4.8, 4.8, 14.4]) e.beam(x, 9, x, 11.4, 0.4, '#48525a', 0.16, 0.16);
  yield;
  // Two square towers with flat helmets beside the arch
  for (const s of [-1, 1]) {
    const x = s * 24.6;
    f.prism(rect(x - 4.4, -13, x + 4.4, 0.2), 0, 26.4, wall, { top: '#6f7375' });
    f.prism(rect(x - 4.9, -13.5, x + 4.9, 0.7), 25.6, 26.8, stone, { bottom: true });
    f.loft(rect(x - 4.6, -13.2, x + 4.6, 0.4), 26.8, rect(x - 2.2, -9, x + 2.2, -3.8), 31.4, SLATE, 'roof');
    f.prism(rect(x - 2, -8.8, x + 2, -4), 31.4, 32.2, stone);
    const t = f.at(x, 0, 0.2);
    for (const c of [-3.9, 3.9]) t.box(0.9, 26, 0.3, c, 0, 0.12, stone);
    for (const y of [9.4, 17.4]) t.box(9.2, 0.6, 0.6, 0, y, 0.2, stone);
    t.window(0, 1.2, 0.02, 2.8, 6.4, { arch: 'round', frame: stone, edge: 0.5, deep: 0.3 }).window(0, 11.2, 0.02, 2.6, 4.8, { arch: 'round', frame: stone, edge: 0.5, deep: 0.3 });
    for (const c of [-2, 0, 2]) t.window(c, 19, 0.02, 1.2, 5, { arch: 'round', frame: stone, edge: 0.24 });
    // Figures at the corners
    for (const c of [-3.8, 3.8]) t.lathe([[0.5, 26.8], [0.5, 27.6], [0.3, 28], [0.42, 29.2], [0.2, 29.7], [0.2, 30.1], [0, 30.2]], c, 0, '#7b8f83', { count: 6 });
  }
  // The clock between Day and Night
  e.box(8.4, 0.7, 1.5, 0, crown - 0.4, 0.4, stone);
  e.at(0, 27.9, 0.5).panel(regular(0, 0, 2, 24), -0.5, 0.2, '#e8d9a4').panel(regular(0, 0, 1.72, 24), 0.2, 0.24, '#f3efe0', { layer: 'lamp' }).beam(0, 0, 0, 1.45, 0.26, '#26282b', 0.17, 0.04).beam(0, 0, 0.95, -0.35, 0.26, '#26282b', 0.2, 0.04);
  for (const s of [-1, 1]) e.lathe([[0.9, 28.6], [0.9, 29.2], [0.5, 29.6], [0.7, 30.4], [0.25, 31], [0.3, 31.4], [0, 31.6]], s * 3.3, 0.7, '#7b8f83', { count: 8 });
  // Atlas carries the globe, helped by two figures for iron and steam.
  e.box(4.6, 1.4, 2.2, 0, crown + 0.9, -0.2, stone);
  for (const x of [-1.5, 0, 1.5]) e.lathe([[0.6, crown + 2.3], [0.42, crown + 3.4], [0.62, crown + 4.4], [0.2, crown + 4.9], [0.28, crown + 5.4], [0, crown + 5.6]], x, -0.2, '#6b8a7c', { count: 8 });
  e.lathe([[0, 35.2], [0.95, 35.6], [1.45, 36.6], [0.95, 37.6], [0, 38]].map(([r, y]): [number, number] => [r, y]), 0, -0.2, '#6b8a7c', { count: 14 });
}

/** Festhalle, 1909: a dome of steel, glass and copper, 40 m high (well-known), on a hall of light sandstone with four corner towers. OSM: green roof. */
export function* festhalle(k: Kit, [outline]: Outlines): Generator<void> {
  const [wall, stone, green] = ['#d8c8a8', '#bfae8c', '#6f9d86'];
  const ring = ringOf(outline);
  k.prism(ring, 0, 13.5, wall, { top: '#7b8781' });
  for (const side of k.fronts(ring)) {
    yield;
    if (side.width < 3.6) continue;
    side.box(side.width, 0.7, 0.5, 0, 12.9, 0.14, stone).box(side.width, 1.2, 0.2, 0, 0, 0.08, stone);
    const count = Math.max(1, Math.round(side.width / 5.4));
    for (const x of spread(count, -side.width / 2, side.width / 2)) {
      side.window(x, 2, 0.02, Math.min(3, side.width * 0.6), 9, { arch: 'round', frame: stone, edge: 0.4, deep: 0.2, bars: [1, 1.3] });
      side.box(0.6, 11.6, 0.32, x - side.width / count / 2 + 0.35, 1.2, 0.12, stone);
    }
  }
  yield;
  // z to the entrance in the north
  const f = k.at(-869.6, 0, 735, Math.atan2(-0.171, -0.985));
  // Arms of the hall to all sides, each with a round gable of glass
  for (const [x, z, turn, half, long, top] of [[0, 41, 0, 16, 20, 27], [0, -51, Math.PI, 18, 28, 27], [55.6, 0, Math.PI / 2, 17, 30, 25], [-55.6, 0, -Math.PI / 2, 17, 30, 25]]) {
    const arm = f.at(x, 0, z, turn);
    vault(arm, 0, half, 13.4, top, -long, -0.6, green, 3);
    arm.panel([[half + 1.6, 13], ...arc(half + 1.6, 14, top + 1.6), [-half - 1.6, 13]], -1.2, 0, wall, { back: true });
    lunette(arm, 0, half * 0.8, 14.4, top - 2, 0.05, stone, [2.2, 2.4]);
  }
  yield;
  // The drum and the dome with its ring of windows and the lantern
  f.lathe([[31.5, 13], [31.5, 21.5], [32.2, 21.6], [32.2, 22.6], [31, 22.7]], 0, 0, wall, { count: 32 });
  for (const [n, side] of f.fronts(regular(0, 0, 31.4, 32)).entries()) if (n % 2) side.window(0, 15.4, 0.1, 3.4, 4.8, { arch: 'round', frame: stone, edge: 0.3 });
  const dome = Array.from({ length: 8 }, (_, n): [number, number] => [30.8 * Math.cos((n / 8) * 1.32), 22.6 + 14 * Math.sin((n / 8) * 1.32) / Math.sin(1.155)]);
  f.lathe(dome.slice(0, 4), 0, 0, green, { count: 32, layer: 'roof' });
  f.lathe(dome.slice(3, 6), 0, 0, '#9fb9b4', { count: 32, layer: 'roof' });
  f.lathe(dome.slice(5), 0, 0, green, { count: 32, layer: 'roof' });
  const [tip] = dome.slice(-1);
  f.lathe([[tip[0], tip[1] - 0.4], [7.6, tip[1] + 0.6], [7.6, tip[1] + 2.4], [6, tip[1] + 3.2], [0, 40]], 0, 0, '#87a79a', { count: 20, layer: 'roof' });
  for (let n = 0; n < 16; n++) {
    const a = (n * Math.PI) / 8;
    for (let m = 0; m < dome.length - 1; m++) {
      const [[r0, y0], [r1, y1]] = [dome[m], dome[m + 1]];
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const put = (r: number, y: number, side: number): [number, number, number] => [r * 1.006 * c - side * 0.35 * s, y + 0.16, r * 1.006 * s + side * 0.35 * c];
      f.face([put(r0, y0, -1), put(r1, y1, -1), put(r1, y1, 1), put(r0, y0, 1)], [c, 0.4, s], '#527a68');
    }
  }
  yield;
  // Corner towers with their own small domes
  for (const x of [-26.5, 26.5]) for (const z of [-33, 31]) {
    f.prism(rect(x - 4.6, z - 4.6, x + 4.6, z + 4.6), 13, 28, wall);
    f.prism(rect(x - 5.1, z - 5.1, x + 5.1, z + 5.1), 27.4, 28.4, stone, { bottom: true });
    for (const side of f.fronts(rect(x - 4.6, z - 4.6, x + 4.6, z + 4.6))) for (const c of [-2.1, 2.1]) side.window(c, 17, 0.02, 1.6, 7.6, { arch: 'round', frame: stone, edge: 0.3, bars: [0.8, 1] });
    f.lathe([[4.7, 28.4], [4.5, 30.6], [3.2, 32.8], [1.2, 34], [1.2, 35.4], [0, 36.6]], x, z, green, { count: 16, layer: 'roof' });
  }
}

/** Großmarkthalle, 1928, today the entrance of the central bank: a long hall of brick and concrete, 220 by 50 m and 23.5 m high, between two higher heads */
export function* marketHall(k: Kit, [outline]: Outlines): Generator<void> {
  const [brick, concrete] = ['#9b8769', '#c6c0b3'];
  const ring = ringOf(outline);
  k.prism(ring, 0, 9, brick, { top: '#7a7a76' });
  // x along the hall to the east, z to the river
  for (const side of k.fronts(ring)) if (side.width > 20) for (const x of spread(Math.round(side.width / 7.3), -side.width / 2, side.width / 2)) side.window(x, 1.2, 0.03, 5.2, 6.4, { frame: concrete, edge: 0.2, bars: [1.04, 1.28] });
  const f = k.at(2858.4, 0, 987.6, 0.183);
  const [half, w] = [109, 25];
  f.prism(rect(-half, -w, half, w), 8.8, 20.4, brick, { top: null });
  yield;
  // 15 thin shells of concrete across the hall
  const bay = (2 * half) / 15;
  for (let n = 0; n < 15; n++) {
    const x = -half + bay * (n + 0.5);
    const line = arc(bay / 2, 20.4, 23.5, 6);
    for (let m = 0; m < 6; m++) f.face([[x + line[m][0], line[m][1], -w - 0.6], [x + line[m + 1][0], line[m + 1][1], -w - 0.6], [x + line[m + 1][0], line[m + 1][1], w + 0.6], [x + line[m][0], line[m][1], w + 0.6]], [line[m][0] + line[m + 1][0], 9, 0], '#9a9b96', 'roof');
  }
  yield;
  for (const [n, side] of f.fronts(rect(-half, -w, half, w)).entries()) {
    yield;
    if (n % 2) continue;
    side.box(2 * half, 0.5, 0.5, 0, 20.1, 0.1, concrete).box(2 * half, 0.4, 0.4, 0, 9, 0.1, concrete);
    for (const x of spread(15, -half, half)) {
      side.panel([[x + bay / 2, 20.3], ...arc(bay / 2, 20.3, 23.6, 6).map(([a, b]): [number, number] => [x + a, b]), [x - bay / 2, 20.3]], -0.4, 0.5, concrete);
      // A grid of concrete with small panes, as on the photographs
      side.window(x, 10, 0.04, bay - 2.4, 9.6, { frame: concrete, edge: 0.2, deep: 0.16, bars: [1.1, 1.2] });
    }
  }
  yield;
  // The two heads with their rows of windows; the west one is a little longer.
  for (const [x0, x1] of [[-126.8, -108.6], [108.6, 126.6]]) {
    const plan = rect(x0, -29, x1, 29);
    f.prism(plan, 0, 31.6, brick, { top: '#7a7a76' });
    for (const side of f.fronts(plan)) {
    yield;
      side.box(side.width + 0.3, 0.5, 0.4, 0, 31.2, 0.1, concrete);
      const count = Math.round(side.width / 3.4);
      for (const x of spread(count, -side.width / 2 + 0.6, side.width / 2 - 0.6)) for (const y of [1.6, 5.7, 9.8, 13.9, 18, 22.1, 26.2]) side.window(x, y, 0.03, 2, 2.4, { frame: null, bars: [0.66, 0.8] });
    }
  }
  yield;
  // The new entrance cuts through the hall: a block of glass that points to the street
  const cut: Ring = [[2768.4, 960.9], [2791.9, 951.5], [2827.7, 1023.6], [2806.4, 1034.1]];
  k.prism(cut, 9, 25.6, '#8fa6ad', { top: '#8b9295' });
  for (const side of k.fronts(cut)) for (const y of [0.4, 9.6, 14.8, 20]) for (const x of spread(Math.max(3, Math.round(side.width / 8)), -side.width / 2, side.width / 2)) side.window(x, y, 0.05, Math.min(7.6, side.width / 3.1), y < 1 ? 8.4 : 4.7, { frame: null, bars: [1.9, 2.4] });

}
