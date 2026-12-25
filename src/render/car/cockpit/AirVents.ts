import { BRONZE, pad } from './Cabin';
import type { Parts } from './InteriorMaterials';

/** Shrouded slot with recessed horizontal vanes and an adjustable thumb tab. */
export function addVent(parts: Parts, x: number, y: number, z: number, width: number, angle = 0) {
  const part = (w: number, h: number, d: number, dx: number, dy: number, dz: number) =>
    pad(w, h, d, 0.006).translate(dx, dy, dz).rotateY(angle).translate(x, y, z);
  parts.add('aluminium', '#726759', part(width + 0.006, 0.05, 0.028, 0, 0, -0.005));
  parts.add('rubber', '#050a0d', part(width, 0.044, 0.025, 0, 0, -0.001));
  for (const n of [-1, 0, 1]) parts.add('plastic', '#303b42', part(width - 0.009, 0.0032, 0.009, 0, n * 0.011, 0.011));
  parts.add('aluminium', BRONZE, part(0.028, 0.007, 0.015, 0, 0, 0.017));
  parts.add('rubber', '#0d1318', part(0.019, 0.0024, 0.003, 0, 0, 0.024));
}
