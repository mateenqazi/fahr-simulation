// Not from '../car': that one loads the town itself, and FLEET would not be there yet.
import { CAR_MODELS, FLEET, type CarModel } from '../car/models';
import { seeded } from '../random';
import { isInside } from './buildings';
import { hasCycleTrack } from './cycleways';
import type { Point } from './geometry';
import { limitSigns } from './limits';
import type { Road } from './network';
import { BAYS, isAllowedToPark, PARKING_FLAGS, type Orientation, type ParkingSection } from './roadTags';
import type { ParkedCar, Town } from './Town';

/** A row of places beside each other behind the kerb */
export interface BayRow {
  road: Road;
  /** 1 is the right side of the centre line, -1 the left one */
  side: 1 | -1;
  /** Metres along the centre line, measured at the kerb. Diagonal places lean, their backs lie `lean` metres farther on. */
  from: number;
  to: number;
  lean: number;
  count: number;
  orientation: Orientation;
  section: ParkingSection;
  /** Really a place on the road, but the simplified road has no room for it. */
  isAdapted: boolean;
}

/** Free metres before the corner of a junction and before a zebra crossing, as the law wants it, and around a bus stop */
const FREE = { junction: 5, zebra: 8, stop: 15, start: 11 };
/** Metres between a thing on the pavement and a car */
const AIR = 0.3;
/** Where the furniture of the town stands behind the kerb; the same as in render/town/furniture/room.ts */
const KERB = 0.6, MOST = 3;
/** Metres between the places at which the ground is examined */
const STEP = 2;
/** Behind the kerb, the ground is higher than the road. */
export const PAVEMENT = 0.15;
/** Cars that fit into a marked place */
const SMALL = FLEET.filter((model) => model !== 'van');

/** Cars drive forward into diagonal places, so these lean with the traffic of their side: 1 is along the centre line. */
export const flowOf = (road: Road, side: number) => (side > 0 || road.oneway ? 1 : -1);

/** Is there room beside the kerb of the simulated road, as in a one-way street with one lane? */
export const hasRoomAtKerb = (road: Road) => road.oneway && road.links[0].lanes.length === 1 && !road.closed;

/** Do the cars of this section stand on the road? Everything else is behind the kerb. */
export const standsOnRoad = (road: Road, { kind, orientation }: ParkingSection) => kind === 'lane' && orientation === 'parallel' && hasRoomAtKerb(road);

type Span = [from: number, to: number];
function without(spans: Span[], [a, b]: Span): Span[] {
  return spans.flatMap(([from, to]): Span[] => (b <= from || a >= to ? [[from, to]] : [...(a > from ? [[from, a] as Span] : []), ...(b < to ? [[b, to] as Span] : [])]));
}

/** Everything that stands or lies in the ground of this side up to `deep` metres behind the kerb, as metres along the road */
function takenBy(town: Town, road: Road, side: 1 | -1, deep: number): Span[] {
  const { path, half, links } = road;
  const { life, details } = town;
  const taken: Span[] = [];
  const reach = half + deep + MOST;
  /** Things that are mapped too near to the road are moved behind its kerb when they are drawn. */
  const block = (p: Point, r: number, moves = true) => {
    const place = path.project(p);
    if (place.right * side <= 0 || place.along < 0 || place.along > path.length) return;
    const right = moves ? Math.max(place.far, half + KERB + r) : place.far;
    if (right - place.far <= MOST + 0.05 && right - r < half + deep + AIR && right + r > half) taken.push([place.along - r - AIR, place.along + r + AIR]);
  };
  const around = <T>(grid: { near(p: Point, radius: number): Set<T> }, visit: (item: T) => void) => {
    const seen = new Set<T>();
    for (let s = 0; s < path.length + 40; s += 40) for (const item of grid.near(path.pose(Math.min(s, path.length)), 20 + reach)) seen.add(item);
    seen.forEach(visit);
  };
  const plain = (kind: Parameters<NonNullable<typeof life>['near']>[0], r: number) => around({ near: (p, radius) => life!.near(kind, p, radius) }, (p) => block(p, r));
  if (life) {
    for (const [kind, r] of [['lamps', 0.15], ['bins', 0.25], ['post', 0.35], ['recycling', 2.3], ['columns', 0.75], ['cabinets', 0.5], ['bollards', 0.1], ['fountains', 1.6], ['shelters', 2], ['clocks', 0.25]] as const) plain(kind, r);
    around(life.benches, (p) => block(p, 0.95));
    around(life.memorials, (p) => block(p, 0.55));
    around(life.metro, (p) => block(p, 2.7));
    around(life.fuel, (p) => block(p, 6));
    around(life.bikes, (p) => block(p, 0.6 + p.stands * 0.24));
    around(life.shops, (p) => p.kind === 'kiosk' && block(p, 2.2));
  }
  if (details) {
    around(details.trees, (p) => block(p, 0.35, false));
    around(details.platforms, (p) => block(p, 3));
  }
  for (const stop of [life?.stops, details?.stops]) if (stop) around<Point>(stop, (p) => {
    const { along, right, far } = path.project(p);
    // On a stop in the middle of a simplified avenue, the side says nothing.
    // Buses use stops up to this distance: see hazards/tram.ts.
    if (far < half + 9 && (right * side > 0 || far < 1)) taken.push([along - FREE.stop, along + FREE.stop]);
  });
  // The lines of cycle ways beside the road and of rails, metre by metre
  if (details) around(details.lines, ({ kind, separated, a, b }) => {
    if (separated) return;
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    const r = kind === 'cycle' ? 0.95 : 1.45;
    for (let s = 0; s <= long; s += 1) {
      const p = { x: a.x + ((b.x - a.x) * s) / long, z: a.z + ((b.z - a.z) * s) / long };
      const { right, far, along } = path.project(p);
      // Nearer to the road, no cycle way is drawn: see render/town/mappedWays.ts.
      if (right * side > 0 && far - r < half + deep && far > (kind === 'cycle' ? half + 0.9 : half - r)) taken.push([along - 1 - AIR, along + 1 + AIR]);
    }
  });
  for (const c of town.walkwaysNear(path.pose(path.length / 2), path.length / 2 + 10)) if (c.road === road) taken.push([c.metres - FREE.zebra, c.metres + FREE.zebra]);
  for (const [n, link] of links.entries()) {
    const alongRoad = (s: number) => (n ? path.length - s : s);
    if ((n ? -1 : 1) !== side) continue;
    // Signs and invented lamps stand 0.7 metres behind the kerb: see render/town/signs.ts and streetLamps.ts.
    const posts = limitSigns(link, !!town.squares).map((sign) => sign.along);
    if (link.arrival.control === 'priority') posts.push(link.path.length - link.to.reach - 8);
    for (let before = 35; before < link.path.length - link.from.reach; before += 40) posts.push(link.path.length - before);
    for (const s of posts) taken.push([alongRoad(s) - 0.4 - AIR, alongRoad(s) + 0.4 + AIR]);
  }
  for (const { at, radius } of path.bends) if (radius < (deep > 3 ? 90 : 45)) taken.push([at - 4, at + 4]);
  return taken;
}

/** Is this the ground of the road, and not of its neighbour, a junction, the water or a wood, where trees grow? */
function isOwnGround(town: Town, road: Road, p: Point) {
  const { network } = town;
  if (network.locate(p).road !== road || network.onRoad(p) || network.junctionAt(p)) return false;
  for (const { rings: [border, ...islands] } of town.landNear(p, 1)) if (isInside(p, border) && !islands.some((r) => isInside(p, r))) return false;
  return true;
}

/** The places behind the kerb of a road, where the map says that there are some and nothing else is there */
export function bayRowsOf(town: Town, road: Road): BayRow[] {
  const { tags } = town;
  if (!tags || road.closed) return [];
  const { path, half, links } = road;
  const rows: BayRow[] = [];
  for (const side of [1, -1] as const) {
    // A cycle track lies where the cars would stand.
    if (hasCycleTrack(links[side > 0 ? 0 : 1])) continue;
    const sections = tags.parkingOf(road, side).filter((s) => isAllowedToPark(s) && !standsOnRoad(road, s));
    if (!sections.length) continue;
    const [first, last] = [links[0].from.reach + FREE.junction, path.length - links[0].to.reach - FREE.junction];
    const known = new Map<number, Span[]>();
    for (const section of sections) {
      const { deep, long, angle } = BAYS[section.orientation];
      let taken = known.get(deep);
      if (!taken) known.set(deep, (taken = takenBy(town, road, side, deep)));
      let spans = section.free.map(([a, b]): Span => [Math.max(first, a), Math.min(last, b)]).filter(([a, b]) => b - a > long);
      for (const span of taken) spans = without(spans, span);
      const lean = angle && angle < Math.PI / 2 ? deep / Math.tan(angle) : 0;
      for (let [a, b] of spans) {
        // One free metre for the sign where a driver reaches the row
        if (flowOf(road, side) > 0) a += 1;
        else b -= 1;
        let start = a;
        for (let s = start; ; s += STEP) {
          const isIn = s <= b && [0.6, deep / 2, deep + 0.3].every((d) => isOwnGround(town, road, path.beside(s, side * (half + d))));
          if (isIn) continue;
          const end = Math.min(b, s - STEP);
          const count = Math.floor((end - start - lean) / long + 1e-6);
          if (count > 0) rows.push({ road, side, from: start, to: start + count * long, lean: lean * flowOf(road, side), count, orientation: section.orientation, section, isAdapted: section.kind === 'lane' });
          start = s + STEP;
          if (s > b) break;
        }
      }
    }
  }
  // A row that leans back begins farther on, so that its backs stay inside.
  for (const row of rows) if (row.lean < 0) [row.from, row.to] = [row.from - row.lean, row.to - row.lean];
  return rows;
}

/** The share of places with a car. Nobody has counted them: small residential streets are fuller, and at night most people are at home. */
function occupancy(road: Road, { flags }: ParkingSection, isNight: boolean) {
  if (flags & PARKING_FLAGS.PRIVATE) return 0.45;
  return road.limit <= 30 ? (isNight ? 0.9 : 0.72) : isNight ? 0.62 : 0.58;
}

/** Is a place at the kerb of a one-way street taken? `null` where the map says nothing. */
export function taggedShare(town: Town, road: Road, side: number, along: number): number | null {
  const section = town.tags?.parkingAt(road, side, along);
  if (!section) return null;
  return isAllowedToPark(section) && standsOnRoad(road, section) ? occupancy(road, section, town.isNight) : 0;
}

/** The cars behind the kerb. The same place has the same car by day and by night, if it has one. */
export function carsInBays(town: Town, rows: readonly BayRow[]): ParkedCar[] {
  const cars: ParkedCar[] = [];
  for (const { road, side, from, lean, count, orientation, section } of rows) {
    const { path, half, id } = road;
    const { deep, long, angle } = BAYS[orientation];
    const random = seeded(8101 + id * 53 + Math.round(from * 10) + (side > 0 ? 0 : 7));
    const share = occupancy(road, section, town.isNight);
    const flow = flowOf(road, side);
    for (let k = 0; k < count; k++) {
      const [there, which, shift, turned] = [random(), random(), random(), random()];
      if (there > share) continue;
      const model: CarModel = SMALL[Math.floor(which * SMALL.length)];
      const size = CAR_MODELS[model];
      const place = path.beside(from + (k + 0.5) * long + lean / 2 + (orientation === 'parallel' ? (shift - 0.5) * 0.7 : 0), side * (half + (orientation === 'parallel' ? 0.12 + size.width / 2 : deep / 2)));
      if (Math.hypot(place.x - town.start.x, place.z - town.start.z) < FREE.start) continue;
      // Forward or, in every third place at a right angle, backwards into it
      const back = orientation === 'perpendicular' && turned < 0.35 ? Math.PI : 0;
      const heading = place.heading + (flow > 0 ? 0 : Math.PI) + side * flow * angle + back;
      cars.push({ ...place, heading, speed: 0, size, model, up: PAVEMENT });
    }
  }
  return cars;
}
