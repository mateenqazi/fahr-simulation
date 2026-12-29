/** Calculates the pictures of a material as plain numbers. Nothing here needs three.js, so a worker can do it. */
export interface Sample {
  /** Height in millimetres */
  height: number;
  /** 0 to 255 */
  color: [number, number, number];
  /** 0 mirror, 1 matt */
  rough: number;
}

/** The pictures of a surface before they are textures; see `Surface` for what the numbers mean. */
export interface Pixels {
  color: Uint8ClampedArray;
  shape: Uint8ClampedArray;
  size: number;
  metres: number;
  mean: number;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));

/** Calculates the pictures of a material: colour, bumps and roughness. */
export function paintPixels(size: number, metres: number, sample: (u: number, v: number) => Sample): Pixels {
  const heights = new Float32Array(size * size);
  const color = new Uint8ClampedArray(size * size * 4);
  const shape = new Uint8ClampedArray(size * size * 4);
  for (let y = 0, n = 0; y < size; y++)
    for (let x = 0; x < size; x++, n += 4) {
      const s = sample((x + 0.5) / size, (y + 0.5) / size);
      heights[n / 4] = s.height;
      color[n] = s.color[0];
      color[n + 1] = s.color[1];
      color[n + 2] = s.color[2];
      color[n + 3] = 255;
      shape[n + 3] = s.rough * 255;
    }
  let mean = 0;
  for (let n = 1; n < color.length; n += 4) mean += LINEAR[color[n]];
  mean /= size * size;
  const pixel = (metres * 1000) / size;
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0, n = 0; y < size; y++)
    for (let x = 0; x < size; x++, n++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) / (2 * pixel);
      const dy = (at(x, y - 1) - at(x, y + 1)) / (2 * pixel);
      const long = Math.hypot(dx, dy, 1);
      shape[n * 4] = (dx / long) * 127.5 + 127.5;
      shape[n * 4 + 1] = (dy / long) * 127.5 + 127.5;
      shape[n * 4 + 2] = (1 / long) * 127.5 + 127.5;
    }
  return { color, shape, size, metres, mean };
}
