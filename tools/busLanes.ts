// Finds the bus lanes and the green arrows for bicycles of the finished roads. As for surfaces and parking, roads are joined, cut and
// moved on their way into the game, so each direction is compared with the original streets beside it, every few metres.
import type { BusLaneFile } from '../src/core/town/busLanes';
import type { Point } from '../src/core/town/geometry';
import { Grid } from '../src/core/town/Grid';
import { exitsOf, turnInto } from '../src/core/town/lanes';
import type { Link } from '../src/core/town/network';
import { runsOf } from './roadTags';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
export type Way = { nodes?: number[]; tags: Tags; geometry: Location[] };
export type SignalNode = Location & { id: number; tags: Tags };

export interface BusLaneTag {
  /** Tagged for `psv`, which are buses and taxis */
  taxi: boolean;
  bicycle: boolean;
  /** Only at these times, as it is written in the map */
  hours?: string;
}
/** `middle`: the bus lane is not the right one, as beside tram tracks or left of a lane for turning right. */
export type Use = BusLaneTag | 'middle' | null;
interface Piece { a: Point; long: number; dx: number; dz: number; name: string; use: Use }

/** Metres between the places at which a direction is compared */
const STEP = 5;
/** So far away may the original of a street with the same name be, and one with another name: see cycleways.ts. */
const SAME_NAME = 30;
const OTHER_NAME = 6;
const PARALLEL = Math.cos(Math.PI / 6);
/** Shorter pieces are noise, and a shorter bus lane says nothing to a driver. */
const SHORTEST = { piece: 15, lane: 40 };

/** The bus lane for one direction of an original street. Only what the tags say. */
export function busLaneOfTags(tags: Tags, direction: 'forward' | 'backward'): Use {
  const oneway = tags.oneway === 'yes' || ['roundabout', 'circular'].includes(tags.junction ?? '');
  if (oneway && direction === 'backward') return null;
  const side = direction === 'forward' ? 'right' : 'left';
  const get = (key: string) => tags[`${key}:${direction}`] ?? (oneway ? tags[key] : undefined);
  const cycleway = tags[`cycleway:${side}`] ?? tags['cycleway:both'] ?? tags.cycleway;
  // One lane beside a cycle lane that buses may use: there is no bus lane.
  if (oneway && tags.lanes === '1') return null;
  const isShared = cycleway === 'share_busway';
  const bicycles = get('bicycle:lanes')?.split('|');
  for (const key of ['psv', 'bus'] as const) {
    const conditional = get(`${key}:lanes:conditional`);
    const [, list, hours] = /^(.*?)\s*@\s*\(?(.*?)\)?$/.exec(conditional ?? '') ?? [];
    const access = get('access:lanes')?.split('|').map((v) => (v === key ? 'designated' : v)).join('|');
    const found = [get(`${key}:lanes`), access, list].find((l) => l?.split('|').includes('designated'));
    if (!found) continue;
    const lanes = found.split('|');
    const at = lanes.lastIndexOf('designated');
    // Zeichen 237 is a cycle lane, also when buses may use it.
    if (cycleway === 'lane' && bicycles?.[at] === 'designated') return null;
    const isRight = lanes.slice(at + 1).every((_, k) => bicycles?.[at + 1 + k] === 'designated');
    if (!isRight) return 'middle';
    return { taxi: key === 'psv' || Number(get('lanes:psv')) > 0, bicycle: isShared || ['yes', 'designated'].includes(bicycles?.[at] ?? ''), ...(found === list && { hours }) };
  }
  const lists = get('bus:lanes') ?? get('psv:lanes');
  if (lists) return null;
  const [taxis, buses] = [Number(get('lanes:psv')) > 0, Number(get('lanes:bus')) > 0];
  const busway = tags[`busway:${side}`] ?? tags['busway:both'] ?? (oneway ? tags.busway : undefined);
  return taxis || buses || busway === 'lane' ? { taxi: taxis, bicycle: isShared } : null;
}

function piecesOf(ways: Way[], place: (p: Location) => Point) {
  const grid = new Grid<Piece>(40);
  const all: Piece[] = [];
  const add = (piece: Piece, line: Point[]) => {
    grid.add(piece, line);
    all.push(piece);
  };
  for (const { tags, geometry } of ways) {
    const points = geometry.map(place);
    const oneway = tags.oneway === 'yes' || ['roundabout', 'circular'].includes(tags.junction ?? '');
    const name = tags.name ?? '';
    const uses = [busLaneOfTags(tags, 'forward'), busLaneOfTags(tags, 'backward')];
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      if (long < 0.01) continue;
      const [dx, dz] = [(b.x - a.x) / long, (b.z - a.z) / long];
      if (tags.oneway !== '-1') add({ a, long, dx, dz, name, use: uses[0] }, [a, b]);
      if (!oneway) add({ a: b, long, dx: -dx, dz: -dz, name, use: uses[1] }, [a, b]);
    }
  }
  return { grid, all };
}

/** The nearest original for a driver in this direction */
function originalAt(grid: Grid<Piece>, p: Point & { heading: number }, name: string): Piece | null {
  const [dx, dz] = [Math.sin(p.heading), -Math.cos(p.heading)];
  let best: Piece | null = null;
  let least = Infinity;
  for (const piece of grid.near(p, SAME_NAME)) {
    if (piece.dx * dx + piece.dz * dz < PARALLEL) continue;
    const s = Math.min(piece.long, Math.max(0, (p.x - piece.a.x) * piece.dx + (p.z - piece.a.z) * piece.dz));
    const far = Math.hypot(piece.a.x + piece.dx * s - p.x, piece.a.z + piece.dz * s - p.z);
    const isSame = !!name && piece.name === name;
    if (far > (isSame ? SAME_NAME : OTHER_NAME)) continue;
    const rank = far + (isSame ? 0 : SAME_NAME);
    if (rank < least) [best, least] = [piece, rank];
  }
  return best;
}

const isLane = (use: Use | undefined): use is BusLaneTag => !!use && use !== 'middle';

export function busLanesOn(ways: Way[], place: (p: Location) => Point, links: readonly Link[], date: string): BusLaneFile {
  const { grid, all } = piecesOf(ways, place);
  const count: Record<string, number> = { matched: 0, tooNarrow: 0, notAtTheKerb: 0, tooShort: 0, metresMatched: 0, metresTooNarrow: 0, metresNotAtTheKerb: 0, metresInSource: 0, waysInSource: 0, waysMatched: 0, waysTooNarrow: 0, waysTooShort: 0, waysUnmatched: 0 };
  const file: BusLaneFile = { date, roads: links.length / 2, count, lanes: {}, arrows: [] };
  const [used, narrow, short] = [new Set<Use>(), new Set<Use>(), new Set<Use>()];
  for (const link of links) {
    if (link.closed) continue;
    const { path, from, to, road } = link;
    const [start, end] = [from.reach, path.length - to.reach];
    const samples = Math.max(1, Math.round((end - start) / STEP));
    const found = Array.from({ length: samples }, (_, k) => originalAt(grid, path.pose(start + ((k + 0.5) * (end - start)) / samples), road.name)?.use ?? undefined);
    const metres = (list: unknown[]) => Math.round((list.length * (end - start)) / samples);
    const there = found.filter(isLane);
    count.metresNotAtTheKerb += metres(found.filter((u) => u === 'middle'));
    if (!there.length) {
      if (found.includes('middle')) count.notAtTheKerb++;
      continue;
    }
    if (link.lanes.length < 2) {
      count.tooNarrow++;
      count.metresTooNarrow += metres(there);
      there.forEach((u) => narrow.add(u));
      continue;
    }
    // One bus lane for each direction is enough for the game: the longest one.
    const best = runsOf(found.map((u) => (isLane(u) ? u : undefined)), end - start, SHORTEST.piece).filter((r) => r.value).sort((a, b) => b.to - b.from - a.to + a.from)[0];
    if (!best || best.to - best.from < SHORTEST.lane) {
      count.tooShort++;
      there.forEach((u) => short.add(u));
      continue;
    }
    there.forEach((u) => used.add(u));
    count.matched++;
    count.metresMatched += Math.round(best.to - best.from);
    const { taxi, bicycle, hours } = best.value!;
    file.lanes[link.id] = [+(start + best.from).toFixed(1), +(start + best.to).toFixed(1), (taxi ? 1 : 0) | (bicycle ? 2 : 0), ...(hours ? [hours] : [])] as BusLaneFile['lanes'][string];
  }
  // The other way round: what became of each original way with a bus lane
  const seen = new Map<Use, { long: number }>();
  for (const piece of all) if (isLane(piece.use)) seen.set(piece.use, { long: (seen.get(piece.use)?.long ?? 0) + piece.long });
  for (const [use, { long }] of seen) {
    count.waysInSource++;
    count.metresInSource += long;
    count[used.has(use) ? 'waysMatched' : narrow.has(use) ? 'waysTooNarrow' : short.has(use) ? 'waysTooShort' : 'waysUnmatched']++;
  }
  count.metresInSource = Math.round(count.metresInSource);
  return file;
}

/** Metres between a mapped light and the stop line of the game, at most */
const TO_LINE = 25;
/** The directions whose light has a green arrow for bicycles (Zeichen 721), as numbers of links */
export function greenArrowsOn(nodes: SignalNode[], ways: Way[], place: (p: Location) => Point, links: readonly Link[]) {
  const arrows = new Set<number>();
  let unmatched = 0;
  for (const { id, tags, ...location } of nodes) {
    const p = place(location);
    const own = ways.filter((w) => w.nodes?.includes(id));
    let best: Link | null = null;
    let least = TO_LINE;
    for (const { nodes: ids, tags: street, geometry } of own) {
      const k = Math.min(geometry.length - 2, Math.max(0, ids!.indexOf(id) - 1));
      const [a, b] = [place(geometry[k]), place(geometry[k + 1])];
      const heading = Math.atan2(b.x - a.x, a.z - b.z);
      const direction = tags['traffic_signals:direction'] ?? (street.oneway === 'yes' ? 'forward' : '');
      // Without a direction, nobody knows for whom the arrow is.
      if (!direction || !street.name) continue;
      const wanted = heading + (direction === 'backward' ? Math.PI : 0);
      for (const link of links) {
        if (link.closed || link.arrival.control !== 'light' || link.road.name !== street.name || Math.cos(link.arrival.heading - wanted) < 0.8) continue;
        const line = link.path.pose(link.path.length - link.to.reach);
        const far = Math.hypot(line.x - p.x, line.z - p.z);
        if (far < least && exitsOf(link).some((exit) => turnInto(link, exit) === 'right')) [best, least] = [link, far];
      }
    }
    if (best) arrows.add(best.id);
    else unmatched++;
  }
  return { arrows: [...arrows].sort((a, b) => a - b), unmatched };
}
