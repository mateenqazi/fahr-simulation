import type { Session } from './session';
import { isRecordOfSession } from './session';
import { mapOf, resolveRoute, type SavedRoute } from './routing';
import { spotAt, type Pose, type Town } from './town';

export const CHECKPOINT_VERSION = 1;
/** After so many hours, nobody goes on with an old drive. */
const HOURS = 12;
/** The car may stand so many metres from the old place without a word about it. */
const SAME_PLACE = 12;

/** The little that is needed to go on with a drive after the picture was lost. It stays in this browser. */
export interface Checkpoint {
  version: number;
  /** Which map the places belong to; another import of the map has another name */
  map: string;
  /** ms since 1970 */
  saved: number;
  session: Session;
  pose: Pose;
  /** Seconds since the start, junctions passed and faults, only to tell the driver about them */
  time: number;
  passed: number;
  faults: number;
  /** Points of the route that were not reached yet */
  left?: number;
}

export const mapKey = (town: Town) => `${mapOf(town)}:${town.network.nodes.length}:${town.network.roads.length}`;

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPose = (p: unknown): p is Pose => !!p && typeof p === 'object' && ['x', 'z', 'heading'].every((k) => isNumber((p as Record<string, unknown>)[k]));

/** Reads what the browser has kept. Anything damaged, too old or from another version becomes null. */
export function readCheckpoint(data: unknown, now: number): Checkpoint | null {
  if (!data || typeof data !== 'object') return null;
  const c = data as Partial<Checkpoint>;
  if (c.version !== CHECKPOINT_VERSION || typeof c.map !== 'string' || !isPose(c.pose) || !isRecordOfSession(c.session)) return null;
  if (![c.saved, c.time, c.passed, c.faults].every(isNumber) || (c.left !== undefined && !isNumber(c.left))) return null;
  if (c.saved! > now + 60_000 || now - c.saved! > HOURS * 3_600_000) return null;
  return c as Checkpoint;
}

export interface Resumed {
  session: Session;
  /** What is different from the drive before, in whole sentences */
  notes: string[];
}

/**
 * A drive that goes on where the old one stopped. It is always practice: a test that was interrupted cannot be passed any more.
 * Returns the reason when this map does not fit.
 */
export function resume(town: Town, { map, session, pose, left }: Checkpoint): Resumed | string {
  if (map !== mapKey(town)) return 'The map has changed since then, so this drive cannot go on.';
  const notes: string[] = [];
  const isTest = session.kind === 'exam' || session.kind === 'practice';
  if (isTest) notes.push('The test was interrupted and has no result. You go on without a grade.');
  // An exercise or a single junction is short: it begins again.
  if (session.task || session.kind === 'junction') return { session, notes: ['The exercise begins again.'] };

  const spot = town.network.locate(pose).far < 25 ? spotAt(town, pose, pose.heading) ?? spotAt(town, pose) : null;
  const { x, z, heading } = spot ?? town.start;
  const start = { x, z, heading };
  if (!spot) notes.push('Nobody can start at the old place, so you begin at the usual start.');
  else if (Math.hypot(x - pose.x, z - pose.z) > SAME_PLACE) notes.push('You start a little further on, clear of the junction.');

  const { route: _route, minutes: _minutes, withTask: _task, preparation: _preparation, firstDrive: _first, ...rest } = session;
  if (session.route) {
    const via = left === undefined ? session.route.via : session.route.via.slice(-left || session.route.via.length);
    const { validation: _approved, ...open } = session.route;
    const route: SavedRoute = { ...open, start, via };
    if (left !== 0 && !resolveRoute(town, route).problems.length) return { session: { ...rest, route, start: undefined, title: session.title }, notes };
    notes.push('The rest of the route cannot be driven from here, so this is a free drive.');
  }
  return { session: { ...rest, kind: 'free', start }, notes };
}
