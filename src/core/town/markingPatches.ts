import { Path, type Point } from './geometry';
import type { NodeDefinition, RoadDefinition } from './network';
import type { Turn } from './network';
import file from './markingPatches.json';

/** The parts of the street file that a correction may change */
export interface MarkedStreets {
  junctions: NodeDefinition[];
  roads: RoadDefinition[];
  crossings: { road: number; along: number }[];
}

/** Who has seen it, where and when. Without all of it, nobody can check a correction later. */
export interface PatchSource {
  /** What was looked at, with its licence */
  source: string;
  /** Day of the picture or the visit, YYYY-MM-DD */
  sourceDate: string;
  reviewer: string;
  note: string;
}

/**
 * One correction of what is painted on a street. It is tied to the place and not to numbers in the map file, because these change with each import.
 * `was` is what the map said when somebody looked: when the map says something else now, the correction is stale.
 */
export type MarkingPatch = PatchSource & { id: string; street: string; at: Point } & (
  /** Arrows of the lanes before a junction, from right to left as in the map file; `heading` is the direction of travel in radians. null: no arrows */
  | { kind: 'arrows'; heading: number; was: Turn[][] | null; now: Turn[][] | null }
  /** A zebra crossing that is there or not */
  | { kind: 'zebra'; was: boolean; now: boolean }
  /** The line between the two directions */
  | { kind: 'centreLine'; was: boolean; now: boolean }
);
export interface MarkingPatchFile { version: number; corrections: MarkingPatch[] }

export const PATCH_VERSION = 1;
export const markingPatches = file as unknown as MarkingPatchFile;

/** Metres between the place of a correction and its street or junction. Farther away, the street has moved. */
const NEAR = { road: 6, node: 40, zebra: 8 };
/** The second street has to be this much farther away, or the place is not clear. */
const CLEAR = 4;
const TURNED = 0.5;

const wayOf = (streets: MarkedStreets, road: RoadDefinition) => new Path([streets.junctions[road.from], ...(road.via ?? []), streets.junctions[road.to]].map(({ x, z }) => ({ x, z })));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The one road with this name at this place, or the reason why there is none */
function roadAt(streets: MarkedStreets, { street, at }: MarkingPatch, most: number): { id: number; way: Path; along: number } | string {
  const found = streets.roads.flatMap((road, id) => {
    if (road.name !== street) return [];
    const way = wayOf(streets, road);
    const { far, along } = way.project(at);
    return far <= most + CLEAR ? [{ id, way, along, far }] : [];
  }).sort((a, b) => a.far - b.far);
  if (!found.length || found[0].far > most) return `${street} is not at this place any more`;
  if (found[1] && found[1].far - found[0].far < CLEAR) return 'two roads are equally near';
  return found[0];
}

/** Changes a copy of the streets. Gives the reason when the correction does not fit to this map. */
function apply(streets: MarkedStreets, patch: MarkingPatch): string | null {
  if (patch.kind === 'arrows') {
    const arrivals = streets.roads.flatMap((road, id) => {
      if (road.name !== patch.street) return [];
      const way = wayOf(streets, road);
      return [[road.to, road.from, way.pose(way.length).heading], [road.from, road.to, way.pose(0).heading + Math.PI]].flatMap(([node, before, heading], back) => {
        const { x, z } = streets.junctions[node];
        const turned = Math.abs(Math.atan2(Math.sin(heading - patch.heading), Math.cos(heading - patch.heading)));
        const isAllowed = !back || !road.oneway;
        return isAllowed && turned < TURNED && Math.hypot(x - patch.at.x, z - patch.at.z) < NEAR.node && way.project(patch.at).far <= NEAR.road ? [{ id, node, before }] : [];
      });
    });
    if (arrivals.length !== 1) return arrivals.length ? 'more than one approach fits' : `no approach of ${patch.street} is at this place any more`;
    // The map file names an approach by the junction before it.
    const [{ id, node, before }] = arrivals;
    const { turnLanes = {} } = streets.junctions[node];
    if (!same(turnLanes[before] ?? null, patch.was)) return 'the map has other arrows now';
    if (patch.now && patch.now.length !== (streets.roads[id].lanes ?? 1)) return 'the number of lanes does not fit';
    const { [before]: _old, ...others } = turnLanes;
    streets.junctions[node] = { ...streets.junctions[node], turnLanes: patch.now ? { ...others, [before]: patch.now } : others };
    return null;
  }
  const road = roadAt(streets, patch, NEAR.road);
  if (typeof road === 'string') return road;
  if (patch.kind === 'centreLine') {
    if (!streets.roads[road.id].plain !== patch.was) return 'the map has another centre line now';
    streets.roads[road.id] = { ...streets.roads[road.id], plain: !patch.now };
    return null;
  }
  const there = streets.crossings.findIndex((c) => c.road === road.id && Math.abs(c.along - road.along) < NEAR.zebra);
  if (there >= 0 !== patch.was) return patch.was ? 'the map has no crossing here any more' : 'the map has this crossing now';
  if (there >= 0 && !patch.now) streets.crossings.splice(there, 1);
  if (there < 0 && patch.now) streets.crossings.push({ road: road.id, along: Math.round(road.along * 10) / 10 });
  return null;
}

/** What is missing in a correction itself */
export function flawsOf(patch: MarkingPatch): string[] {
  const flaws = (['id', 'street', 'source', 'reviewer', 'note'] as const).filter((key) => !patch[key]?.trim()).map((key) => `${key} is missing`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(patch.sourceDate ?? '') || Number.isNaN(Date.parse(patch.sourceDate))) flaws.push('sourceDate is no day');
  if (same(patch.was, patch.now)) flaws.push('it changes nothing');
  return flaws;
}

/**
 * The streets with all corrections that still fit. A stale one is left out and named in `stale`: it never moves to another street.
 * The game goes on without it, but the test of the map fails.
 */
export function withMarkingPatches<T extends MarkedStreets>(streets: T, { version, corrections }: MarkingPatchFile = markingPatches): { streets: T; stale: { id: string; why: string }[] } {
  if (version !== PATCH_VERSION) return { streets, stale: corrections.map(({ id }) => ({ id, why: `version ${version} is not known` })) };
  if (!corrections.length) return { streets, stale: [] };
  const copy = { ...streets, junctions: [...streets.junctions], roads: [...streets.roads], crossings: [...streets.crossings] };
  const seen = new Set<string>();
  const stale = corrections.flatMap((patch) => {
    const [flaw] = seen.has(patch.id) ? ['the id is used twice'] : flawsOf(patch);
    seen.add(patch.id);
    const why = flaw ?? apply(copy, patch);
    return why ? [{ id: patch.id, why }] : [];
  });
  return { streets: copy, stale };
}
