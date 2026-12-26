// Finds the cycle lanes and tracks of the finished roads. Roads are joined, turned round, cut and moved on their way from
// OpenStreetMap into the game, so each finished road is compared with the original streets beside it.
import type { CycleDefinition, CycleKind } from '../src/core/town';
import type { Point } from '../src/core/town/geometry';
import { Grid } from '../src/core/town/Grid';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
type Way = { tags: Tags; geometry: Location[] };
type Place = (p: Location) => Point;
interface Side { kind: CycleKind; red: boolean; against: boolean }
interface Sides { right: Side | null; left: Side | null; oneway: boolean }
interface Piece { a: Point; long: number; dx: number; dz: number; name: string; sides: Sides }

/** Metres between the places at which a road is compared */
const STEP = 5;
/** So far away may the original of a street with the same name be: an avenue with two sides became one line in the middle. */
const SAME_NAME = 30;
/** Another name, or none, only counts almost on the same line. */
const OTHER_NAME = 6;
/** The largest difference of the direction, as a cosine */
const PARALLEL = Math.cos(Math.PI / 6);

const SIGNS: Record<string, CycleKind> = { 237: 'lane', 340: 'advisory' };
/** One side of an original street. Only what the tags say; everything else is null. */
function kindOf(value?: string, type?: string, sign?: string): CycleKind | null {
  if (value === 'track' || value === 'opposite_track') return 'track';
  if (value === 'separate') return 'separate';
  if (value === 'shared_lane') return type === 'advisory' ? 'advisory' : 'shared';
  if (value !== 'lane' && value !== 'opposite_lane') return null;
  if (type === 'exclusive') return 'lane';
  if (type === 'advisory') return 'advisory';
  if (type === 'pictogram') return 'shared';
  return SIGNS[/^DE:(237|340)$/.exec(sign ?? '')?.[1] ?? ''] ?? 'unclear';
}

/** The sides of an original street, seen by a driver on it. A one-way street that is drawn against its direction is turned round. */
export function cycleSides(tags: Tags): Sides {
  const oneway = ['yes', '-1'].includes(tags.oneway ?? '') || ['roundabout', 'circular'].includes(tags.junction ?? '');
  const side = (name: 'right' | 'left'): Side | null => {
    const get = (key: string) => tags[`cycleway:${name}${key}`] ?? tags[`cycleway:both${key}`] ?? tags[`cycleway${key}`];
    let value = tags[`cycleway:${name}`] ?? tags['cycleway:both'];
    // Without a side, a lane in a one-way street lies on the right, and one against the direction on the left.
    if (value === undefined && tags.cycleway) {
      const isOpposite = tags.cycleway.startsWith('opposite');
      if (!oneway || (name === (tags.oneway === '-1' ? 'left' : 'right')) !== isOpposite) value = tags.cycleway;
    }
    const kind = kindOf(value, get(':lane'), get(':traffic_sign'));
    if (!kind) return null;
    return { kind, red: get(':surface:colour') === 'red', against: value!.startsWith('opposite') || get(':oneway') === '-1' || tags['oneway:bicycle'] === 'no' };
  };
  const [right, left] = [side('right'), side('left')];
  return tags.oneway === '-1' ? { right: left, left: right, oneway } : { right, left, oneway };
}

const flip = ({ right, left, oneway }: Sides): Sides => ({ right: left, left: right, oneway });
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** The original streets in pieces, each with its direction and its sides */
function piecesOf(ways: Way[], place: Place) {
  const grid = new Grid<Piece>(40);
  for (const { tags, geometry } of ways) {
    const points = geometry.map(place);
    if (tags.oneway === '-1') points.reverse();
    const sides = cycleSides(tags);
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const long = dist(a, b);
      if (long > 0.01) grid.add({ a, long, dx: (b.x - a.x) / long, dz: (b.z - a.z) / long, name: tags.name ?? '', sides }, [a, b]);
    }
  }
  return grid;
}

/** The original street at a place, for a driver in this direction. In a one-way street, only the one for this direction counts. */
function originalAt(grid: Grid<Piece>, p: Point, dx: number, dz: number, name: string): Sides | null {
  let best: Sides | null = null;
  let least = Infinity;
  for (const piece of grid.near(p, SAME_NAME)) {
    const same = piece.dx * dx + piece.dz * dz;
    if (piece.sides.oneway ? same < PARALLEL : Math.abs(same) < PARALLEL) continue;
    const s = Math.min(piece.long, Math.max(0, (p.x - piece.a.x) * piece.dx + (p.z - piece.a.z) * piece.dz));
    const far = Math.hypot(piece.a.x + piece.dx * s - p.x, piece.a.z + piece.dz * s - p.z);
    const isSame = !!name && piece.name === name;
    if (far > (isSame ? SAME_NAME : OTHER_NAME)) continue;
    const rank = far + (isSame ? 0 : SAME_NAME);
    if (rank < least) [best, least] = [same > 0 ? piece.sides : flip(piece.sides), rank];
  }
  return best;
}

/** The kind that most of the road has. It has to win against having nothing, too. */
function vote(found: (Side | null | undefined)[]): Side | null {
  const seen = found.filter((f) => f !== undefined);
  if (!seen.length || seen.length < found.length / 2) return null;
  const count = new Map<CycleKind | null, number>();
  for (const f of seen) count.set(f?.kind ?? null, (count.get(f?.kind ?? null) ?? 0) + 1);
  const [[kind, most], second] = [...count].sort((a, b) => b[1] - a[1]);
  if (!kind || second?.[1] === most) return null;
  const mates = seen.filter((f) => f?.kind === kind);
  const isMost = (key: 'red' | 'against') => mates.filter((f) => f![key]).length > mates.length / 2;
  return { kind, red: isMost('red'), against: isMost('against') };
}

/** For each road with a `line`, a `name` and perhaps `oneway`: its cycle lanes as in RoadDefinition, or null */
export function cyclewaysOn(ways: Way[], place: Place, roads: { line: Point[]; name: string; oneway?: boolean }[]): (CycleDefinition | null)[] {
  const grid = piecesOf(ways, place);
  return roads.map(({ line, name, oneway }) => {
    const [right, left]: (Side | null | undefined)[][] = [[], []];
    for (let k = 1, rest = STEP / 2; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      const long = dist(a, b);
      const [dx, dz] = [(b.x - a.x) / long, (b.z - a.z) / long];
      for (; rest < long; rest += STEP) {
        const p = { x: a.x + dx * rest, z: a.z + dz * rest };
        const there = originalAt(grid, p, dx, dz, name);
        right.push(there ? there.right : undefined);
        // On a street with both directions, the left side is the right side of a driver who comes back.
        left.push(oneway ? (there ? there.left : undefined) : originalAt(grid, p, -dx, -dz, name)?.right);
      }
      rest -= long;
    }
    const [r, l] = [vote(right), vote(left)];
    if (!r && !l) return null;
    const red = [...(r?.red ? ['right' as const] : []), ...(l?.red ? ['left' as const] : [])];
    return { ...(r && { right: r.kind }), ...(l && { left: l.kind }), ...(red.length && { red }), ...(oneway && l?.against && { against: true }) };
  });
}

/** Kilometres of each kind, both sides counted */
export function cycleLengths(roads: { cycle?: CycleDefinition | null; long: number }[]) {
  const sum: Partial<Record<CycleKind, number>> = {};
  for (const { cycle, long } of roads) for (const kind of [cycle?.right, cycle?.left]) if (kind) sum[kind] = (sum[kind] ?? 0) + long / 1000;
  return Object.fromEntries(Object.entries(sum).map(([kind, km]) => [kind, +km.toFixed(1)]));
}

/** The same for the original streets */
export const originalLengths = (ways: Way[], place: Place) =>
  cycleLengths(ways.map(({ tags, geometry }) => {
    const { right, left } = cycleSides(tags);
    const points = geometry.map(place);
    return { cycle: { right: right?.kind, left: left?.kind }, long: points.reduce((s, p, k) => (k ? s + dist(points[k - 1], p) : 0), 0) };
  }));
