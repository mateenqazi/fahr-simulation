import { isInside, type Block, type Town } from '../../../core/town';
import type { Business } from '../../../core/town/details';
import type { Side } from './plan';

/** Only label the building containing the mapped business. Prefer the shop closest to the window. */
export function businessAt(town: Town, block: Block, side: Side): Business | undefined {
  if (!town.details || !side.isFront || side.bays.length < 3) return;
  const s = (side.bays[0] + side.bays[1]) / 2;
  const window = { x: side.from.x + s * side.along.x, z: side.from.z + s * side.along.z };
  let best: Business | undefined, distance = 18;
  for (const shop of town.details.businesses.near(window, distance)) {
    const d = Math.hypot(shop.x - window.x, shop.z - window.z);
    if (d >= distance || !isInside(shop, block.outline)) continue;
    best = shop;
    distance = d;
  }
  return best;
}
