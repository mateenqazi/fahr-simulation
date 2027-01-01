/** Bound a scalar, by default to a normalised input or fraction. */
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** Move at most one non-negative step without overshooting in either direction. */
export const moveTowards = (value: number, target: number, step: number) =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Linear interpolation. Callers that need to prevent extrapolation clamp the fraction. */
export const lerp = (a: number, b: number, fraction: number) => a + (b - a) * fraction;

/** Ease between distinct endpoints, including descending ranges. */
export function smoothstep(from: number, to: number, value: number) {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}
