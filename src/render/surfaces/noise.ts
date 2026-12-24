import { seeded } from '../../core/random';

/** Smooth random hills that repeat: noise(x, y) is the same as noise(x + period, y). */
export function makeNoise(seed: number) {
  const random = seeded(seed);
  const table = Float32Array.from({ length: 65536 }, random);
  const at = (x: number, y: number, period: number) => {
    const i = ((x % period) + period) % period;
    const j = ((y % period) + period) % period;
    return table[(i * 157 + j * 113 + period * 31 + i * j * 7) & 65535];
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number, period: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = smooth(x - i);
    const v = smooth(y - j);
    const top = at(i, j, period) * (1 - u) + at(i + 1, j, period) * u;
    const low = at(i, j + 1, period) * (1 - u) + at(i + 1, j + 1, period) * u;
    return top * (1 - v) + low * v;
  };
}

/** Several layers of noise, from large to fine. u and v go from 0 to 1; the result too. */
export function layers(noise: ReturnType<typeof makeNoise>, u: number, v: number, period: number, count: number) {
  let sum = 0;
  let weight = 0;
  let strength = 1;
  for (let k = 0; k < count; k++) {
    sum += noise(u * period, v * period, period) * strength;
    weight += strength;
    strength *= 0.5;
    period *= 2;
  }
  return sum / weight;
}
