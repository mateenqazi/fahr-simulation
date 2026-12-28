import type { Link, Road } from './network';

/** The file that tools/roadNames.mjs writes. A road is only in it when its own name is not right everywhere. */
export interface StreetNameFile {
  date: string;
  /** Number of roads in streets.json. For another map, the numbers of the roads would be wrong. */
  roads: number;
  count: Record<string, number>;
  /** By the number of the road: from this many metres along the centre line on, this name */
  names: Record<string, [from: number, name: string][]>;
}

export interface NameSection {
  from: number;
  to: number;
  name: string;
}

/**
 * The importer joins streets that go on in each other, and `road.name` is the name of the longer one. Whoever wants to know
 * in which street a place is has to ask here.
 */
const sections = new WeakMap<Road, readonly NameSection[]>();

export function setStreetNames(file: StreetNameFile, roads: readonly Road[]) {
  for (const [id, list] of Object.entries(file.names)) {
    const road = roads[Number(id)];
    if (road) sections.set(road, list.map(([from, name], k) => ({ from, to: list[k + 1]?.[0] ?? road.path.length, name })));
  }
}

/** All names of a road, from the start of its centre line; most have one */
export const namesOf = (road: Road): readonly NameSection[] => sections.get(road) ?? [{ from: 0, to: road.path.length, name: road.name }];

/** The street at this place of a road, in metres along its centre line */
export function nameAt(road: Road, along: number): string {
  const list = sections.get(road);
  return list ? (list.find((s) => along < s.to) ?? list[list.length - 1]).name : road.name;
}

/** The same for a driver: metres along this direction */
export const nameOn = (link: Link, along: number) => nameAt(link.road, link === link.road.links[0] ? along : link.path.length - along);
/** The street into which one comes with this direction, and the one in which one arrives at its end */
export const nameAtStart = (link: Link) => nameOn(link, 0);
export const nameAtEnd = (link: Link) => nameOn(link, link.path.length);
/** The longest section with this name */
export const sectionOf = (road: Road, name: string) =>
  namesOf(road).reduce<NameSection | undefined>((best, s) => (s.name === name && (!best || s.to - s.from > best.to - best.from) ? s : best), undefined);
