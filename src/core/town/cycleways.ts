import { busLaneOf } from './busLanes';
import { angleBetween, Path } from './geometry';
import { curveBetween } from './junctions';
import type { Link, Road } from './network';

/**
 * What the map says about one side of a road:
 * `lane` a Radfahrstreifen with a solid line, `advisory` a Schutzstreifen with a broken line, `unclear` one of these two,
 * `shared` only bicycle symbols on the lane of the cars, `track` a cycle track behind the kerb,
 * `separate` a cycle track of which only the side is known, not the exact place.
 */
export type CycleKind = 'lane' | 'advisory' | 'unclear' | 'shared' | 'track' | 'separate';
type CycleSide = 'right' | 'left';

/** The sides are seen in the direction from `from` to `to`. A side without a known cycle lane or track is left out. */
export interface CycleDefinition {
  right?: CycleKind;
  left?: CycleKind;
  /** Sides with a red surface */
  red?: readonly CycleSide[];
  /** On the left of a one-way street, bicycles ride against the cars. */
  against?: boolean;
}

/** A lane for cars does not become narrower than this beside a cycle lane. */
const CAR_LANE = 2.75;
/** Widths of a cycle lane, the best first; only the first one is enough for a Radfahrstreifen. */
const WIDTHS = [1.5, 1.25] as const;
/** The cycle track: metres from the kerb to both of its edges. Lamps and signs stand before it, people walk behind it. */
const TRACK = [0.95, 2.15] as const;
/** Metres between a junction and the lines, so that they do not run through the stop line */
const GAP = 1;
/** Shorter pieces are not worth a line. */
const SHORTEST = 5;

/** A cycle lane or track beside one direction of a road. */
export interface CycleBand {
  kind: CycleKind;
  /** The link on whose right side it lies; `from` and `to` are metres from its centre line, `start` and `end` metres along it. */
  link: Link;
  from: number;
  to: number;
  start: number;
  end: number;
  /** Behind the kerb? */
  isTrack: boolean;
  /** May not be driven on by cars. False where the road of the game only has room for a broken line. */
  isSolid: boolean;
  /** The real track exists, but its distance to the road is a guess. */
  isEstimated: boolean;
  isRed: boolean;
  /** Bicycles ride against the direction of `link`. */
  isReversed: boolean;
}

const isPainted = (kind?: CycleKind) => kind === 'lane' || kind === 'advisory' || kind === 'unclear';

/** Finds room for the cycle lanes on the road, and the middle of the lanes for cars beside them, for both directions. */
export function shareRoad(half: number, count: number, oneway: boolean, { right, left }: CycleDefinition = {}) {
  const [a, b] = [isPainted(right), isPainted(left)];
  /** The widest cycle lane, with `lines` of them beside `cars` lanes on `metres` */
  const widest = (metres: number, cars: number, lines: number) => (lines ? WIDTHS.find((w) => metres - lines * w >= cars * CAR_LANE) ?? 0 : 0);
  /** From the right to the left, between two edges */
  const lanesIn = (from: number, to: number) => Array.from({ length: count }, (_, k) => to - ((k + 0.5) * (to - from)) / count);
  if (!oneway) {
    const [first, second] = [a, b].map((has) => widest(half, count, Number(has)));
    return { widths: [first, second], lanes: [lanesIn(0, half - first), lanesIn(0, half - second)] };
  }
  const width = widest(2 * half, count, Number(a) + Number(b));
  const [first, second] = [a ? width : 0, b ? width : 0];
  // One lane has enough room in the middle; there it also keeps away from the cars that park on the other side.
  const lanes = count > 1 ? lanesIn(second - half, half - first) : [0];
  return { widths: [first, second], lanes: [lanes, lanes.map((x) => 0 - x).reverse()] };
}

const known = new WeakMap<Link, CycleBand | null>();
/** The cycle lane or track on the right side of a link. In a one-way street, the left side belongs to the closed link. */
export function cycleBand(link: Link): CycleBand | null {
  let band = known.get(link);
  if (band === undefined) known.set(link, (band = bandOf(link)));
  return band;
}

function bandOf(link: Link): CycleBand | null {
  const { road, path } = link;
  const n = road.links[0] === link ? 0 : 1;
  const side: CycleSide = n ? 'left' : 'right';
  const kind = road.cycle?.[side];
  const [start, end] = [link.from.reach + GAP, path.length - link.to.reach - GAP];
  if (!kind || road.closed || end - start < SHORTEST) return null;
  const isTrack = kind === 'track' || kind === 'separate';
  const width = road.cycleWidths[n];
  if (isPainted(kind) && !width) return null;
  const lane = link.lanes[0];
  const [from, to] = isTrack ? TRACK.map((x) => road.half + x) : kind === 'shared' ? [lane + 0.3, lane + 1.3] : [road.half - width, road.half];
  return {
    kind, link, from, to, start, end, isTrack,
    isSolid: kind === 'lane' && width >= WIDTHS[0],
    isEstimated: kind === 'separate',
    isRed: !!road.cycle?.red?.includes(side),
    isReversed: road.oneway && n === 1 && !road.cycle?.against,
  };
}

/** The cycle lane on the road, without tracks and symbols */
export function paintedBand(link: Link) {
  const band = cycleBand(link);
  return band && isPainted(band.kind) ? band : null;
}

/** May a car stand at the right kerb? On cycle lanes of both kinds and on bus lanes it is forbidden. */
export const mayStopAtKerb = (link: Link) => !paintedBand(link) && !busLaneOf(link);

export const hasCycleTrack = (link: Link) => !!cycleBand(link)?.isTrack;

export interface CyclePassage {
  before: CycleBand;
  after: CycleBand;
  /** The middle of the way */
  path: Path;
  /** Does it cross the mouth of a side road? Otherwise it goes on beside the kerb. */
  crosses: boolean;
}

/** Up to this change of direction in radians, a cycle lane goes straight on. */
const STRAIGHT = 0.6;
const FULL = Math.PI * 2;

/**
 * The way of a cycle lane or track through the junction at the end of a link. It is marked across a side road only at
 * traffic lights and on priority roads; without such rules, or where the lane does not go on, there is nothing.
 */
export function cyclePassage(link: Link): CyclePassage | null {
  const before = cycleBand(link);
  const { control, heading } = link.arrival;
  if (!before || before.kind === 'shared' || control === 'stop' || control === 'yield') return null;
  const turn = (other: Link) => Math.abs(angleBetween(heading, other.path.pose(0).heading));
  const { arms } = link.to;
  const next = arms.map((arm) => arm.out).filter((out) => out.road !== link.road).sort((a, b) => turn(a) - turn(b))[0];
  const after = next && turn(next) < STRAIGHT ? cycleBand(next) : null;
  if (!after || after.kind === 'shared' || after.isTrack !== before.isTrack || next.road.half !== link.road.half) return null;
  // The arms between the way ahead and the way back, with the clock, are on the right side.
  const ahead = next.path.pose(0).heading;
  const clockwise = (h: number) => (((h - ahead) % FULL) + FULL) % FULL;
  const crosses = arms.some((arm) => arm.out.road !== link.road && arm.out !== next && clockwise(arm.heading) < clockwise(heading + Math.PI));
  if (crosses && control !== 'light' && control !== 'priority') return null;
  const middle = ({ from, to }: CycleBand) => (from + to) / 2;
  const line = curveBetween(link.path.beside(link.path.length - link.to.reach, middle(before)), next.path.beside(next.from.reach, middle(after)));
  return { before, after, path: new Path(line), crosses };
}

/** Both sides of a road */
export const cycleBands = (road: Road) => road.links.map(cycleBand).filter((band) => band !== null);
