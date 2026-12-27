import { layers, makeNoise } from './noise';
import { makeSurface, type Sample } from './surface';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const grey = (v: number, r = 0, g = 0, b = 0): Sample['color'] => [v + r, v + g, v + b];

/** Tar with small stones of different brightness. */
function asphalt() {
  const noise = makeNoise(11);
  return makeSurface(1024, 4, (u, v) => {
    const stones = noise(u * 340, v * 340, 340);
    const fine = noise(u * 610 + 9, v * 610, 610);
    const wide = layers(noise, u, v, 4, 4);
    const stone = step(0.55, 0.85, stones);
    // Bright stones would flicker under a moving car.
    const grain = layers(noise, u, v, 14, 3);
    const c = 84 + (wide - 0.5) * 36 + (grain - 0.5) * 21 + stone * 18 + (fine - 0.5) * 17;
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
  return makeSurface(1024, 2.8, (u, v) => {
    const row = Math.floor(v * rows);
    const across = u * rows + (row % 2) * 0.5;
    const column = Math.floor(across) % rows;
    const edge = Math.min(across % 1, 1 - (across % 1), (v * rows) % 1, 1 - ((v * rows) % 1));
    const joint = 1 - step(0.012, 0.035, edge);
    const tint = noise(column * 3.7 + 0.5, row * 5.3 + 0.5, 64);
    const wide = layers(noise, u, v, 6, 4);
    const fine = noise(u * 400, v * 400, 400);
    const c = 170 + (tint - 0.5) * 23 + (wide - 0.5) * 24 + (fine - 0.5) * 22 - joint * 51;
    return { height: -joint * 5 + fine * 0.5 + tint * 0.8, color: grey(c, 3, 0, -7), rough: 0.9 };
  });
}

function grass() {
  const noise = makeNoise(37);
  return makeSurface(1024, 5, (u, v) => {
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
  return makeSurface(512, 2.5, (u, v) => {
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
  return makeSurface(1024, 2, (u, v) => {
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
  return makeSurface(1024, 2.8, (u, v) => {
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
  return makeSurface(256, 0.8, (u, v) => {
    const ridge = Math.abs(layers(noise, u, v * 0.25, 12, 3) - 0.5) * 2;
    const c = 62 + ridge * 90;
    return { height: ridge * 18, color: [c, c * 0.88, c * 0.74], rough: 0.95 };
  });
}

function hedge() {
  const noise = makeNoise(83);
  return makeSurface(512, 1.2, (u, v) => {
    const leaves = noise(u * 60, v * 60, 60) * 0.6 + noise(u * 130, v * 130, 130) * 0.4;
    const light = 0.35 + leaves * 0.95;
    return { height: leaves * 40, color: [58 * light, 92 * light, 40 * light], rough: 0.85 };
  });
}

/** Every surface is calculated once, when it is needed first. */
const MAKERS = { asphalt, paving, grass, plaster, brick, roofTiles, bark, hedge };
const made = new Map<string, ReturnType<typeof makeSurface>>();
export function surface(name: keyof typeof MAKERS) {
  let s = made.get(name);
  if (!s) made.set(name, (s = MAKERS[name]()));
  return s;
}
