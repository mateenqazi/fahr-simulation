// Finds who may use the finished roads. As for bus lanes, roads are joined, cut and moved on their way into the game, so each one is
// compared with the original streets beside it, every few metres. A fact counts for a road when it is true on most of its length.
import type { AccessFile } from '../src/core/town/access';
import type { Point } from '../src/core/town/geometry';
import { Grid } from '../src/core/town/Grid';
import { exitsOf } from '../src/core/town/lanes';
import type { Link, Network, Road } from '../src/core/town/network';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
export type Way = { id: number; tags: Tags; geometry: Location[] };

export interface Use {
  closed: boolean;
  /** Not only for cars, but for all vehicles */
  banned: boolean;
  residents: 0 | 1 | 2;
  cycleStreet: null | 0 | 1 | 2;
  bothWays: boolean;
}
interface Piece { a: Point; long: number; dx: number; dz: number; name: string; oneway: boolean; way: Way; use: Use }

/** Metres between the places at which a road is compared */
const STEP = 5;
/** So far away may the original of a street with the same name be, and one with another name: see cycleways.ts. */
const SAME_NAME = 30;
const OTHER_NAME = 6;
const PARALLEL = Math.cos(Math.PI / 6);
/** The part of a road on which a fact has to be true */
const MOST = 0.6;

const isClosedTo = (value: string | undefined) => value === 'no' || value === 'private';
const isOneway = (tags: Tags) => tags.oneway === 'yes' || tags.oneway === '-1' || ['roundabout', 'circular'].includes(tags.junction ?? '');

/** What the tags say. The rule for the smaller group counts: cars, then motor vehicles, vehicles, and everybody. */
export function useOf(tags: Tags): Use {
  const key = (['motorcar', 'motor_vehicle', 'vehicle', 'access'] as const).find((k) => tags[k]);
  const forCars = key && tags[key];
  const closed = isClosedTo(forCars);
  const residents = forCars !== 'destination' ? 0 : key === 'vehicle' || key === 'access' ? 1 : 2;
  return {
    closed, banned: closed && (key === 'vehicle' || key === 'access'), residents,
    cycleStreet: tags.bicycle_road !== 'yes' ? null : residents ? 1 : forCars === 'yes' ? 2 : 0,
    bothWays: isOneway(tags) && tags['oneway:bicycle'] === 'no',
  };
}

function piecesOf(ways: Way[], place: (p: Location) => Point) {
  const grid = new Grid<Piece>(40);
  for (const way of ways) {
    const { tags, geometry } = way;
    const points = geometry.map(place);
    if (tags.oneway === '-1') points.reverse();
    const use = useOf(tags);
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      if (long > 0.01) grid.add({ a, long, dx: (b.x - a.x) / long, dz: (b.z - a.z) / long, name: tags.name ?? '', oneway: isOneway(tags), way, use }, [a, b]);
    }
  }
  return grid;
}

function originalAt(grid: Grid<Piece>, p: Point & { heading: number }, road: Road): Piece | null {
  const [dx, dz] = [Math.sin(p.heading), -Math.cos(p.heading)];
  let best: Piece | null = null;
  let least = Infinity;
  for (const piece of grid.near(p, SAME_NAME)) {
    const same = piece.dx * dx + piece.dz * dz;
    if (road.oneway && piece.oneway ? same < PARALLEL : Math.abs(same) < PARALLEL) continue;
    const s = Math.min(piece.long, Math.max(0, (p.x - piece.a.x) * piece.dx + (p.z - piece.a.z) * piece.dz));
    const far = Math.hypot(piece.a.x + piece.dx * s - p.x, piece.a.z + piece.dz * s - p.z);
    const isSame = !!road.name && piece.name === road.name;
    if (far > (isSame ? SAME_NAME : OTHER_NAME)) continue;
    const rank = far + (isSame ? 0 : SAME_NAME);
    if (rank < least) [best, least] = [piece, rank];
  }
  return best;
}

/** The directions from which nobody comes back to the large connected part of the town, and those which nobody can reach from it */
function cutOff(links: readonly Link[], shut: ReadonlySet<Link>, seed: Link) {
  const open = links.filter((l) => !l.closed && !shut.has(l));
  const next = new Map(open.map((l) => [l, exitsOf(l).filter((exit) => !shut.has(exit))]));
  const before = new Map<Link, Link[]>(open.map((l) => [l, []]));
  for (const [l, exits] of next) for (const exit of exits) before.get(exit)!.push(l);
  const reach = (graph: Map<Link, Link[]>) => {
    const seen = new Set([seed]);
    for (const l of seen) for (const m of graph.get(l) ?? []) seen.add(m);
    return seen;
  };
  const [back, there] = [reach(before), reach(next)];
  return { noWayBack: open.filter((l) => !back.has(l)), noWayTo: open.filter((l) => !there.has(l)) };
}

/** Closes some more roads, and the ways into the dead ends that this makes. A text when another road would be lost, or a place to begin. */
function closeToo(roads: readonly Road[], network: Network, shut: ReadonlySet<Link>, seed: Link, starts: ReadonlySet<Link>, lost: ReadonlySet<Link>): Set<Link> | string {
  const now = new Set([...shut, ...roads.flatMap((r) => r.links)]);
  const names = (links: Link[]) => [...new Set(links.map((l) => `${l.road.id} ${l.road.name}`))].join(', ');
  for (;;) {
    const { noWayBack, noWayTo } = cutOff(network.links, now, seed);
    const gone = noWayTo.filter((l) => !lost.has(l));
    if (gone.length) return `no way to ${names(gone)}`;
    if (!noWayBack.length) break;
    noWayBack.forEach((l) => now.add(l));
  }
  const added = [...now].filter((l) => !shut.has(l));
  const begin = added.filter((l) => starts.has(l));
  if (begin.length) return `a drive begins in ${names(begin)}`;
  // The way out of a dead end stays open.
  const gone = added.filter(({ road }) => !roads.includes(road) && (road.oneway || road.links.every((l) => l.closed || now.has(l))));
  return gone.length ? `no way out of ${names(gone)}` : now;
}

/** Roads that lie one behind the other belong together: alone, each of them would cut off the next one. */
function groupsOf<T extends { road: Road }>(items: readonly T[]): T[][] {
  const groups: T[][] = [];
  const nodes = ({ road }: T) => [road.links[0].from, road.links[0].to];
  for (const item of items) {
    const near = groups.filter((g) => g.some((other) => nodes(other).some((n) => nodes(item).includes(n))));
    near.forEach((g) => groups.splice(groups.indexOf(g), 1));
    groups.push([item, ...near.flat()]);
  }
  return groups;
}

export function accessOn(ways: Way[], place: (p: Location) => Point, network: Network, starts: ReadonlySet<Link>, date: string) {
  const grid = piecesOf(ways, place);
  const count: Record<string, number> = {};
  const add = (key: string, n = 1) => (count[key] = Math.round((count[key] ?? 0) + n));
  const file: AccessFile = { date, roads: network.roads.length, count, closed: {}, banned: [], residents: {}, cycleStreets: {}, bothWays: [] };
  const report: string[] = [];
  const found: { road: Road; banned: boolean }[] = [];
  const seenClosed = new Map<Way, number>();
  for (const road of network.roads) {
    const { path } = road;
    const samples = Math.max(1, Math.round(path.length / STEP));
    const uses = Array.from({ length: samples }, (_, k) => originalAt(grid, path.pose(((k + 0.5) * path.length) / samples), road));
    const most = (fits: (use: Use) => boolean) => uses.filter((p) => p && fits(p.use)).length >= samples * MOST;
    for (const p of uses) if (p?.use.closed) seenClosed.set(p.way, (seenClosed.get(p.way) ?? 0) + path.length / samples);
    const part = uses.filter((p) => p?.use.closed).length;
    if (part && !most((u) => u.closed)) report.push(`partly closed ${road.id} ${road.name}: ${part} of ${samples} places`);
    if (most((u) => u.closed)) {
      if (!road.closed) found.push({ road, banned: most((u) => u.banned) });
      else if (most((u) => u.banned)) file.banned.push(road.id);
      continue;
    }
    if (road.closed) continue;
    const kind = ([1, 2] as const).find((k) => most((u) => u.residents === k));
    if (most((u) => u.cycleStreet !== null)) {
      const plate = ([1, 2] as const).find((k) => most((u) => u.cycleStreet === k)) ?? 0;
      file.cycleStreets[road.id] = plate;
      add('cycleStreets');
      add('metresCycleStreets', path.length);
    } else if (kind) {
      file.residents[road.id] = kind;
      add('residents');
      add('metresResidents', path.length);
    }
    if (road.oneway && most((u) => u.bothWays)) {
      file.bothWays.push(road.id);
      add('bothWays');
      add('metresBothWays', path.length);
    }
  }
  // The long streets first, one after the other: each one may only close itself and make dead ends, but not cut off another road.
  const seed = network.links.find((l) => starts.has(l))!;
  const lost = new Set(cutOff(network.links, new Set(), seed).noWayTo);
  let shut: ReadonlySet<Link> = new Set();
  const closed = new Set<Road>();
  const long = (group: typeof found) => group.reduce((sum, { road }) => sum + road.path.length, 0);
  const waiting = groupsOf(found).sort((a, b) => long(b) - long(a));
  for (const group of waiting) {
    const now = closeToo(group.map((g) => g.road), network, shut, seed, starts, lost);
    // Perhaps some of the roads can be closed without the others.
    if (typeof now === 'string' && group.length > 1) {
      waiting.push(...group.map((g) => [g]));
      continue;
    }
    for (const { road, banned } of group) {
      report.push(`${typeof now === 'string' ? 'STAYS OPEN' : 'closed'} ${road.id} ${road.name} ${Math.round(road.path.length)} m${typeof now === 'string' ? `: ${now}` : ''}`);
      add(typeof now === 'string' ? 'wouldCutOff' : 'closed');
      add(typeof now === 'string' ? 'metresLeftOpen' : 'metresClosed', road.path.length);
      if (typeof now === 'string') continue;
      closed.add(road);
      file.closed[road.id] = 'both';
      if (banned) file.banned.push(road.id);
    }
    if (typeof now !== 'string') shut = now;
  }
  for (const link of shut) {
    if (closed.has(link.road)) continue;
    file.closed[link.road.id] = link === link.road.links[0] ? 'forth' : 'back';
    add('newDeadEnds');
    report.push(`dead end ${link.road.id} ${link.road.name}`);
  }
  file.banned.sort((a, b) => a - b);
  for (const way of ways) if (useOf(way.tags).closed) report.push(`source ${way.id} ${way.tags.name ?? '-'}: ${Math.round(seenClosed.get(way) ?? 0)} m on roads of the game`);
  return { file, report };
}
