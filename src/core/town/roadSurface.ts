import { seeded } from '../random';
import { placeOn } from './crossings';
import type { Point } from './geometry';
import type { Road } from './network';
import type { Town } from './Town';

type Feature = Point & { kind: 'patch' | 'manhole' | 'drain'; w: number; d: number; turn: number; sin: number; cos: number };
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
    for (const zebra of town.crossingsNear(p, 7)) if (zebra.road === road && Math.abs(zebra.metres - at) < 6) return;
    const turn = -path.pose(at).heading;
    features.push({ kind, w, d, turn, sin: Math.sin(turn), cos: Math.cos(turn), x: p.x + p.across.x * side, z: p.z + p.across.z * side });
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
