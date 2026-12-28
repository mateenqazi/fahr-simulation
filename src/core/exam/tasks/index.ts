import type { FaultId } from '../faults';
import type { Text } from '../types';
import { cycleBand, type BayRow, type Link, type Town, PARKING_FLAGS } from '../../town';
import { surfaceUnder } from '../../town/roadSurface';
import { EmergencyBraking, HillStart, TurnAround } from './moving';
import { BayParking, hasRoomForBay, ParallelParking } from './parking';
import type { Site, Task, TaskId } from './types';

export { TASK_IDS, TASKS, Task, type Site, type TaskId, type TaskState } from './types';
export { BAY } from './parking';

/** Metres before and behind the middle of the place that have to be free */
const ROOM: Record<TaskId, [number, number]> = { parallel: [30, 22], bay: [26, 16], emergency: [38, 36], turnAround: [22, 22], hill: [28, 25] };

/** Metres to a zebra crossing */
const ZEBRA = 14;

/** Does a row of parking places lie within so many metres of a place on this link? */
function isBeside({ road, from, to }: BayRow, link: Link, along: number, metres: number) {
  const s = link === road.links[0] ? along : road.path.length - along;
  return s > from - metres && s < to + metres;
}

/** A place for this exercise on a road, at least `after` metres along it. Null if the road does not fit. */
export function siteOn(town: Town, id: TaskId, link: Link, after = 0): Site | null {
  const { road, path } = link;
  if (road.oneway || link.closed || road.closed || link.lanes.length > 1 || road.links.some((l) => l.closed)) return null;
  // The braking call can come anywhere along the approach, including after a change of limit.
  if (link.limits.some(([, limit]) => limit > 50 || (id === 'emergency' && limit < 30))) return null;
  // Nobody parks on a cycle lane, and no parking bay lies across a cycle track.
  if ((id === 'parallel' || id === 'bay') && cycleBand(link)) return null;
  const [before, behind] = ROOM[id];
  const zebras = [...town.walkwaysNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road)
    .map((c) => (link === road.links[0] ? c.metres : path.length - c.metres));
  const wide = id === 'emergency' ? 0 : ZEBRA;
  for (let s = Math.max(link.from.reach + before, after + before); s <= path.length - link.to.reach - behind; s += 3) {
    if (zebras.some((z) => Math.abs(z - s) < wide)) continue;
    if (path.bends.some((b) => Math.abs(b.at - s) < 25 && b.radius < 90)) continue;
    // The cars and the bay of an exercise need the kerb for themselves, without real parking places behind it.
    if ((id === 'parallel' || id === 'bay') && town.bayRowsOn(road).some((row) => (row.side > 0) === (link === road.links[0]) && isBeside(row, link, s, id === 'bay' ? 7 : 14))) continue;
    // How far a car brakes is measured for asphalt.
    if (id === 'emergency' && [-20, 0, 20].some((d) => surfaceUnder(path.pose(s + d), town))) continue;
    // A real sign may forbid what the examiner asks for.
    if (id === 'parallel' || id === 'bay') {
      const isFirst = link === road.links[0];
      const flags = town.tags?.parkingAt(road, isFirst ? 1 : -1, isFirst ? s : path.length - s)?.flags ?? 0;
      if (flags & (PARKING_FLAGS.NO_STOPPING | PARKING_FLAGS.NO_PARKING)) continue;
    }
    const site = { link, along: s };
    if (id === 'bay' && !hasRoomForBay(town, site)) continue;
    return site;
  }
  return null;
}

/** The nearest place for an exercise around a point, for training it alone */
export function siteNear(town: Town, id: TaskId, p: { x: number; z: number }): Site | null {
  const far = (l: Link) => {
    const { x, z } = l.path.pose(l.path.length / 2);
    return Math.hypot(x - p.x, z - p.z);
  };
  for (const radius of [250, 700]) {
    const links = [...town.network.roadsNear(p, radius)].flatMap((r) => r.links).sort((a, b) => far(a) - far(b));
    for (const link of links) {
      const site = siteOn(town, id, link);
      if (site) return site;
    }
  }
  return null;
}

export function createTask(id: TaskId, site: Site, say: (text: Text) => void, report: (id: FaultId) => void, random: () => number, grip = 1): Task {
  switch (id) {
    case 'parallel': return new ParallelParking(site, say, report);
    case 'bay': return new BayParking(site, say, report);
    case 'emergency': return new EmergencyBraking(site, say, report, 0.4 + random() * 1.4, grip);
    case 'turnAround': return new TurnAround(site, say, report);
    case 'hill': return new HillStart(site, say, report);
  }
}
