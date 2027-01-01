import type { HandlingChoice } from './car';
import type { Conditions } from './conditions';
import { siteNear, type TaskId } from './exam/tasks';
import type { ExamOptions } from './exam/Exam';
import type { Mode } from './exam/types';
import { Hazards, type HazardSettings } from './hazards';
import { seeded } from './random';
import { mapOf, readRoute, resolveRoute, RouteGuide, type MapName, type SavedRoute } from './routing';
import { exitsOf, spotAt, turnInto, type Link, type Pose, type Town } from './town';
import { Preparation } from './vehicle/preparation';

export type SessionKind = 'exam' | 'practice' | 'free' | 'route' | 'junction' | 'task';

/**
 * Everything that makes a drive what it is. It holds only plain data: the same session on the same map gives the same
 * drive again, with the same traffic, obstacles and directions, as long as the driver does the same.
 */
export interface Session {
  kind: SessionKind;
  seed: number;
  map: MapName;
  /** An exact place to begin; without it, the usual one of the district */
  start?: Pose;
  route?: SavedRoute;
  task?: TaskId;
  repeat?: number;
  minutes?: number;
  /** A bus or tram stands at the stop of the first road each time the drive begins there. */
  meets?: 'bus' | 'tram';
  withTask?: boolean;
  firstDrive?: boolean;
  preparation?: boolean;
  hazards?: HazardSettings;
  handling?: HandlingChoice;
  transmission?: 'automatic' | 'manual';
  /** Kept with the session, so that a repetition has the same weather */
  conditions?: Conditions;
  title?: string;
}

const KINDS: readonly string[] = ['exam', 'practice', 'free', 'route', 'junction', 'task'];
/** Is this a session, as far as one can see from outside? Used for what a browser has kept. */
export function isRecordOfSession(data: unknown): data is Session {
  if (!data || typeof data !== 'object') return false;
  const s = data as Partial<Session>;
  return (s.transmission === undefined || s.transmission === 'automatic' || s.transmission === 'manual')
    && KINDS.includes(s.kind!) && Number.isFinite(s.seed) && (s.map === 'practice' || s.map === 'frankfurt') && (s.route === undefined || !!readRoute(s.route, 'storage'));
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** What the driver gets to see and hear. In a test, nobody helps; the coach belongs to practice only. */
export interface Assistance {
  /** Hints of the driving instructor about the next step */
  coach: boolean;
  /** Faults at the moment when they happen */
  liveFaults: boolean;
  /** Arrows for the next direction and the view from outside */
  navigation: boolean;
  /** The map in the car. A test has none, also when somebody helps: the driver has to listen to the examiner. */
  map: boolean;
}
const NONE: Assistance = { coach: false, liveFaults: false, navigation: false, map: false };
const ALL: Assistance = { coach: true, liveFaults: true, navigation: true, map: true };
/** The setting for hints can switch the coach off, but never on in a test. */
export const assistanceFor = (kind: SessionKind, hints = true): Assistance => (kind === 'exam' ? NONE : { ...ALL, coach: hints, map: kind !== 'practice' });

export const modeOf = (kind: SessionKind): Mode => (kind === 'exam' || kind === 'practice' ? 'exam' : kind === 'free' ? 'free' : 'training');

/** Metres before a junction at which its repetition begins */
const BEFORE = 95;

/** Drives through one junction again and again: from the road before it into the exit that was wanted. */
export function junctionSession(town: Town, link: Link, exit: Link | undefined, title: string, base: Partial<Session> = {}): Session | null {
  const exits = exitsOf(link);
  const to = exit && exits.includes(exit) ? exit : exits.find((e) => turnInto(link, e) === 'straight') ?? exits[0];
  if (!to || link.closed) return null;
  const pose = (l: Link, along: number): Pose => {
    const { x, z, heading } = l.path.beside(along, l.lanes[0]);
    return { x, z, heading };
  };
  const start = pose(link, Math.max(link.from.reach + 7, link.path.length - link.to.reach - BEFORE));
  const via = [pose(to, to.path.length / 2)];
  const route: SavedRoute = { id: `junction-${link.id}-${to.id}`, name: title, map: mapOf(town), start, via, created: '' };
  return { kind: 'junction', seed: newSeed(), repeat: 3, ...base, map: mapOf(town), start, route, title };
}

/** Prepares the parts of a drive from its session. Throws with a sentence for the driver when the map does not fit. */
export function prepareSession(town: Town, session: Session): ExamOptions & { hazards: Hazards | undefined } {
  if (session.map !== mapOf(town)) throw new Error('This drive belongs to another map. Please choose its place in the menu first.');
  const preparation = session.preparation ? new Preparation(seeded(session.seed + 5)) : null;
  const more = { minutes: session.minutes, repeat: session.repeat, withTask: session.withTask, preparation };
  const make = (free = town.start as Pose) => (session.hazards ? new Hazards(town, session.seed, session.hazards, free) : undefined);
  if (session.route) {
    const { start, links, targets, problems } = resolveRoute(town, session.route);
    if (problems.length) throw new Error(problems[0]);
    const atEnd = session.kind === 'junction' ? 'repeat' as const : 'stop' as const;
    if (!targets.length) throw new Error('The route needs at least one point after the start.');
    return { ...more, hazards: make(start), start, atEnd, guide: () => new RouteGuide(links, atEnd === 'repeat' ? undefined : targets) };
  }
  const start = session.start ? spotAt(town, session.start, session.start.heading) : null;
  if (session.start && !start) throw new Error('Nobody can start at this place.');
  if (session.task) {
    const site = siteNear(town, session.task, start ?? town.start);
    if (!site) throw new Error('There is no place for this exercise near here. Please choose another district.');
    const { link, along } = site;
    const at = { ...link.path.beside(Math.max(link.from.reach + 5, along - 42), link.lanes[0]), link };
    // An exercise alone is about the car; other hazards would only disturb.
    return { ...more, hazards: new Hazards(town, session.seed, { density: 'light', hazards: false }, at), start: at, task: { id: session.task, site } };
  }
  return { ...more, hazards: make(start ?? town.start), ...(start ? { start } : {}) };
}
