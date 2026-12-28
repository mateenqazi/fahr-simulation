// Finds the surface and the parking of the finished roads. As for cycle lanes and speed limits, roads are joined, cut and moved
// on their way into the game, so each finished road is compared with the original streets beside it, every few metres.
import { BAYS, ORIENTATIONS, PARKING_FLAGS, PARKING_KINDS, ROAD_SURFACES, type Orientation, type ParkingKind, type RoadSurface, type RoadTagFile } from '../src/core/town/roadTags';
import type { Point } from '../src/core/town/geometry';
import { Grid } from '../src/core/town/Grid';
import type { Road } from '../src/core/town/network';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
export type Way = { tags: Tags; geometry: Location[] };
interface ParkingSide { kind: ParkingKind; orientation: Orientation; flags: number }
interface Found { right?: ParkingSide; left?: ParkingSide; surface?: { surface: RoadSurface; rough: number } }
interface Piece { a: Point; long: number; dx: number; dz: number; name: string; oneway: boolean; found: Found }

/** Metres between the places at which a road is compared */
const STEP = 5;
/** So far away may the original of a street with the same name be, and one with another name: see cycleways.ts. */
const SAME_NAME = 30;
const OTHER_NAME = 6;
const PARALLEL = Math.cos(Math.PI / 6);
/** Shorter stretches are noise from side streets, or too short to be seen. */
const SHORTEST = { surface: 15, parking: 15 };
/** Metres that stay free between a place for parking and a wall */
const WALL = 0.4;

const SURFACES: Record<string, RoadSurface> = {
  asphalt: 'asphalt', chipseal: 'asphalt', sett: 'sett', cobblestone: 'sett', unhewn_cobblestone: 'cobble', paving_stones: 'paving', concrete: 'concrete',
  'concrete:plates': 'concrete', 'concrete:lanes': 'concrete', gravel: 'loose', fine_gravel: 'loose', compacted: 'loose', unpaved: 'loose', ground: 'loose', dirt: 'loose',
};
/** The surface that the tags name; `paved` says too little. */
export function surfaceOf(tags: Tags) {
  // "sett;asphalt": the first one is the main one.
  const surface = SURFACES[tags.surface?.split(';')[0] ?? ''];
  if (!surface) return undefined;
  const rough = tags.smoothness === 'bad' ? 1 : /^(very_bad|horrible|very_horrible|impassable)$/.test(tags.smoothness ?? '') ? 2 : 0;
  return { surface, rough };
}

const KINDS: Record<string, ParkingKind> = {
  no: 'no', lane: 'lane', yes: 'lane', shoulder: 'lane', street_side: 'street_side', on_kerb: 'on_kerb', half_on_kerb: 'half_on_kerb', separate: 'separate',
};
/** The parking on one side of an original street, seen in the direction in which it is drawn; undefined where nobody has mapped it */
export function parkingOf(tags: Tags, side: 'right' | 'left'): ParkingSide | undefined {
  const get = (key: string) => tags[`parking:${side}${key}`] ?? tags[`parking:both${key}`];
  const { NO_PARKING, NO_STOPPING, FEE, PRIVATE, RESERVED, GUESSED } = PARKING_FLAGS;
  const kind = KINDS[get('') ?? ''];
  if (!kind) return undefined;
  const found = ORIENTATIONS.find((o) => o === get(':orientation'));
  const restriction = get(':restriction') ?? '';
  const access = get(':access');
  let flags = 0;
  // With a condition, as "no_stopping @ (Mo-Fr 07:00-19:00)", parking is allowed at other times: that is not a ban here.
  if (restriction === 'no_parking') flags |= NO_PARKING;
  if (restriction === 'no_stopping') flags |= NO_STOPPING;
  if (restriction === 'loading_only' || restriction === 'charging_only' || access === 'no') flags |= RESERVED;
  if (get(':fee') === 'yes') flags |= FEE;
  if (access === 'private' || get(':private')) flags |= PRIVATE;
  if (!found && kind !== 'no' && kind !== 'separate') flags |= GUESSED;
  return { kind, orientation: found ?? 'parallel', flags };
}

function piecesOf(ways: Way[], place: (p: Location) => Point) {
  const grid = new Grid<Piece>(40);
  for (const { tags, geometry } of ways) {
    const points = geometry.map(place);
    const [right, left] = [parkingOf(tags, 'right'), parkingOf(tags, 'left')];
    const isReversed = tags.oneway === '-1';
    if (isReversed) points.reverse();
    const found: Found = { surface: surfaceOf(tags), ...(isReversed ? { right: left, left: right } : { right, left }) };
    const oneway = isReversed || tags.oneway === 'yes' || ['roundabout', 'circular'].includes(tags.junction ?? '');
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      if (long > 0.01) grid.add({ a, long, dx: (b.x - a.x) / long, dz: (b.z - a.z) / long, name: tags.name ?? '', oneway, found }, [a, b]);
    }
  }
  return grid;
}

/** The original street at a place, for a driver in this direction. In a one-way street, only the one for this direction counts. */
function originalAt(grid: Grid<Piece>, p: Point, dx: number, dz: number, name: string): Found | undefined {
  let best: Found | undefined;
  let least = Infinity;
  for (const piece of grid.near(p, SAME_NAME)) {
    const same = piece.dx * dx + piece.dz * dz;
    if (piece.oneway ? same < PARALLEL : Math.abs(same) < PARALLEL) continue;
    const s = Math.min(piece.long, Math.max(0, (p.x - piece.a.x) * piece.dx + (p.z - piece.a.z) * piece.dz));
    const far = Math.hypot(piece.a.x + piece.dx * s - p.x, piece.a.z + piece.dz * s - p.z);
    const isSame = !!name && piece.name === name;
    if (far > (isSame ? SAME_NAME : OTHER_NAME)) continue;
    const rank = far + (isSame ? 0 : SAME_NAME);
    const { right, left, surface } = piece.found;
    if (rank < least) [best, least] = [same > 0 ? piece.found : { right: left, left: right, surface }, rank];
  }
  return best;
}

interface Run<T> { from: number; to: number; value: T | undefined }
/** Joins equal neighbours, and gives stretches that are too short to the longer neighbour, the shortest first. */
export function runsOf<T>(values: (T | undefined)[], end: number, least: number): Run<T>[] {
  const step = end / values.length;
  const key = (v: T | undefined) => JSON.stringify(v ?? null);
  const list: Run<T>[] = values.map((value, k) => ({ from: k * step, to: (k + 1) * step, value }));
  for (;;) {
    for (let k = list.length - 1; k > 0; k--) if (key(list[k].value) === key(list[k - 1].value)) list[k - 1].to = list.splice(k, 1)[0].to;
    const long = (k: number) => (list[k] ? list[k].to - list[k].from : 0);
    const k = list.reduce((best, _, m) => (long(m) < long(best) ? m : best), 0);
    if (list.length < 2 || long(k) >= least) return list;
    if (long(k - 1) >= long(k + 1)) list[k - 1].to = list.splice(k, 1)[0].to;
    else list[k + 1].from = list.splice(k, 1)[0].from;
  }
}

/** Pairs of metres between which no wall stands in the ground of the places behind the kerb */
function freeOf(road: Road, side: number, from: number, to: number, orientation: Orientation, hits: (p: Point) => boolean) {
  const free: number[] = [];
  const isFree = (s: number) => {
    for (let d = 0.3; d < BAYS[orientation].deep + WALL + 0.5; d += 0.5) if (hits(road.path.beside(s, side * (road.half + Math.min(d, BAYS[orientation].deep + WALL))))) return false;
    return true;
  };
  let start: number | null = null;
  for (let s = from; ; s += 0.5) {
    const isIn = s <= to && isFree(s);
    if (isIn) start ??= s;
    else if (start !== null) {
      if (s - 0.5 - start >= BAYS[orientation].long) free.push(+start.toFixed(1), +(s - 0.5).toFixed(1));
      start = null;
    }
    if (s > to) return free;
  }
}

export function roadTagsOn(ways: Way[], place: (p: Location) => Point, roads: readonly Road[], hits: (p: Point) => boolean, date: string): RoadTagFile {
  const grid = piecesOf(ways, place);
  const count: Record<string, number> = { surfaceKnown: 0, surfaceUnknown: 0, parkingSidesKnown: 0, parkingSidesPartly: 0, parkingSidesUnknown: 0 };
  const add = (key: string, n = 1) => (count[key] = Math.round((count[key] ?? 0) + n));
  const file: RoadTagFile = { date, roads: roads.length, count, surface: {}, parking: {} };
  for (const road of roads) {
    const { path, name, oneway } = road;
    const samples = Math.max(1, Math.round(path.length / STEP));
    const seen: (Found | undefined)[][] = [[], []];
    for (let k = 0; k < samples; k++) {
      const { x, z, heading } = path.pose(((k + 0.5) * path.length) / samples);
      const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
      const there = originalAt(grid, { x, z }, dx, dz, name);
      seen[0].push(there);
      // On a street with both directions, the left side is the right side of a driver who comes back.
      const back = oneway ? undefined : originalAt(grid, { x, z }, -dx, -dz, name);
      seen[1].push(oneway ? there && { left: there.left } : back && { left: back.right, surface: back.surface });
    }
    const surfaces = seen[0].map((f, k) => f?.surface ?? seen[1][k]?.surface);
    add(surfaces.filter(Boolean).length * 2 >= samples ? 'surfaceKnown' : 'surfaceUnknown');
    const runs = runsOf(surfaces, path.length, SHORTEST.surface);
    const isPlain = (r: (typeof runs)[number]) => !r.value || (r.value.surface === 'asphalt' && !r.value.rough);
    if (!runs.every(isPlain)) {
      file.surface[road.id] = runs.map(({ from, value }) => {
        const { surface, rough } = value ?? { surface: 'asphalt' as const, rough: 0 };
        return [+from.toFixed(1), ROAD_SURFACES.indexOf(surface), ...(rough ? [rough] : [])] as [number, number, number?];
      });
      for (const r of runs) if (!isPlain(r)) add(`metres ${r.value!.surface}${r.value!.rough ? ' bad' : ''}`, r.to - r.from);
    }
    for (const [n, key] of (['right', 'left'] as const).entries()) {
      const sides = seen[n].map((f) => f?.[key]);
      const known = sides.filter(Boolean).length / samples;
      add(known > 0.95 ? 'parkingSidesKnown' : known > 0.05 ? 'parkingSidesPartly' : 'parkingSidesUnknown');
      const list = runsOf(sides, path.length, SHORTEST.parking).filter((r) => r.value).map(({ from, to, value }) => {
        const { kind, orientation, flags } = value!;
        const stands = kind !== 'no' && kind !== 'separate';
        const free = stands ? freeOf(road, n ? -1 : 1, from, to, orientation, hits) : [];
        add(`metres ${kind}${stands ? ' ' + orientation : ''}`, to - from);
        if (stands) add(`metres of room ${orientation}`, free.reduce((sum, m, k) => sum + (k % 2 ? m : -m), 0));
        return [+from.toFixed(1), +to.toFixed(1), PARKING_KINDS.indexOf(kind), ORIENTATIONS.indexOf(orientation), flags, ...free] as [number, number, number, number, number, ...number[]];
      });
      if (list.length) (file.parking[road.id] ??= {})[key] = list;
    }
  }
  return file;
}
