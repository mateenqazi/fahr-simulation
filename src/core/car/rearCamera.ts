import { CAR } from './geometry';
import type { Spot } from './reversing';

/**
 * The camera above the number plate, as many cars have it: low, tilted down so that the bumper is just in the picture, and with a wide view.
 * It is a normal lens and not a fish eye. Height, tilt and angle are chosen to look right and are not those of a certain car.
 */
export const REAR_CAMERA = { height: 0.94, back: CAR.length / 2 - 0.02, tilt: 0.62, fov: 78, aspect: 960 / 508 };

/** Nearer to the lens than this in metres, nothing can be drawn. */
const NEAREST = 0.12;

/**
 * Where a place on the ground is in the picture: 0, 0 is the upper left corner and 1, 1 the lower right one. The picture is turned round like
 * a mirror, so the right side of the car is on the right. Null behind the lens.
 */
export function onPicture({ right, back }: Spot, up = 0): { x: number; y: number } | null {
  const { height, back: mount, tilt, fov, aspect } = REAR_CAMERA;
  const [away, down] = [back - mount, height - up];
  const deep = away * Math.cos(tilt) + down * Math.sin(tilt);
  if (deep < NEAREST) return null;
  const low = down * Math.cos(tilt) - away * Math.sin(tilt);
  const half = Math.tan((fov * Math.PI) / 360);
  return { x: 0.5 + right / deep / half / aspect / 2, y: 0.5 + low / deep / half / 2 };
}
