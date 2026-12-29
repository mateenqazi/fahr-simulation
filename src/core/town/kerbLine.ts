import type { Point } from './geometry';
import type { Network, Road } from './network';

/** The edge of the road is found up to so many metres beside the edge of the straight road: the corners of a street mouth are round. */
const WIDE = 7;
const STEP = 0.25;

/** The edge of the road on this side (1 is right) of a place on the centre line: a walk outwards */
function edgeOf(network: Network, road: Road, metres: number, side: number): Point | null {
  if (metres < 0 || metres > road.path.length) return null;
  const at = (right: number) => road.path.beside(metres, side * right);
  let low = road.half - 0.3;
  if (!network.onRoad(at(low))) return null;
  while (network.onRoad(at(low + STEP))) if ((low += STEP) > road.half + WIDE) return null;
  let high = low + STEP;
  for (let k = 0; k < 8; k++) {
    const middle = (low + high) / 2;
    if (network.onRoad(at(middle))) low = middle;
    else high = middle;
  }
  const { x, z } = at(low);
  return { x, z };
}

/** The kerb there and its direction, with the pavement on the right; null where it bends too much or where another street is behind it */
export function kerbBeside(network: Network, road: Road, metres: number, side: number): (Point & { heading: number }) | null {
  const [middle, before, behind] = [0, -1.2, 1.2].map((s) => edgeOf(network, road, metres + s, side));
  if (!middle || !before || !behind) return null;
  const [a, b] = side > 0 ? [before, behind] : [behind, before];
  // On a straight kerb, both are 2.4 m apart. Around a corner they may be a little farther.
  if (Math.hypot(b.x - a.x, b.z - a.z) > 4) return null;
  const heading = Math.atan2(b.x - a.x, a.z - b.z);
  const beside = (right: number) => ({ x: middle.x + Math.cos(heading) * right, z: middle.z + Math.sin(heading) * right });
  return network.onRoad(beside(-0.4)) && [0.3, 1, 1.8].every((right) => !network.onRoad(beside(right))) ? { ...middle, heading } : null;
}
