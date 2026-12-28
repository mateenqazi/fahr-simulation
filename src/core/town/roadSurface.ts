import { seeded } from '../random';
import { placeOn } from './crossings';
import type { Point } from './geometry';
import type { Road } from './network';
import type { RoadSurface, SurfaceSection } from './roadTags';
import type { Town } from './Town';

type Feature = Point & { kind: 'patch' | 'manhole' | 'drain'; w: number; d: number; turn: number; sin: number; cos: number; metres: number };
const cache = new WeakMap<Road, Feature[]>();

/** Generated road furniture shared by the renderer and tyre contacts, independent of tile loading. */
export function surfaceFeatures(road: Road, town: Town) {
  const saved = cache.get(road);
  if (saved) return saved;
  const features: Feature[] = [];
  cache.set(road, features);
  const { path, links } = road;
  const from = links[0].from.reach + 5, to = path.length - links[0].to.reach - 5;
  if (to - from < 20) return features;
  const random = seeded(703 + road.id);
  const add = (kind: Feature['kind'], at: number, side: number, w: number, d: number) => {
    const p = placeOn(road, at);
    for (const zebra of town.walkwaysNear(p, 7)) if (zebra.road === road && Math.abs(zebra.metres - at) < 6) return;
    // Tar is only repaired with tar. The number before stays the same, so that nothing else moves.
    if (kind === 'patch' && isPaved(town.tags?.surfaceAt(road, at))) return;
    const turn = -path.pose(at).heading;
    features.push({ metres: at, kind, w, d, turn, sin: Math.sin(turn), cos: Math.cos(turn), x: p.x + p.across.x * side, z: p.z + p.across.z * side });
  };
  if (random() < 0.7) add('patch', from + random() * (to - from), (random() < 0.5 ? -1 : 1) * road.half / 2, 1 + random(), 2 + random() * 3);
  add('manhole', from + random() * (to - from), random() < 0.5 ? -1.6 : 1.4, 0.72, 0.72);
  for (const side of [-1, 1]) for (const s of [from + 5, to - 5]) add('drain', s, side * (road.half - 0.24), 0.42, 0.42);
  return features;
}

/** Estimated height changes in metres. Only the road outline is mapped. */
export function surfaceHeight(p: Point, features: readonly Feature[]) {
  for (const f of features) {
    const x = p.x - f.x, z = p.z - f.z;
    if (f.kind === 'manhole') {
      if (x * x + z * z < 0.36 ** 2) return -0.017;
    } else if (Math.abs(x * f.cos - z * f.sin) < f.w / 2 && Math.abs(z * f.cos + x * f.sin) < f.d / 2)
      return f.kind === 'patch' ? 0.011 : -0.022;
  }
  return 0;
}

/** Is it something else than smooth or old asphalt? */
export const isPaved = (section?: SurfaceSection) => !!section && section.surface !== 'asphalt';

/** How uneven each surface is, from 0 to 1, and its grip compared with asphalt, dry and wet. All are estimates: the map has no measurements. */
const FEEL: Record<RoadSurface, { rough: number; dry: number; wet: number }> = {
  asphalt: { rough: 0, dry: 1, wet: 1 },
  sett: { rough: 0.45, dry: 0.94, wet: 0.82 },
  cobble: { rough: 0.85, dry: 0.9, wet: 0.76 },
  paving: { rough: 0.18, dry: 0.98, wet: 0.93 },
  concrete: { rough: 0.08, dry: 1, wet: 0.97 },
  loose: { rough: 0.5, dry: 0.82, wet: 0.8 },
};

/** The surface below a point. Undefined is smooth asphalt, on almost all roads and in every town without tags. */
export function surfaceUnder(p: Point, town: Town): SurfaceSection | undefined {
  const { tags, network } = town;
  if (!tags) return undefined;
  const { road, along } = network.locate(p);
  const isNear = along < road.links[0].from.reach + 1 || along > road.path.length - road.links[0].to.reach - 1;
  const node = isNear ? network.junctionAt(p) : null;
  const section = node ? tags.surfaceOfNode(node) : tags.surfaceAt(road, along);
  return section && (section.surface !== 'asphalt' || section.rough) ? section : undefined;
}

/** From 0 for smooth asphalt to 1 for very bad cobblestones */
export const roughnessOf = (section?: SurfaceSection) => (section ? Math.min(1, FEEL[section.surface].rough + section.rough * 0.2) : 0);

/** The grip of the tyres here. `grip` is the one of asphalt in this weather; below 0.9, the road is wet. */
export function gripOn(section: SurfaceSection | undefined, grip: number) {
  if (!section) return grip;
  const { dry, wet } = FEEL[section.surface];
  return grip * (grip < 0.9 ? wet : dry);
}

/** The stones below one wheel, in metres: too small to be seen, but felt as a trembling. It depends only on the place. */
export const stoneHeight = ({ x, z }: Point, rough: number) =>
  rough * 0.0005 * (Math.sin(x * 31 + z * 17) + Math.sin(z * 37 - x * 13));

/** Slow waves of an old road, which lean the body to the side and forward, in radians */
export const swayOn = ({ x, z }: Point, rough: number) => ({
  roll: rough * 0.0035 * Math.sin(x * 1.9 + z * 1.3), pitch: rough * 0.0025 * Math.sin(z * 2.3 - x * 1.6 + 1),
});
