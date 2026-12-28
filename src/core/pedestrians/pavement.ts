import { covers, sizeOf } from '../car/geometry';
import { BODY } from './Fall';
import { BAYS, cycleBand, type Link, type Point, type Town } from '../town';

/** Something round that stands on the pavement: a lamp, a tree, a bin */
export type Thing = Point & { radius: number };
/** What the picture has put onto the pavement; without a picture, nothing is known about it. */
export type ThingsNear = (p: Point, radius: number) => Iterable<Thing>;

/** Metres between two looks along the road, and between two lines beside each other */
const STEP = 1;
const LINE = 0.3;
/** From the kerb to the first and the last line where people walk; most like to walk in the middle. */
const FIRST = 0.9;
const LAST = 3.3;
const LIKED = 2.1;
/** Air between a person and everything else */
const AIR = 0.35;
/** Free metres beside the way that matter */
const ROOM = 0.9;
/** Shorter pieces are for nobody, except where they go on around both corners. */
const SHORTEST = { alone: 20, between: 6 };
/** Half the width of a cycle track that is mapped on its own, and of a track for trains */
const HALF_TRACK = { cycle: 0.93, rail: 1.4 };

/** A free way along the pavement on the right side of a link, metre by metre */
export interface Run {
  link: Link;
  points: Point[];
  /** Away from the road, with length 1 */
  outwards: Point[];
  /** Free metres towards the road and away from it */
  inner: number[];
  outer: number[];
  /** Does it reach the junction there? Then one may go on around the corner. */
  isAtStart: boolean;
  isAtEnd: boolean;
}

export const lengthOf = (run: Run) => (run.points.length - 1) * STEP;

/** The place `s` metres along a run and `side` metres outwards of its middle, as far as there is room */
export function placeOnRun({ points, outwards, inner, outer }: Run, s: number, side: number): Point {
  const k = Math.min(points.length - 2, Math.max(0, Math.floor(s)));
  const t = Math.min(1, Math.max(0, s - k));
  const mix = (a: number, b: number) => a + (b - a) * t;
  const out = Math.max(-mix(inner[k], inner[k + 1]), Math.min(mix(outer[k], outer[k + 1]), side));
  return {
    x: mix(points[k].x, points[k + 1].x) + mix(outwards[k].x, outwards[k + 1].x) * out,
    z: mix(points[k].z, points[k + 1].z) + mix(outwards[k].z, outwards[k + 1].z) * out,
  };
}

/** Metres from a point to a piece of a line */
function metresTo(p: Point, a: Point, b: Point) {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

/** Can a person stand here? For single places away from the runs, such as the way around a corner. */
export function isOpen(town: Town, p: Point, things: ThingsNear) {
  if (town.network.onRoad(p)) return false;
  for (const [x, z] of [[0, 0], [AIR, 0], [-AIR, 0], [0, AIR], [0, -AIR]]) if (town.hitsBuilding({ x: p.x + x, z: p.z + z })) return false;
  for (const t of things(p, 2)) if (Math.hypot(t.x - p.x, t.z - p.z) < t.radius + AIR) return false;
  for (const car of town.parkedNear(p, 6)) if (car.up && covers(car, p, AIR)) return false;
  return true;
}

/** Are the houses around this road there? Without them, everything would look free. */
export function isLoaded(town: Town, { path }: Link) {
  if (!town.squares) return true;
  return [0, 0.5, 1].every((share) => {
    const [i, j] = town.squareAt(path.pose(path.length * share));
    return [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => town.loaded.has(`${i + a}_${j + b}`)));
  });
}

/** Do people walk beside this road at all? On fast roads, there is no pavement. */
export const hasPavement = ({ road }: Link) => road.limit <= 60;

/**
 * Finds where one can walk on the right side of a link: a net of places behind the kerb, without all of them where a
 * house, a car, a lamp or a track is, and through it the smoothest way.
 */
export function runsBeside(town: Town, link: Link, things: ThingsNear): Run[] {
  const { path, road, from, to } = link;
  const side = link === road.links[0] ? 1 : -1;
  const start = from.reach;
  const rows = Math.floor((path.length - to.reach - start) / STEP) + 1;
  if (!hasPavement(link) || rows < 3) return [];
  const roadAlong = (s: number) => (side > 0 ? s : path.length - s);
  const bays = town.bayRowsOn(road).filter((row) => row.side === side).map((row) => ({ from: row.from - 1, to: row.to + 1, deep: BAYS[row.orientation].deep }));
  // Behind a row of parked cars, people walk farther away from the road.
  const last = Math.max(LAST, ...bays.map((b) => b.deep + 1.8));
  const lines = Math.round((last - FIRST) / LINE) + 1;
  const poses = Array.from({ length: rows }, (_, k) => path.beside(start + k * STEP, 0));
  const out = poses.map(({ heading }) => ({ x: Math.cos(heading), z: Math.sin(heading) }));
  const placeOf = (k: number, i: number) => {
    const right = road.half + FIRST + i * LINE;
    return { x: poses[k].x + out[k].x * right, z: poses[k].z + out[k].z * right };
  };
  const taken = new Uint8Array(rows * lines);
  /** Also the places around it: between two looks, a corner of a house could stand out. */
  const take = (k: number, i: number, more = 1) => {
    for (let a = Math.max(0, k - more); a <= Math.min(rows - 1, k + more); a++) for (let b = Math.max(0, i - more); b <= Math.min(lines - 1, i + more); b++) taken[a * lines + b] = 1;
  };
  /** Takes the places that `isIn` something, which reaches at most `radius` metres from its ends. */
  const takeAround = (ends: readonly Point[], radius: number, isIn: (p: Point) => boolean) => {
    const along = ends.map((p) => path.project(p).along - start);
    for (let k = Math.max(0, Math.floor(Math.min(...along) - radius)); k <= Math.min(rows - 1, Math.ceil(Math.max(...along) + radius)); k++)
      for (let i = 0; i < lines; i++) if (isIn(placeOf(k, i))) taken[k * lines + i] = 1;
  };

  const band = cycleBand(link);
  for (let k = 0; k < rows; k++) {
    const s = start + k * STEP;
    let wall = lines;
    for (let i = 0; i < lines; i++) {
      const p = placeOf(k, i);
      if (town.hitsBuilding(p)) {
        wall = i;
        // Nobody walks behind a house.
        for (let b = i; b < lines; b++) take(k, b);
        break;
      }
      if (town.network.onRoad(p)) take(k, i);
    }
    const bay = bays.find((b) => roadAlong(s) > b.from && roadAlong(s) < b.to);
    if (bay) for (let i = 0; i < lines && FIRST + i * LINE < bay.deep + AIR; i++) taken[k * lines + i] = 1;
    // A track is only there where the houses leave enough room for it: see render/town/cycleways.ts.
    if (band?.isTrack && s > band.start - 1 && s < band.end + 1 && road.half + FIRST + wall * LINE > band.to + 0.3)
      for (let i = 0; i < lines; i++) if (road.half + FIRST + i * LINE < band.to + AIR) taken[k * lines + i] = 1;
  }
  const middle = path.pose(path.length / 2);
  const reach = path.length / 2 + road.half + last + 2;
  for (const t of things(middle, reach)) {
    // A thin pole may stand between two looks.
    const { along, right } = path.project(t);
    const [a, b] = [path.beside(along - 0.6 * STEP, right), path.beside(along + 0.6 * STEP, right)];
    takeAround([t], t.radius + AIR + STEP, (p) => metresTo(p, a, b) < t.radius + AIR);
  }
  for (const car of town.parkedNear(middle, reach)) if (car.up) takeAround([car], sizeOf(car).length / 2 + 1, (p) => covers(car, p, AIR + 0.2));
  for (const { a, b, kind, separated } of town.details?.lines.near(middle, reach) ?? []) {
    if (separated || metresTo(middle, a, b) > reach) continue;
    const radius = (kind === 'cycle' ? HALF_TRACK.cycle : HALF_TRACK.rail) + BODY;
    // A cycle way beside the road is drawn only from here on: see render/town/mappedWays.ts.
    takeAround([a, b], radius, (p) => metresTo(p, a, b) < radius);
  }
  return waysThrough(taken, rows, lines).flatMap(({ first, line }) => {
    const [isAtStart, isAtEnd] = [first === 0, first + line.length === rows];
    if (line.length - 1 < (isAtStart && isAtEnd ? SHORTEST.between : SHORTEST.alone)) return [];
    const free = (dir: 1 | -1) => {
      const room = line.map((i, n) => {
        let count = 0;
        for (let b = i + dir; b >= 0 && b < lines && count * LINE < ROOM && !taken[(first + n) * lines + b]; b += dir) count++;
        return count * LINE;
      });
      // Whoever walks at the side gets back to the middle in time.
      for (let n = 1; n < room.length; n++) room[n] = Math.min(room[n], room[n - 1] + LINE);
      for (let n = room.length - 2; n >= 0; n--) room[n] = Math.min(room[n], room[n + 1] + LINE);
      return room;
    };
    return [{ link, points: line.map((i, n) => placeOf(first + n, i)), outwards: line.map((_, n) => out[first + n]), inner: free(-1), outer: free(1), isAtStart, isAtEnd }];
  });
}

/** The ways through a net of places that stay closest to the line that people like, at most one line aside for each step */
function waysThrough(taken: Uint8Array, rows: number, lines: number) {
  const costOf = (i: number) => Math.abs(FIRST + i * LINE - LIKED);
  const ways: { first: number; line: number[] }[] = [];
  let first = 0;
  while (first < rows) {
    let cost = Array.from({ length: lines }, (_, i) => (taken[first * lines + i] ? Infinity : costOf(i)));
    if (!cost.some(Number.isFinite)) {
      first++;
      continue;
    }
    const before: number[][] = [];
    let k = first + 1;
    for (; k < rows; k++) {
      const came: number[] = [];
      const next = cost.map((_, i) => {
        let best = Infinity;
        for (const b of [i, i - 1, i + 1]) {
          const c = (cost[b] ?? Infinity) + (b === i ? 0 : 0.6);
          if (c < best) [best, came[i]] = [c, b];
        }
        return taken[k * lines + i] ? Infinity : best + costOf(i);
      });
      if (!next.some(Number.isFinite)) break;
      before.push(came);
      cost = next;
    }
    let i = cost.indexOf(Math.min(...cost));
    const line = [i];
    for (let b = before.length - 1; b >= 0; b--) line.unshift((i = before[b][i]));
    ways.push({ first, line });
    first = k;
  }
  return ways;
}

