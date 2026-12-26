import type { StartSpot } from '../town/spot';
import { spotAt } from '../town/spot';
import type { Link, Pose, Town } from '../town';
import { findRoute, metresOf } from './path';
import { ALL_REQUIREMENTS, coverageOf, type Requirement } from './requirements';

/** Says that an instructor has looked at a route and approves it. Any change of the route removes it. */
export interface Validation {
  by: string;
  /** ISO date */
  date: string;
}

/**
 * A route as it is saved. It keeps places and not the numbers of roads, so that it survives a new import of the map.
 */
export interface SavedRoute {
  id: string;
  name: string;
  /** `practice`, or `frankfurt` for all districts */
  map: MapName;
  start: Pose;
  /** Places that the route visits in this order, with the direction of travel */
  via: Pose[];
  created: string;
  notes?: string;
  validation?: Validation;
}
export type MapName = 'practice' | 'frankfurt';
export const mapOf = (town: Town): MapName => (town.squares ? 'frankfurt' : 'practice');

export interface RouteTarget {
  link: Link;
  /** Metres into the road, in the chosen direction. */
  along: number;
}

export interface ResolvedRoute {
  start: StartSpot;
  links: Link[];
  targets: RouteTarget[];
  /** Why the route cannot be driven; empty when everything is fine */
  problems: string[];
}

/** Farther away from a road than this, in metres, a place does not belong to the map any more. */
const TOLERANCE = 30;
/** A practice route is at least this long, in metres. */
const SHORTEST = 300;
export const MAX_POINTS = 60;
export const POINT_LIMIT_MESSAGE = `A route can have at most ${MAX_POINTS} points after the start.`;
export function tooManyPoints(data: unknown) {
  return !!data && typeof data === 'object' && 'via' in data && Array.isArray(data.via) && data.via.length > MAX_POINTS;
}

/** Finds the roads of a saved route on the present map, and the way between them. */
export function resolveRoute(town: Town, route: Pick<SavedRoute, 'start' | 'via' | 'map'>): ResolvedRoute {
  const problems: string[] = [];
  if (tooManyPoints(route)) problems.push(POINT_LIMIT_MESSAGE);
  if (route.map !== mapOf(town)) problems.push('This route belongs to another map.');
  const place = (p: Pose, name: string) => {
    if (town.network.locate(p).far > TOLERANCE) problems.push(`${name} is not on a road of this map.`);
    const spot = spotAt(town, p, p.heading);
    if (!spot) problems.push(`Nobody can drive at ${name.toLowerCase()} in this direction.`);
    return spot;
  };
  const start = place(route.start, 'The start') ?? town.start;
  const links = [start.link];
  const targets: RouteTarget[] = [];
  let previous = start.link.path.project(start).along;
  route.via.forEach((p, n) => {
    const spot = place(p, `Point ${n + 1}`);
    if (!spot) return;
    const from = links[links.length - 1];
    const along = spot.link.path.project(spot).along;
    if (spot.link === from && along < previous - 0.1) problems.push(`Point ${n + 1} is behind the previous position. Add a way around the block first.`);
    targets.push({ link: spot.link, along });
    previous = along;
    if (spot.link === from) return;
    const way = findRoute(from, (l) => l === spot.link);
    if (way) links.push(...way.slice(1));
    else problems.push(`There is no allowed way to point ${n + 1}.`);
  });
  return { start, links, targets, problems };
}

export interface RouteCheck extends ResolvedRoute {
  metres: number;
  /** Minutes at the usual speed in this town, with waiting */
  minutes: number;
  covered: Set<Requirement>;
  missing: Requirement[];
}

/** Everything that an instructor needs to know before approving a route */
export function checkRoute(town: Town, route: SavedRoute): RouteCheck {
  const resolved = resolveRoute(town, route);
  const last = resolved.targets.at(-1);
  const before = resolved.start.link.path.project(resolved.start).along;
  const metres = last ? Math.max(0, metresOf(resolved.links) - before - (last.link.path.length - last.along)) : 0;
  if (!route.name.trim()) resolved.problems.push('The route needs a name.');
  if (!route.via.length) resolved.problems.push('The route needs at least one point after the start.');
  else if (metres < SHORTEST) resolved.problems.push(`The route is too short: ${Math.round(metres)} of ${SHORTEST} metres.`);
  const covered = coverageOf(town, resolved.links, before, last?.along);
  return { ...resolved, metres, minutes: metres / 1000 / 25 * 60, covered, missing: ALL_REQUIREMENTS.filter((r) => !covered.has(r)) };
}

/** Approves a route. Only a route without problems can be approved. */
export function validateRoute(town: Town, route: SavedRoute, by: string, date: string): SavedRoute {
  const { problems } = checkRoute(town, route);
  if (!by.trim()) problems.push('Please enter the name of the instructor.');
  if (problems.length) throw new Error(problems[0]);
  return { ...route, validation: { by: by.trim(), date } };
}

/** Another route, or the same one after a change: whoever approved it has not seen it like this. */
export const changeRoute = (route: SavedRoute, change: Partial<Omit<SavedRoute, 'id' | 'validation'>>): SavedRoute => {
  const { validation: _, ...rest } = route;
  return { ...rest, ...change };
};

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPose = (p: unknown): p is Pose => !!p && typeof p === 'object' && ['x', 'z', 'heading'].every((k) => isNumber((p as Record<string, unknown>)[k]));

/** Reads a route from a file or the storage. Anything that is not a route becomes null. */
export function readRoute(data: unknown, source: 'file' | 'storage' = 'file'): SavedRoute | null {
  // Keep old browser drafts available for editing, without silently dropping their last points.
  if (source === 'file' && tooManyPoints(data)) return null;
  if (!data || typeof data !== 'object') return null;
  const r = data as Partial<SavedRoute>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !isPose(r.start) || !Array.isArray(r.via) || !r.via.every(isPose)) return null;
  if (r.map !== 'practice' && r.map !== 'frankfurt') return null;
  const pose = ({ x, z, heading }: Pose): Pose => ({ x, z, heading });
  const changed = r.name.length > 80 || (typeof r.notes === 'string' && r.notes.length > 500) || tooManyPoints(r);
  const v = changed ? undefined : r.validation;
  return {
    id: r.id, name: r.name.slice(0, 80), map: r.map, start: pose(r.start), via: r.via.map(pose),
    created: typeof r.created === 'string' ? r.created : '',
    ...(typeof r.notes === 'string' ? { notes: r.notes.slice(0, 500) } : {}),
    ...(v && typeof v.by === 'string' && typeof v.date === 'string' ? { validation: { by: v.by.slice(0, 80), date: v.date } } : {}),
  };
}
