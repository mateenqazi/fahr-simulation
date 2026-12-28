import { isAllowed, type LimitSection, type Link, type Road, type RoadDefinition } from './network';

/** The file that tools/importAccess.mjs writes: who may use a street, as OpenStreetMap says it */
export interface AccessFile {
  date: string;
  /** Number of roads in streets.json. For another map, the numbers of the roads would be wrong. */
  roads: number;
  count: Record<string, number>;
  /** By the number of the road: streets that are closed to cars, and ways into the dead ends that this makes */
  closed: Record<string, 'forth' | 'back' | 'both'>;
  /** Closed to all vehicles, so with Zeichen 250. The other closed streets have only a barrier. */
  banned: number[];
  /** Only for residents and visitors: 1 is a ban for all vehicles (Zeichen 250), 2 one for motor vehicles (Zeichen 260) */
  residents: Record<string, 1 | 2>;
  /** Fahrradstraßen (Zeichen 244.1): 0 without a plate that the map knows, 1 for residents, 2 for all motor vehicles */
  cycleStreets: Record<string, 0 | 1 | 2>;
  /** One-way streets in which cyclists may ride in both directions */
  bothWays: number[];
}

/** km/h in a Fahrradstraße */
const CYCLE_STREET = 30;

const banned = new WeakSet<Road>();
const bothWays = new WeakSet<Road>();
const residents = new WeakMap<Road, 1 | 2>();
const cycleStreets = new WeakMap<Road, 0 | 1 | 2>();

/** The roads of a new city with the closed ones and the limit of cycle streets. Everything keeps its number. */
export function withAccess(roads: readonly RoadDefinition[], file: AccessFile): RoadDefinition[] {
  const slow = (list: readonly LimitSection[]) => list.map(([from, limit, zone]): LimitSection => (zone ? [from, Math.min(limit, CYCLE_STREET), zone] : [from, Math.min(limit, CYCLE_STREET)]));
  return roads.map((road, id) => {
    const closed = file.closed[id];
    const isCycleStreet = id in file.cycleStreets;
    if (!closed && !isCycleStreet) return road;
    return {
      ...road, ...(closed && { closed }),
      ...(isCycleStreet && { limit: Math.min(road.limit, CYCLE_STREET), ...(road.limits && { limits: [slow(road.limits[0]), slow(road.limits[1])] as const }) }),
    };
  });
}

/** Writes down who may use the roads of a new city. */
export function setAccess(file: AccessFile, roads: readonly Road[]) {
  for (const id of file.banned) banned.add(roads[id]);
  for (const id of file.bothWays) bothWays.add(roads[id]);
  for (const [id, kind] of Object.entries(file.residents)) residents.set(roads[Number(id)], kind);
  for (const [id, plate] of Object.entries(file.cycleStreets)) cycleStreets.set(roads[Number(id)], plate);
}

/** Closed by a real sign, and not only because the simplified map has no way back there */
export const isBanned = (road: Road) => banned.has(road);
export const isBothWaysForCycles = (road: Road) => bothWays.has(road);
export const isCycleStreet = (road: Road) => cycleStreets.has(road);
export const cycleStreetPlate = (road: Road) => cycleStreets.get(road);

/** "Anlieger frei", on its own sign or below that of a cycle street */
export const residentsBan = (road: Road) => residents.get(road);
const isForResidents = (road: Road) => residents.has(road) || cycleStreets.get(road) === 1;

/** Does this direction need its own sign behind the junction? Not where everybody comes from the same kind of street. */
const needsSign = (link: Link, isSame: (road: Road) => boolean) =>
  isSame(link.road) && link.from.arms.length > 1 && link.from.arms.some(({ in: before }) => before.road !== link.road && isAllowed(before) && !isSame(before.road));
export const entersResidentsBan = (link: Link) => needsSign(link, (road) => residents.has(road));
export const entersCycleStreet = (link: Link) => needsSign(link, isCycleStreet);

/** Does this way lead from a street for everybody into one for residents? The examiner does not ask for that without need. */
export const entersResidents = (link: Link, exit: Link) => isForResidents(exit.road) && !isForResidents(link.road);

/** The exits that a driver without a goal there may take; all of them where nothing else is left */
export function publicExits(link: Link, exits: Link[]) {
  const open = exits.filter((exit) => !entersResidents(link, exit));
  return open.length ? open : exits;
}
