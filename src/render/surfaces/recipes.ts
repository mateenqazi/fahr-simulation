import { layers, makeNoise } from './noise';
import { paintPixels, type Sample } from './pixels';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const grey = (v: number, r = 0, g = 0, b = 0): Sample['color'] => [v + r, v + g, v + b];

/** Tar with small stones of different brightness. */
function asphalt() {
  const noise = makeNoise(11);
  return paintPixels(1024, 4, (u, v) => {
    const stones = noise(u * 340, v * 340, 340);
    const fine = noise(u * 610 + 9, v * 610, 610);
    const wide = layers(noise, u, v, 4, 4);
    const stone = step(0.55, 0.85, stones);
    // Bright stones would flicker under a moving car.
    const grain = layers(noise, u, v, 14, 3);
    const c = 95 + (wide - 0.5) * 36 + (grain - 0.5) * 21 + stone * 18 + (fine - 0.5) * 17;
    // Procedural wear only. Periodic fields keep opposite tile edges continuous.
    const patch = step(0.69, 0.73, wide);
    const seam = (1 - step(0.002, 0.009, Math.abs(wide - 0.69))) * step(0.35, 0.6, grain);
    return {
      height: stone * 2.2 + fine * 1.1 - seam * 2.6 + patch * 0.7,
      color: grey(c - seam * 26 - patch * 12, 1, 0, -1),
      rough: 0.83 + grain * 0.15 - stone * 0.18 - patch * 0.09,
    };
  });
}

/** Square concrete slabs in shifted rows, as on German pavements. */
function paving() {
  const noise = makeNoise(23);
  const rows = 8;
  return paintPixels(1024, 2.8, (u, v) => {
    const row = Math.floor(v * rows);
    const across = u * rows + (row % 2) * 0.5;
    const column = Math.floor(across) % rows;
    const edge = Math.min(across % 1, 1 - (across % 1), (v * rows) % 1, 1 - ((v * rows) % 1));
    const joint = 1 - step(0.012, 0.035, edge);
    const tint = noise(column * 3.7 + 0.5, row * 5.3 + 0.5, 64);
    const wide = layers(noise, u, v, 6, 4);
    const fine = noise(u * 400, v * 400, 400);
    const c = 153 + (tint - 0.5) * 23 + (wide - 0.5) * 24 + (fine - 0.5) * 22 - joint * 51;
    return { height: -joint * 5 + fine * 0.5 + tint * 0.8, color: grey(c, 3, 0, -7), rough: 0.9 };
  });
}

/** Grey granite, a little warmer or bluer from stone to stone */
function granite(tint: number, warm: number, fine: number): Sample['color'] {
  const c = 122 + (tint - 0.5) * 46 + (fine - 0.5) * 26;
  return [c + warm * 9, c + warm * 2, c - warm * 7];
}

/** Kleinpflaster: cut granite stones of 9 to 10 cm in arcs, as in most paved streets. v runs along the road. */
function sett() {
  const noise = makeNoise(97);
  const [arcs, rows, metres] = [2, 25, 2.5];
  const [wide, size] = [metres / arcs, metres / rows];
  // The arc is a part of a circle that rises by a quarter of its width.
  const radius = wide * 0.625;
  const half = Math.asin(wide / 2 / radius);
  const across = Math.round((2 * half * radius) / size);
  return paintPixels(1024, metres, (u, v) => {
    const column = Math.floor(u * arcs);
    const x = ((u * arcs) % 1 - 0.5) * wide;
    const angle = Math.asin(x / radius);
    // The stones are not exactly equal, so the joints are a little crooked.
    const bend = (noise(u * 40, v * 40, 40) - 0.5) * 0.016;
    const up = (v * metres - (Math.cos(angle) - Math.cos(half)) * radius + bend + metres) / size;
    const row = Math.floor(up) % rows;
    const shift = noise(row * 5.7 + 0.5, column * 9.1 + 0.5, 256) * 0.5 + (row % 2) * 0.5;
    const over = ((angle + half) / (2 * half)) * across + shift + bend * 6;
    const stone = Math.floor(over);
    // Distance to the joint in millimetres
    const edge = Math.min(over % 1, 1 - (over % 1), up % 1, 1 - (up % 1)) * size * 1000;
    const top = step(3, 13, edge);
    const id = row * 3.3 + column * 71 + 0.5;
    const tint = noise(stone * 6.1 + 0.5, id, 512);
    const warm = noise(stone * 4.3 + 0.5, id + 90, 512);
    const fine = noise(u * 420, v * 420, 420);
    const [r, g, b] = granite(tint, warm, fine);
    const j = 62 + fine * 22;
    return { height: top * 6 + tint * 2 + fine * 0.7, color: [mix(j, r, top), mix(j - 3, g, top), mix(j - 9, b, top)], rough: mix(0.95, 0.72 + fine * 0.12, top) };
  });
}

/** Old round stones of about 16 by 20 cm in rows across the road */
function cobble() {
  const noise = makeNoise(103);
  const [columns, rows, metres] = [12, 15, 2.4];
  return paintPixels(512, metres, (u, v) => {
    const bend = noise(u * 24, v * 24, 24) - 0.5;
    const up = v * rows + bend * 0.22 + rows;
    const row = Math.floor(up) % rows;
    const over = u * columns + noise(row * 7.3 + 0.5, 3.5, 64) + bend * 0.2;
    const stone = Math.floor(over) % columns;
    const [x, y] = [Math.min(over % 1, 1 - (over % 1)) * 200, Math.min(up % 1, 1 - (up % 1)) * 160];
    const round = step(4, 48, Math.min(x, y, Math.hypot(x, y) * 0.6));
    const tint = noise(stone * 5.1 + 0.5, row * 3.7 + 0.5, 128);
    const warm = noise(stone * 8.7 + 0.5, row * 2.9 + 40.5, 128);
    const fine = noise(u * 380, v * 380, 380);
    const [r, g, b] = granite(tint, warm, fine);
    const top = step(0, 0.35, round);
    return { height: round * 16 + tint * 4 + fine * 0.8, color: [mix(58, r, top), mix(53, g, top), mix(45, b, top)], rough: mix(0.95, 0.7, top) };
  });
}

/** Grey concrete blocks of 20 by 10 cm in shifted rows, as on paved roads and parking places */
function blocks() {
  const noise = makeNoise(109);
  const [columns, rows] = [10, 20];
  return paintPixels(512, 2, (u, v) => {
    const row = Math.floor(v * rows);
    const over = u * columns + (row % 2) * 0.5;
    const block = Math.floor(over) % columns;
    const edge = Math.min(Math.min(over % 1, 1 - (over % 1)) * 200, Math.min((v * rows) % 1, 1 - ((v * rows) % 1)) * 100);
    const top = step(1.5, 6, edge);
    const tint = noise(block * 5.3 + 0.5, row * 4.1 + 0.5, 128);
    const wide = layers(noise, u, v, 4, 3);
    const fine = noise(u * 400, v * 400, 400);
    const c = 134 + (tint - 0.5) * 26 + (wide - 0.5) * 24 + (fine - 0.5) * 24;
    return { height: top * 4 + tint * 0.8 + fine * 0.6, color: grey(mix(78, c, top), 2, 0, -5), rough: 0.88 };
  });
}

function grass() {
  const noise = makeNoise(37);
  return paintPixels(1024, 5, (u, v) => {
    const wide = layers(noise, u, v, 5, 4);
    const blades = noise(u * 420, v * 170, 1 << 14) * 0.5 + noise(u * 190, v * 460 + 3, 1 << 14) * 0.5;
    const light = 0.6 + blades * 0.65;
    const dry = step(0.55, 0.75, wide);
    return {
      height: blades * 14,
      color: [mix(65, 87, dry) * light, mix(96, 108, dry) * light, mix(48, 57, dry) * light],
      rough: 0.95,
    };
  });
}

function plaster() {
  const noise = makeNoise(41);
  return paintPixels(512, 2.5, (u, v) => {
    const grain = noise(u * 180, v * 180, 180);
    const fine = noise(u * 300, v * 300 + 7, 300);
    const wide = layers(noise, u, v, 3, 4);
    const c = 226 + (wide - 0.5) * 34 + (grain - 0.5) * 16;
    return { height: grain * 1.6 + fine * 0.9, color: grey(c), rough: 0.92 };
  });
}

/** Bricks in a running bond. */
function brick() {
  const noise = makeNoise(53);
  const [columns, rows] = [8, 24];
  return paintPixels(1024, 2, (u, v) => {
    const row = Math.floor(v * rows);
    const across = u * columns + (row % 2) * 0.5;
    const column = Math.floor(across) % columns;
    const sideways = Math.min(across % 1, 1 - (across % 1)) * (2000 / columns);
    const upright = Math.min((v * rows) % 1, 1 - ((v * rows) % 1)) * (2000 / rows);
    const joint = 1 - step(4, 7, Math.min(sideways, upright));
    const tint = noise(column * 7.3 + 0.5, row * 3.1 + 0.5, 128) - 0.5;
    const fine = noise(u * 300, v * 300, 300) - 0.5;
    const b: Sample['color'] = [168 + tint * 60 + fine * 26, 92 + tint * 44 + fine * 20, 72 + tint * 30 + fine * 16];
    const m = 178 + fine * 24;
    return {
      height: -joint * 7 + fine * 1.4,
      color: [mix(b[0], m, joint), mix(b[1], m - 4, joint), mix(b[2], m - 12, joint)],
      rough: 0.9,
    };
  });
}

/** Overlapping clay roof tiles; v runs down the roof. */
function roofTiles() {
  const noise = makeNoise(61);
  const [columns, rows] = [10, 8];
  return paintPixels(1024, 2.8, (u, v) => {
    const down = v * rows;
    const row = Math.floor(down);
    const across = u * columns + (row % 2) * 0.5;
    const column = Math.floor(across) % columns;
    const x = across % 1;
    const y = down % 1;
    const wave = Math.sin(x * Math.PI);
    const tint = noise(column * 5.9 + 0.5, row * 4.7 + 0.5, 128) - 0.5;
    const wide = layers(noise, u, v, 4, 4) - 0.5;
    const shade = step(0, 0.12, y) * (0.72 + 0.28 * step(0, 0.35, wave));
    const c = 200 * shade * (1 + tint * 0.28 + wide * 0.35);
    return { height: wave * 28 + y * 22, color: grey(c), rough: 0.82 };
  });
}

function bark() {
  const noise = makeNoise(71);
  return paintPixels(256, 0.8, (u, v) => {
    const ridge = Math.abs(layers(noise, u, v * 0.25, 12, 3) - 0.5) * 2;
    const c = 62 + ridge * 90;
    return { height: ridge * 18, color: [c, c * 0.88, c * 0.74], rough: 0.95 };
  });
}

function hedge() {
  const noise = makeNoise(83);
  return paintPixels(512, 1.2, (u, v) => {
    const leaves = noise(u * 60, v * 60, 60) * 0.6 + noise(u * 130, v * 130, 130) * 0.4;
    const light = 0.35 + leaves * 0.95;
    return { height: leaves * 40, color: [58 * light, 92 * light, 40 * light], rough: 0.85 };
  });
}

const white: [number, number, number] = [255, 255, 255];

/** Small cushions with folds between them */
function leather() {
  const cells = 26;
  const noise = makeNoise(71);
  return paintPixels(384, 0.07, (u, v) => {
    let [near, second] = [9, 9];
    const [cx, cy] = [Math.floor(u * cells), Math.floor(v * cells)];
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cy - 1; j <= cy + 1; j++) {
        const far = Math.hypot(i + 0.15 + 0.7 * noise(i, j, cells) - u * cells, j + 0.15 + 0.7 * noise(i + 9, j + 5, cells) - v * cells);
        if (far < near) [near, second] = [far, near];
        else if (far < second) second = far;
      }
    return { height: Math.min(1, (second - near) * 2.6) * 0.42, color: white, rough: 0.65 };
  });
}

/** Fine irregular grain, as on the top of a dashboard */
function softPlastic() {
  const noise = makeNoise(72);
  return paintPixels(256, 0.06, (u, v) => ({ height: (noise(u * 46, v * 46, 46) + noise(u * 110, v * 110, 110) * 0.5) * 0.5, color: white, rough: 0.85 }));
}

function cloth() {
  return paintPixels(128, 0.03, (u, v) => {
    const [x, y] = [u * 16, v * 16];
    const over = (Math.floor(x) + Math.floor(y)) % 2 === 0;
    return { height: Math.abs(Math.sin((over ? x : y) * Math.PI)) * 0.5, color: white, rough: 0.95 };
  });
}

/** Very fine lines from left to right */
function brushed() {
  const noise = makeNoise(73);
  return paintPixels(256, 0.05, (u, v) => ({ height: noise(u * 4, v * 128, 128) * 0.12, color: white, rough: 0.4 }));
}

/** How each surface is made. All of them come out the same on every computer. */
export const RECIPES = { asphalt, paving, sett, cobble, blocks, grass, plaster, brick, roofTiles, bark, hedge, leather, softPlastic, cloth, brushed };
export type SurfaceName = keyof typeof RECIPES;
