import { exitsOf, publicExits, turnInto, type Link, type Town } from '../town';
import type { Text } from '../exam/types';
import { findRoute, metresOf } from './path';

/** From this limit in km/h on, a road counts as one outside of the town. */
export const FAST = 70;
export const isFast = (link: Link) => link.limits.some(([, limit]) => limit >= FAST);

/** What an examination should contain. Each one can be asked of a road and the road before it. */
export const REQUIREMENTS = {
  light: { de: 'Ampelkreuzung', en: 'Traffic lights' },
  stop: { de: 'Stoppschild', en: 'Stop sign' },
  yield: { de: 'Vorfahrt gewähren', en: 'Give-way sign' },
  rightFirst: { de: 'Rechts vor links', en: 'Right before left' },
  left: { de: 'Linksabbiegen', en: 'Left turn' },
  right: { de: 'Rechtsabbiegen', en: 'Right turn' },
  zebra: { de: 'Zebrastreifen', en: 'Zebra crossing' },
  zone30: { de: '30er-Zone', en: '30 km/h zone' },
  lanes: { de: 'Mehrere Fahrstreifen', en: 'Road with several lanes' },
  oneway: { de: 'Einbahnstraße', en: 'One-way street' },
  fast: { de: 'Außerorts und schnelle Straßen', en: 'Out of town, 70 km/h and more' },
} satisfies Record<string, Text>;
export type Requirement = keyof typeof REQUIREMENTS;
export const ALL_REQUIREMENTS = Object.keys(REQUIREMENTS) as Requirement[];

const zebraRoads = new WeakMap<Town, Set<unknown>>();
function hasZebra(town: Town, link: Link) {
  let roads = zebraRoads.get(town);
  if (!roads) zebraRoads.set(town, (roads = new Set(town.crossings.map((c) => c.road))));
  return roads.has(link.road);
}

/** Does this road, reached from `before`, contain what is asked for? A junction counts for the road that leads to it. */
export function fulfils(town: Town, what: Requirement, link: Link, before?: Link, from = 0, to = link.path.length): boolean {
  const within = (i: number) => link.limits[i][0] < to && (link.limits[i + 1]?.[0] ?? link.path.length) > from;
  const came = before?.arrival;
  // The first road has no junction before it.
  switch (what) {
    case 'light': return came?.control === 'light';
    case 'stop': return came?.control === 'stop';
    case 'yield': return came?.control === 'yield';
    case 'rightFirst': return came?.control === 'right';
    case 'left': return !!before && came?.control !== 'bend' && turnInto(before, link) === 'left';
    case 'right': return !!before && came?.control !== 'bend' && turnInto(before, link) === 'right';
    case 'zebra':
      if (!from && to === link.path.length) return hasZebra(town, link);
      return town.crossings.some(c => {
        if (c.road !== link.road) return false;
        const at = link === c.road.links[0] ? c.metres : link.path.length - c.metres;
        return at >= from && at <= to;
      });
    case 'zone30': return link.limits.some(([, limit], i) => limit === 30 && within(i));
    case 'lanes': return link.lanes.length > 1;
    case 'oneway': return link.road.oneway;
    case 'fast': return link.limits.some(([, limit], i) => limit >= FAST && within(i));
  }
}

/** What a route contains */
export function coverageOf(town: Town, links: readonly Link[], start = 0, end?: number): Set<Requirement> {
  return new Set(ALL_REQUIREMENTS.filter(what => links.some((link, k) =>
    fulfils(town, what, link, links[k - 1], k === 0 ? start : 0, k === links.length - 1 ? end : undefined))));
}

/** Seconds that a road may seem longer than it is, by chance: so another drive takes another way. */
const CHANCE = 25;
/** Seconds of driving after which the search for something gives up */
const SEARCH = 1500;

export interface GeneratedRoute {
  links: Link[];
  covered: Set<Requirement>;
  /** What this town does not offer, or only too far away */
  missing: Requirement[];
}

/**
 * Finds a route that contains everything asked for: again and again the quickest way to the next thing that is still
 * missing. Then it goes on until it is `metres` long. Roads that were used already cost more.
 */
export function generateRoute(town: Town, from: Link, wanted: readonly Requirement[], random: () => number, metres = 0, most = SEARCH): GeneratedRoute {
  const links = [from];
  const used = new Map<Link, number>();
  const missing: Requirement[] = [];
  const left = new Set(wanted);
  const extra = new Map<Link, number>();
  const chance = (l: Link) => {
    if (!extra.has(l)) extra.set(l, random() * CHANCE);
    return extra.get(l)!;
  };
  const add = (way: Link[]) => {
    for (const link of way.slice(1)) {
      links.push(link);
      used.set(link, (used.get(link) ?? 0) + 1);
    }
    for (const what of coverageOf(town, links)) left.delete(what);
  };
  add([from]);
  const last = () => links[links.length - 1];
  while (left.size) {
    // The search sees roads, but some things need the road before: these are found with the exits of each road.
    // Only some of them count for the next piece: otherwise the nearest one decides, and every drive is the same.
    const some = [...left].filter(() => random() < 0.5);
    const search = (goals: readonly Requirement[]) => {
      const isGoal = (link: Link) => goals.some((what) => fulfils(town, what, link) || exitsOf(link).some((exit) => fulfils(town, what, exit, link)));
      return findRoute(last(), isGoal, { most, avoid: (l) => (used.get(l) ?? 0) * 40 + chance(l) });
    };
    const goals = some.length ? some : [...left];
    const here = publicExits(last(), exitsOf(last())).filter((exit) => goals.some((what) => fulfils(town, what, exit, last())));
    if (here.length) {
      add([last(), here[Math.floor(random() * here.length)]]);
      continue;
    }
    const way = search(goals) ?? (some.length ? search([...left]) : null);
    if (!way) {
      missing.push(...left);
      break;
    }
    add(way);
  }
  // The rest of the way is free, but prefers roads that are new.
  for (let guard = 0; metresOf(links) < metres && guard < 2000; guard++) {
    const exits = publicExits(last(), exitsOf(last()));
    if (!exits.length) break;
    const least = Math.min(...exits.map((e) => used.get(e) ?? 0));
    const fresh = exits.filter((e) => (used.get(e) ?? 0) === least);
    add([last(), fresh[Math.floor(random() * fresh.length)]]);
  }
  return { links, covered: coverageOf(town, links), missing };
}
