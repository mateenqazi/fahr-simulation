import { exitsByLane, laneInto, turnInto, type Link, type Town } from '../town';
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
