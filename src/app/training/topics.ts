import { TASK_IDS } from '../../core/exam';
import { tramLinks } from '../../core/hazards/tram';
import { stopsOn } from '../../core/transit/Passengers';
import { topics, type Topic } from '../../core/learning/topics';
import { resolveRoute, type Requirement } from '../../core/routing';
import { junctionSession, type Session } from '../../core/session';
import { cycleBand, exitsOf, turnInto, type Link, type Town } from '../../core/town';
import { routeFor } from './RoutePanel';

/** The stop that is practised on this road: with room to see it in time, and where people come close to cars. Buses show hazard lights only on faster roads. */
const stopFor = (town: Town, link: Link, kind: 'bus' | 'tram') =>
  (kind === 'tram' || (link.lanes.length === 1 && link.road.limit >= 50) ? stopsOn(town, link).find((s) => s.kind === kind && s.boarding !== 'island' && s.along - link.from.reach > 60) : undefined);
/** Metres before the stop at which the practice begins */
const BEFORE_STOP = 85;

export function nearby(town: Town, topic: Topic, beginner = false) {
  const links = topic === 'tram' ? [...tramLinks(town)] : [...town.network.links];
  const distance = (p: { x: number; z: number }) => Math.hypot(p.x - town.start.x, p.z - town.start.z);
  const candidates = links.filter(l => {
    if (l.closed || l.from.round || l.path.length - l.from.reach - l.to.reach < (beginner ? 75 : 28)) return false;
    if (topic === 'roundabout') return !!l.to.round;
    if (topic === 'tram' || topic === 'bus') return !!stopFor(town, l, topic);
    if (l.to.round || l.arrival.control === 'bend') return false;
    if (beginner && (l.lanes.length !== 1 || l.road.limit > 50)) return false;
    return topic !== 'cyclist' || !!cycleBand(l);
  }).sort((a, b) => distance(a.to) - distance(b.to));
  for (const link of candidates) {
    const exit = exitsOf(link).find(e => !e.closed && !link.forbidden?.has(e) &&
      (topic === 'roundabout' || topic === 'tram' || topic === 'bus' || turnInto(link, e) === 'right'));
    if (!exit) continue;
    const session = junctionSession(town, link, exit, topics[topic]);
    if (!session?.route) continue;
    if (topic === 'tram' || topic === 'bus') {
      session.meets = topic;
      const along = Math.max(link.from.reach + 6, stopFor(town, link, topic)!.along - BEFORE_STOP);
      session.start = session.route.start = link.path.beside(along, link.lanes[0]);
    }
    const route = resolveRoute(town, session.route);
    if (!route.problems.length && route.links[0] === link && route.links[1] === exit) return session;
  }
  return null;
}

export function topicSession(town: Town, topic: Topic): Pick<Session, 'kind'> & Partial<Session> {
  const title = topics[topic];
  const task = TASK_IDS.find(id => id === topic);
  if (task) return { kind: 'task', task, repeat: 3, title };
  if (topic === 'roundabout' || topic === 'cyclist' || topic === 'tram' || topic === 'bus' || topic === 'observation') {
    const session = nearby(town, topic);
    if (!session) throw new Error('No matching approach on this map. Try a Frankfurt district.');
    return { ...session, hazards: { hazards: true, density: 'normal' } };
  }
  const { route, missing } = routeFor(town, [topic as Requirement], title, null, 1000);
  if (missing.length) throw new Error('No suitable route nearby. Choose a different starting street.');
  return { kind: 'route', route, title };
}
