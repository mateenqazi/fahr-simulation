import type { Plan } from './exam/route';
import { nameAtEnd, nameAtStart, nameOn, exitNumber, turnInto, exitsByLane, isAllowed, laneAt, mappedExits, type Control, type Link } from './town';

const controls: Record<Control, string> = {
  stop: 'STOP · Halt', yield: 'Vorfahrt gewähren', priority: 'Vorfahrt',
  right: 'Rechts vor links', light: 'Ampel', bend: '',
};

/** The same approach, lane restrictions and direction used by the examiner. */
export function roadStudy(link: Link, along: number, right: number, plan: Plan | null) {
  if (!isAllowed(link) || along < 0 || Math.abs(right) > link.road.half) return null;
  const metres = link.path.length - link.to.reach - along;
  if (metres < 0) return null;
  const route = plan?.announced && plan.link === link ? plan : null;
  const nextLimit = link.limits.find(([at]) => at > along && at - along <= Math.min(90, metres));
  const cross = [...new Set(link.to.arms.map(a => nameAtStart(a.out)).filter(n => n && n !== nameAtEnd(link)))];
  const distance = (m: number) => Math.max(1, Math.round(m)) + ' m';
  if (nextLimit) return { title: distance(nextLimit[0] - along) + ' · ' + nextLimit[1] + ' km/h', detail: nameOn(link, along) };
  if (metres > 100 && !route) return null;
  const rule = link.to.round ? 'Kreisverkehr · Vorfahrt gewähren' : controls[link.arrival.control];
  if (!rule && !route) return null;
  const street = route ? nameAtStart(route.exit) : cross.length === 1 ? cross[0] : '';
  const arrow = route?.ringExit ? route.ringExit + ". Ausfahrt" : route ? { left: '←', right: '→', straight: '↑' }[route.turn] : '';
  const lane = route ? laneAdvice(link, route.exit, right) : '';
  return { title: [distance(metres), rule, lane].filter(Boolean).join(' · '), detail: [arrow, street].filter(Boolean).join(' ') };
}

function laneAdvice(link: Link, exit: Link, right?: number) {
  if (link.lanes.length < 2) return '';
  const choices = exitsByLane(link).map(exits => exits.includes(exit));
  if (!choices.some(Boolean) || choices.every(Boolean)) return '';
  const mapped = link.arrival.turnLanes && mappedExits(link, link.arrival.turnLanes);
  const correct = right !== undefined && choices[laneAt(link, right)];
  return (mapped ? 'Spur ' : 'Sim. Spur ') + (choices[0] ? 'rechts' : 'links') + (correct ? ' ✓' : '');
}

/** Only include sections actually traversed, including partial first and last roads. */
export function studyRoute(links: readonly Link[], start: number, end: number) {
  return links.map((link, index) => {
    const exit = links[index + 1];
    const from = index ? 0 : start, to = exit ? link.path.length : end;
    const speeds = link.limits.filter(([s], k) => s < to && (link.limits[k + 1]?.[0] ?? link.path.length) > from)
      .map(([, speed, zone]) => (zone ? 'Zone ' : '') + speed);
    const lane = exit ? laneAdvice(link, exit) : '';
    const action = exit && link.to.round ? "Roundabout · exit " + exitNumber(link, exit) : exit ? { left: 'Turn left', right: 'Turn right', straight: 'Continue' }[turnInto(link, exit)] : 'Destination';
    const next = exit && nameAtStart(exit);
    const target = next && next !== nameAtEnd(link) ? ' · ' + next : '';
    return {
      street: nameOn(link, (from + to) / 2) || 'Unnamed road', point: link.path.pose(to),
      limits: speeds.length ? speeds.join(' → ') + ' km/h' : '',
      notes: [link.road.oneway ? 'One-way' : '', exit && controls[link.arrival.control], lane].filter(Boolean).join(' · '),
      action: action + target,
    };
  });
}
