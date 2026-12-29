import { painted } from './ahead';
import { RECIPES, type SurfaceName } from './recipes';
import { toSurface, type Surface } from './surface';

export type { SurfaceName };

const made = new Map<SurfaceName, Surface>();

/** Every surface is made once, when it is needed first. What `paintAhead` has not finished is calculated here. */
export function surface(name: SurfaceName) {
  let s = made.get(name);
  if (!s) made.set(name, (s = toSurface(painted.get(name) ?? RECIPES[name]())));
  painted.delete(name);
  return s;
}
