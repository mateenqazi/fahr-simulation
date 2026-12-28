import type { Link, Node, Road } from './network';

/** The order of these lists is the same in the file; asphalt is the usual case and not in it. */
export const ROAD_SURFACES = ['asphalt', 'sett', 'cobble', 'paving', 'concrete', 'loose'] as const;
/** `sett` is Kleinpflaster of cut stones, `cobble` round old stones, `paving` slabs or blocks of concrete, `loose` gravel or earth. */
export type RoadSurface = (typeof ROAD_SURFACES)[number];
/** `separate`: the map draws the places elsewhere, so only their existence is known. */
export const PARKING_KINDS = ['no', 'lane', 'street_side', 'on_kerb', 'half_on_kerb', 'separate'] as const;
export type ParkingKind = (typeof PARKING_KINDS)[number];
export const ORIENTATIONS = ['parallel', 'diagonal', 'perpendicular'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];
/** `RESERVED` is only for loading, charging and the like; `GUESSED`: the map does not say how the cars stand. */
export const PARKING_FLAGS = { NO_PARKING: 1, NO_STOPPING: 2, FEE: 4, PRIVATE: 8, RESERVED: 16, GUESSED: 32 } as const;

/** From this many metres on, this surface; the second number is 1 for bad and 2 for very bad smoothness. */
type SurfaceEntry = [from: number, surface: number, rough?: number];
/** From, to, kind, orientation, flags, and then pairs of metres between which no building stands in the places behind the kerb */
type ParkingEntry = [from: number, to: number, kind: number, orientation: number, flags: number, ...free: number[]];

/** The file that tools/importRoadTags.mjs writes. All metres are along the centre line; right and left are seen from its start. */
export interface RoadTagFile {
  date: string;
  /** Number of roads in streets.json. For another map, the numbers of the roads would be wrong. */
  roads: number;
  count: Record<string, number>;
  surface: Record<string, SurfaceEntry[]>;
  parking: Record<string, { right?: ParkingEntry[]; left?: ParkingEntry[] }>;
}

export interface SurfaceSection {
  from: number;
  to: number;
  surface: RoadSurface;
  rough: 0 | 1 | 2;
}

export interface ParkingSection {
  from: number;
  to: number;
  kind: ParkingKind;
  orientation: Orientation;
  flags: number;
  free: [number, number][];
}

/**
 * Places by the rules for streets in towns: metres from the kerb to their back, and metres along the kerb for each one.
 * Nobody has mapped the angle of diagonal places, so all have the usual 60 degrees.
 */
export const BAYS: Record<Orientation, { deep: number; long: number; angle: number }> = {
  parallel: { deep: 2.1, long: 6, angle: 0 },
  diagonal: { deep: 5.2, long: 2.9, angle: Math.PI / 3 },
  perpendicular: { deep: 5, long: 2.5, angle: Math.PI / 2 },
};

/** Does somebody park here at all? */
export const isAllowedToPark = ({ kind, flags }: ParkingSection) =>
  kind !== 'no' && kind !== 'separate' && !(flags & (PARKING_FLAGS.NO_PARKING | PARKING_FLAGS.NO_STOPPING | PARKING_FLAGS.RESERVED));

/** On rough stones, people drive a little slower. */
const paces = new WeakMap<Road, number>();
/** The share of its usual speed that the traffic drives on this road */
export const paceOn = (road: Road) => paces.get(road) ?? 1;

const ASPHALT: readonly SurfaceSection[] = [];
const UNKNOWN: readonly ParkingSection[] = [];

/** What OpenStreetMap says about the surface and the parking of each road. What it does not say is not here. */
export class RoadTags {
  private readonly surfaces = new Map<number, SurfaceSection[]>();
  private readonly parking = new Map<number, [right: ParkingSection[], left: ParkingSection[]]>();

  private readonly nodes = new Map<Node, SurfaceSection | null>();

  constructor(file: RoadTagFile, roads: readonly Road[] = []) {
    for (const [id, list] of Object.entries(file.surface))
      this.surfaces.set(Number(id), list.map(([from, surface, rough = 0], k) => ({ from, to: list[k + 1]?.[0] ?? Infinity, surface: ROAD_SURFACES[surface], rough: rough as 0 | 1 | 2 })));
    const read = (list: ParkingEntry[] = []) => list.map(([from, to, kind, orientation, flags, ...free]): ParkingSection => ({
      from, to, kind: PARKING_KINDS[kind], orientation: ORIENTATIONS[orientation], flags,
      free: Array.from({ length: free.length / 2 }, (_, k) => [free[2 * k], free[2 * k + 1]]),
    }));
    for (const [id, { right, left }] of Object.entries(file.parking)) this.parking.set(Number(id), [read(right), read(left)]);
    for (const road of roads) {
      const { length } = road.path;
      const rough = this.surfacesOf(road).filter((s) => s.surface === 'sett' || s.surface === 'cobble').reduce((sum, s) => sum + (Math.min(s.to, length) - s.from) * (s.rough || s.surface === 'cobble' ? 1 : 0.6), 0) / length;
      if (rough > 0.3) paces.set(road, 1 - 0.2 * rough);
    }
  }

  /** Sections of a road with their surface; an empty list is asphalt, or unknown and drawn as asphalt. */
  surfacesOf(road: Road): readonly SurfaceSection[] {
    return this.surfaces.get(road.id) ?? ASPHALT;
  }

  surfaceAt(road: Road, along: number): SurfaceSection | undefined {
    const list = this.surfaces.get(road.id);
    // A junction belongs to the last metres of its roads.
    return list?.find((s, k) => (along >= s.from || !k) && along < s.to);
  }

  /** A junction has the surface of its roads only where more than half of them have the same one. Otherwise it is asphalt. */
  surfaceOfNode(node: Node): SurfaceSection | undefined {
    let found = this.nodes.get(node);
    if (found === undefined) {
      const ends = node.arms.map(({ out: { road } }) => this.surfaceAt(road, road.links[0].from === node ? 0 : road.path.length));
      const same = (end: SurfaceSection | undefined) => ends.filter((e) => e?.surface === end?.surface).length;
      found = ends.find((end) => end && end.surface !== 'asphalt' && same(end) * 2 > ends.length) ?? null;
      this.nodes.set(node, found);
    }
    return found ?? undefined;
  }

  /** The known parking on one side: 1 is the right one, -1 the left one, seen from the start of the centre line */
  parkingOf(road: Road, side: number): readonly ParkingSection[] {
    return this.parking.get(road.id)?.[side > 0 ? 0 : 1] ?? UNKNOWN;
  }

  /** The flags of the right kerb for a driver, `along` metres after the start of the link; 0 where nobody has mapped it */
  flagsAt({ road, path }: Link, along: number) {
    return (path === road.links[0].path ? this.parkingAt(road, 1, along) : this.parkingAt(road, -1, path.length - along))?.flags ?? 0;
  }

  parkingAt(road: Road, side: number, along: number): ParkingSection | undefined {
    return this.parkingOf(road, side).find((s) => along >= s.from && along <= s.to);
  }
}
