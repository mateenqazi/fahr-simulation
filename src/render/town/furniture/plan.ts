import { platformSite } from '../platforms';
import { tramLinks, tramStop } from '../../../core/hazards/tram';
import type { Directed, Furniture, Point } from '../../../core/town';
import type { Part } from '../part';
import { beside, inSquare, middleOf, roadBeside, roomOf, type Room } from './room';

/** Something that is drawn; its model looks to `yaw`. */
export interface Thing extends Point {
  yaw: number;
  name?: string;
  /** Length of an entrance or size of a canopy compared with the model */
  scale?: number;
}

const KINDS = [
  'stops', 'shelters', 'metro', 'metroSigns', 'fuel', 'prices', 'memorials', 'fountains', 'clocks', 'columns', 'recycling', 'post', 'cabinets', 'benches', 'bins', 'hoops', 'bicycles', 'bollards',
] as const;
export type ThingKind = (typeof KINDS)[number];
export type FurniturePlan = Record<ThingKind, Thing[]>;

/** Outer sizes of the larger models: along their front and from front to back */
export const SIZE = { shelter: [3.7, 1.5], metro: [2.3, 5], canopy: [11, 6.6], container: [1.5, 1.25] } as const;
/** Metres between two bicycle stands */
const HOOPS = 0.85;
/** Nearer to a road than this, things look to it. */
const AT_ROAD = 14;
/** Metres from the middle of a fuel station to its canopy, towards the road */
const FORECOURT = [0, 6, 12, 18];
/** So many places are tried between two pictures. */
const PAUSE = 5;

/**
 * The map does not say which trains stop, and it often names only the streets above. These entrances lead to the S-Bahn
 * alone, or to both: Hauptwache (Katharinenkirche), Konstablerwache (Konrad-Adenauer- and Kurt-Schumacher-Straße), Südbahnhof.
 */
const S_ONLY = /^(Taunusanlage|Ostendstraße|Mühlberg)/, S_TOO = /Hauptwache|Katharinenkirche|Konstablerwache|Konrad-Adenauer|Kurt-Schumacher|Südbahnhof|Hauptbahnhof/;
export const hasSuburban = (name: string) => S_ONLY.test(name) || S_TOO.test(name);
export const hasUnderground = (name: string) => !S_ONLY.test(name);
/** Stairs and escalators side by side are several entrances in the map, but one here. */
const SAME_ENTRANCE = 7;

/** "Zeil, Stiftstraße" and "U-Bahn-Eingang Kettelerallee 13, 6": the first street is enough for a sign. */
export const entranceName = (name: string) =>
  name.replace(/^U-Bahn.Eingang /, '').split(/[;,]| \/ /)[0].replace(/\s+\d+([-–]\d+)?$/, '').trim();

/** Always the same number from 0 to 1 for a place */
const chance = ({ x, z }: Point) => Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;

/** Stops of buses and trams, with the pole at the kerb and a shelter behind it */
function* planStops(part: Part, room: Room, plan: FurniturePlan): Generator<void> {
  const { town } = part;
  const life = town.life!;
  const middle = middleOf(part);
  const half = town.squares!.size / 2;
  // The track-facing platform renderer already supplies these signs and shelters.
  const platforms = [...town.details?.platforms.near(middle, half + 80) ?? []].flatMap(p => {
    const site = platformSite(town, p);
    return site ? [{ ...site, name: p.name }] : [];
  });
  const hasPlatform = (p: Point, name?: string) => platforms.some(q =>
    Math.hypot(q.x-p.x, q.z-p.z) < (name && name === q.name ? 35 : 8) && (!!name || q.shelter));
  const isNamed = (p: Point, name: string, far: number) => plan.stops.some((s) => s.name === name && Math.hypot(s.x - p.x, s.z - p.z) < far);
  const [wide, deep] = SIZE.shelter;
  const addShelter = (p: Point, yaw: number) => {
    if (!room.fits(p, yaw, wide, deep)) return false;
    plan.shelters.push({ ...p, yaw });
    for (const a of [-1.2, 0, 1.2]) room.take(beside(p, yaw, a, 0), 0.8);
    return true;
  };
  const addPole = (p: Point, name: string) => {
    const at = room.settle(p, 0.25);
    if (!at) return null;
    const { yaw } = roadBeside(town, at);
    const pole = { ...at, yaw, name };
    plan.stops.push(pole);
    room.take(at, 0.3);
    return pole;
  };
  for (const p of inSquare(part, life.near('shelters', middle, half))) {
    if (hasPlatform(p)) continue;
    const at = yield* room.search(p, 1, (q) => room.fits(q, roadBeside(town, q).yaw, wide, deep));
    if (at) addShelter(at, roadBeside(town, at).yaw);
    yield;
  }
  for (const stop of inSquare(part, life.stops.near(middle, half))) {
    if ((stop.isTram && hasPlatform(stop, stop.name)) || isNamed(stop, stop.name, 8)) continue;
    const pole = addPole(stop, stop.name);
    yield;
    if (!pole || !stop.hasShelter) continue;
    if ([...life.near('shelters', stop, 14)].some((s) => Math.hypot(s.x - stop.x, s.z - stop.z) < 14)) continue;
    // Beside the pole, and a little farther from the kerb if there is a cycle track
    const places = [0, 0.8, 1.6, 2.6].flatMap((back) => [2.6, -2.6, 4, -4].map((aside) => beside(pole, pole.yaw, aside, -0.2 - back)));
    for (const place of places) if (addShelter(place, pole.yaw)) break;
    yield;
  }
  // Trams stop on their rails; the sign stands beside the road, or on the platform next to them.
  const tram = function* (): Generator<Point & { name: string }> {
    const lines = tramLinks(town);
    for (const road of part.roads) for (const link of road.links) {
      const stop = lines.has(link) && tramStop(link);
      if (stop && part.owns!(road, link === road.links[0] ? stop.along : road.path.length - stop.along)) yield { ...link.path.beside(stop.along, road.half + 0.9), name: stop.name };
    }
    for (const stop of inSquare(part, town.details?.stops.near(middle, half) ?? [])) {
      const { road, along, kerb, side } = roadBeside(town, stop);
      if (kerb > 0) yield stop;
      else yield { ...road.path.beside(along, side * (road.half + 0.9)), name: stop.name };
    }
  };
  for (const stop of tram()) {
    if (hasPlatform(stop, stop.name)) continue;
    const { side, road } = roadBeside(town, stop);
    const isSame = (o: Point & { name?: string }) => {
      const far = Math.hypot(o.x - stop.x, o.z - stop.z);
      if (far < 9) return true;
      const there = far < 35 && o.name === stop.name && roadBeside(town, o);
      return there && there.road === road && there.side === side;
    };
    if (plan.stops.some(isSame) || [...life.stops.near(stop, 35)].some(isSame)) continue;
    addPole(stop, stop.name);
    yield;
  }
}

/** Entrances to the underground: the stairs where there is room, otherwise only the sign */
function* planMetro(part: Part, room: Room, plan: FurniturePlan): Generator<void> {
  const { town } = part;
  const [wide, deep] = SIZE.metro;
  for (const entrance of inSquare(part, town.life!.metro.near(middleOf(part), town.squares!.size / 2))) {
    const { name } = entrance;
    if (plan.metroSigns.some((s) => s.name === name && Math.hypot(s.x - entrance.x, s.z - entrance.z) < SAME_ENTRANCE)) continue;
    const { yaw } = roadBeside(town, entrance);
    const ways = entrance.heading === null ? [Math.PI / 2, -Math.PI / 2, Math.PI, 0].map((turn) => yaw + turn) : [Math.PI - entrance.heading];
    let found: Thing | null = null;
    for (const scale of [1, 0.75]) {
      for (const way of ways) {
        const at: Point | null = found ? null : yield* room.search(entrance, 1.1, (q) => room.fits(q, way, wide, deep * scale));
        if (at) found = { ...at, yaw: way, scale };
        yield;
      }
    }
    if (found) {
      plan.metro.push(found);
      for (const a of [-1.8, -0.6, 0.6, 1.8]) room.take(beside(found, found.yaw, 0, a * found.scale!), 1.15);
      // The sign stands at the corner where the stairs begin.
      const sign = beside(found, found.yaw, wide / 2 - 0.08, (deep / 2) * found.scale! - 0.08);
      plan.metroSigns.push({ ...sign, yaw: roadBeside(town, sign).yaw, name });
      continue;
    }
    const at = room.settle(entrance, 0.25);
    if (!at) continue;
    plan.metroSigns.push({ ...at, yaw: roadBeside(town, at).yaw, name });
    room.take(at, 0.3);
  }
}

function* planFuel(part: Part, room: Room, plan: FurniturePlan): Generator<void> {
  const { town } = part;
  const [wide, deep] = SIZE.canopy;
  for (const station of inSquare(part, town.life!.fuel.near(middleOf(part), town.squares!.size / 2))) {
    const { yaw, kerb } = roadBeside(town, station);
    let found: Thing | null = null;
    // The point in the map is the middle of the whole ground, often in the shop. The pumps are between it and the road.
    for (const scale of [1, 0.75]) for (const ahead of FORECOURT) for (const way of [yaw, yaw + Math.PI / 2]) {
      const at: Point | null = found || ahead > kerb ? null : yield* room.search(beside(station, yaw, 0, ahead), 2, (q) => room.fits(q, way, wide * scale, deep * scale));
      if (at) found = { ...at, yaw: way, scale };
      yield;
    }
    if (!found) continue;
    plan.fuel.push(found);
    for (const a of [-4, -1.4, 1.4, 4]) for (const b of [-1.6, 1.6]) room.take(beside(found, found.yaw, a * found.scale!, b * found.scale!), 1.7);
    // The prices stand between the canopy and the road.
    const { yaw: toRoad, kerb: rest } = roadBeside(town, found);
    const at = room.settle(beside(found, toRoad, 3, Math.max(0, rest - 1.6)), 0.7) ?? room.settle(beside(found, toRoad, -3, Math.max(0, rest - 1.6)), 0.7);
    if (at) {
      plan.prices.push({ ...at, yaw: roadBeside(town, at).yaw, name: station.name });
      room.take(at, 0.7);
    }
  }
}

/** Finds a place for everything that is mapped in one square. The large and important things come first. */
export function* planFurniture(part: Part): Generator<void, FurniturePlan> {
  const plan = Object.fromEntries(KINDS.map((kind) => [kind, []])) as unknown as FurniturePlan;
  const { town } = part;
  const { life } = town;
  if (!life || !part.square || !town.squares) return plan;
  const room = roomOf(part);
  const [middle, half] = [middleOf(part), town.squares.size / 2];
  yield* planStops(part, room, plan);
  yield* planMetro(part, room, plan);
  yield* planFuel(part, room, plan);

  let tried = 0;
  /** Looks to the road, or, away from it, to any side */
  const wayOf = (p: Point & Partial<Directed>) => {
    if (typeof p.heading === 'number') return Math.PI - p.heading;
    const { yaw, kerb } = roadBeside(town, p);
    return kerb < AT_ROAD ? yaw : chance(p) * Math.PI * 2;
  };
  const put = function* <T extends Point & Partial<Directed>>(kind: ThingKind, items: Iterable<T>, r: number): Generator<void> {
    for (const item of inSquare(part, items)) {
      if (++tried % PAUSE === 0) yield;
      const at = room.settle(item, r);
      if (!at) continue;
      plan[kind].push({ ...at, yaw: typeof item.heading === 'number' ? wayOf(item) : wayOf(at), name: (item as { name?: string }).name });
      room.take(at, r);
    }
  };
  const plain = (kind: Furniture) => life.near(kind, middle, half);
  yield* put('memorials', life.memorials.near(middle, half), 0.55);
  yield* put('fountains', plain('fountains'), 1.6);
  yield* put('clocks', plain('clocks'), 0.25);
  yield* put('columns', plain('columns'), 0.75);

  for (const p of inSquare(part, plain('recycling'))) {
    const [wide, deep] = SIZE.container;
    for (const count of [3, 1]) {
      const at = yield* room.search(p, 0.8, (q) => room.fits(q, roadBeside(town, q).yaw, wide * count + 0.2, deep));
      yield;
      if (!at) continue;
      const { yaw } = roadBeside(town, at);
      for (let k = 0; k < count; k++) {
        const one = beside(at, yaw, (k - (count - 1) / 2) * (wide + 0.1), 0);
        plan.recycling.push({ ...one, yaw });
        room.take(one, 0.75);
      }
      break;
    }
  }
  yield* put('post', plain('post'), 0.35);
  yield* put('cabinets', plain('cabinets'), 0.5);
  yield* put('bollards', plain('bollards'), 0.1);
  yield* put('benches', life.benches.near(middle, half), 0.85);
  yield* put('bins', plain('bins'), 0.25);

  for (const rack of inSquare(part, life.bikes.near(middle, half))) {
    // A bicycle is longer than its stand.
    const isFree = (q: Point, yaw: number) => [-0.6, 0, 0.6].every((a) => room.isFree(beside(q, yaw, 0, a), 0.3));
    const at = yield* room.search(rack, 0.9, (q) => isFree(q, wayOf(q)));
    yield;
    if (!at) continue;
    const yaw = wayOf(at);
    const row: Thing[] = [];
    for (const side of [1, -1]) for (let k = side > 0 ? 0 : 1; row.length < rack.stands; k++) {
      const one = { ...beside(at, yaw, side * k * HOOPS, 0), yaw };
      if ((side > 0 && k >= rack.stands / 2) || !isFree(one, yaw)) break;
      row.push(one);
    }
    for (const one of row) {
      plan.hoops.push(one);
      for (const a of [-0.6, 0, 0.6]) room.take(beside(one, yaw, 0, a), 0.35);
      const bicycle = beside(one, yaw, 0.13, 0);
      if (chance(one) < 0.55 && !town.network.junctionAt(bicycle)) plan.bicycles.push({ ...bicycle, yaw: yaw + (chance({ x: one.z, z: one.x }) < 0.5 ? Math.PI : 0) });
    }
    yield;
  }
  return plan;
}
