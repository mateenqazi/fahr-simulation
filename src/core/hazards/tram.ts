import { exitsByLane, laneInto, turnInto, type Link, type Town } from '../town';
import { ZEBRA } from '../town/crossings';
import { tracks } from '../town/transport.json';

const lines = new WeakMap<Town, Set<Link>>();
const mapped = new Map(tracks.map(track => [track.id, track]));
const rails = new WeakSet<Link>();
const stops = new WeakMap<Link, { name: string; along: number }>();
export const tramStop = (link: Link) => stops.get(link);

/** Stay on the inside rail and never take an untracked turn at the end of a corridor. */
export function tramExit(link: Link): Link | null {
  const lane = link.lanes.length - 1;
  return exitsByLane(link)[lane].find(exit => rails.has(exit) && laneInto(link, lane, exit) === exit.lanes.length - 1 &&
    (link.arrival.control === 'bend' || turnInto(link, exit) === 'straight')) ?? null;
}

/** OSM track corridors snapped to the simplified road network, not scheduled services. */
export function tramLinks(town: Town) {
  const known = lines.get(town);
  if (known) return known;
  const result = new Set<Link>();
  lines.set(town, result);
  if (!town.squares) return result;
  for (const road of town.network.roads) {
    const track = mapped.get(road.id);
    if (!track || track.name !== road.name) continue;
    for (const link of road.links) {
      if (link.closed || link.from.round || link.to.round) continue;
      rails.add(link);
      result.add(link);
      if (track.stop) {
        const { along } = link.path.project(track.stop);
        if (along > link.from.reach + 14 && along < link.path.length - link.to.reach - 14)
          stops.set(link, { name: track.stop.name, along });
      }
    }
  }
  return result;
}

/** Metres between the kerb and the pole of a bus stop, at most; the real roads are wider than ours. */
const FROM_KERB = 9;
const busStops = new WeakMap<Town, Map<Link, readonly number[]>>();

/** The mapped bus stops on the right side of a road, as metres along the link; null in a town without a map of them. */
export function busStopsOn(town: Town, link: Link): readonly number[] | null {
  const { life, network } = town;
  if (!life) return null;
  let known = busStops.get(town);
  if (!known) busStops.set(town, (known = new Map()));
  let list = known.get(link);
  if (!list) {
    const { path, road } = link;
    list = [...life.stops.near(path.pose(path.length / 2), path.length / 2 + FROM_KERB + road.half)].flatMap((stop) => {
      const { along, right, far } = path.project(stop);
      // On a stop in the middle of a simplified avenue, the side says nothing.
      return right > 1 && far < road.half + FROM_KERB && along > 0 && along < path.length && network.locate(stop).road === road ? [along] : [];
    }).sort((a, b) => a - b);
    known.set(link, list);
  }
  return list;
}

/** Metres between the middle of a standing bus and the junctions behind and before it, and the shortest road with a stop */
export const FREE_AT_STOP = { start: 30, end: 28, road: 70 };
/** So far, a bus stops beside a pole that stands closer to a junction. */
const SHIFT = 9;
const busPlaces = new WeakMap<Town, Map<Link, readonly number[]>>();

/** Where the middle of a bus stands at the mapped stops, as metres behind the junction before; null without a map of them */
export function busPlacesOn(town: Town, link: Link, length: number): readonly number[] | null {
  const stops = busStopsOn(town, link);
  if (!stops) return null;
  let known = busPlaces.get(town);
  if (!known) busPlaces.set(town, (known = new Map()));
  let list = known.get(link);
  if (!list) {
    const { path, from, to, road } = link;
    const long = path.length - from.reach - to.reach;
    const zebras = [...town.crossingsNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road).map((c) => (link === road.links[0] ? c.metres : path.length - c.metres) - from.reach);
    // The front door stands at the pole.
    list = long < FREE_AT_STOP.road ? [] : stops.map((along) => along - from.reach - length / 2 + 1).flatMap((wanted) => {
      const s = Math.min(long - FREE_AT_STOP.end, Math.max(FREE_AT_STOP.start, wanted));
      // Five metres before a zebra crossing, nobody may stop.
      const isClear = zebras.every((z) => z > s + length / 2 + ZEBRA / 2 + 5 || z < s - length / 2 - ZEBRA / 2 - 1);
      return Math.abs(s - wanted) <= SHIFT && isClear ? [s] : [];
    });
    known.set(link, list);
  }
  return list;
}
