import type { Point } from './geometry';
import { Grid } from './Grid';
import type { Network, Road } from './network';

/** Raised parts of a road, in the order of the file. `table`: a raised crossing; `hump`: long and round; `bump`: short and round. */
export const RAISED = ['table', 'hump', 'bump'] as const;
export type RaisedKind = (typeof RAISED)[number];
/** Kerbs that are lower than usual, in the order of the file */
export const KERBS = ['lowered', 'flush'] as const;
export type KerbKind = (typeof KERBS)[number];

/** The file that tools/importStreetObjects.mjs writes. Places are tenths of a metre along the centre line. */
export interface ReliefFile {
  date: string;
  /** Number of roads in streets.json. For another map, the numbers of the roads would be wrong. */
  roads: number;
  raised: [road: number, along: number, kind: number][];
  /** `sides`: 1 for the right side of the centre line, 2 for the left one, 3 for both */
  kerbs: [road: number, along: number, kind: number, sides: number][];
}

/** Metres of the usual kerb above the road; the pavement behind it is a little higher. */
export const KERB_TOP = 0.12, PAVEMENT_TOP = 0.125;
/** Width of the kerb stones */
export const KERB_WIDE = 0.2;

/** From the middle to the end: metres along the road and the height there. Between them, the surface is straight. */
type Profile = readonly (readonly [along: number, height: number])[];
const round = (high: number, half: number, pieces: number): Profile =>
  Array.from({ length: pieces + 1 }, (_, k) => [(half * k) / pieces, k === pieces ? 0 : (high * (1 + Math.cos((Math.PI * k) / pieces))) / 2]);
/**
 * ESTIMATES. The map says where something is raised, but never how high or long it is. These are usual sizes: 8 cm with ramps
 * of 1:10 for a raised crossing, long enough for a zebra.
 */
export const PROFILES: Record<RaisedKind, Profile> = {
  table: [[0, 0.08], [2.5, 0.08], [3.3, 0]],
  hump: round(0.08, 1.85, 6),
  bump: round(0.05, 0.45, 4),
};
/** ESTIMATES: the height that is left of a kerb, metres along the road with this height, and the slopes beside and behind it. 3 cm is the usual lowered kerb. */
export const DROP = { left: { lowered: 0.03, flush: 0.005 } as Record<KerbKind, number>, half: 1.6, flare: 1, deep: 1.5 };

/** A place on a road with its own directions: `s` along the road and `r` to the right of the centre line */
interface Place extends Point {
  road: Road;
  metres: number;
  sin: number;
  cos: number;
}
export interface Raised extends Place {
  kind: RaisedKind;
  profile: Profile;
}
export interface Kerb extends Place {
  kind: KerbKind;
  side: 1 | -1;
  /** Height of the kerb where people cross */
  left: number;
}

const placeOn = (road: Road, metres: number): Place => {
  const { x, z, heading } = road.path.pose(metres);
  return { road, metres, x, z, sin: Math.sin(heading), cos: Math.cos(heading) };
};
/** Seen from the place: metres along the road and to the right */
export const seenAlong = ({ x, z, sin, cos }: Place, p: Point) => {
  const [dx, dz] = [p.x - x, p.z - z];
  return { s: dx * sin - dz * cos, r: dx * cos + dz * sin };
};

export const lengthOf = ({ profile }: Raised) => profile[profile.length - 1][0];
const heightIn = (profile: Profile, s: number) => {
  const far = Math.abs(s);
  for (let k = 1; k < profile.length; k++) {
    const [[a, high], [b, low]] = [profile[k - 1], profile[k]];
    if (far <= b) return high + ((low - high) * (far - a)) / (b - a);
  }
  return 0;
};
const share = (v: number) => Math.min(1, Math.max(0, v));

/** Where the ground is not flat: raised parts of the road and lowered kerbs. Driving, drawing, traffic and people all ask here. */
export class Relief {
  readonly raised: readonly Raised[];
  readonly kerbs: readonly Kerb[];
  private readonly raisedGrid = new Grid<Raised>(40);
  private readonly kerbGrid = new Grid<Kerb>(40);

  constructor(file: ReliefFile, network: Network) {
    const fits = file.roads === network.roads.length;
    this.raised = fits ? file.raised.map(([road, along, kind]) => ({ ...placeOn(network.roads[road], along / 10), kind: RAISED[kind], profile: PROFILES[RAISED[kind]] })) : [];
    for (const r of this.raised) this.raisedGrid.add(r, [r], 1);
    this.kerbs = fits ? file.kerbs.flatMap(([road, along, kind, sides]) => ([1, -1] as const).filter((side) => sides & (side > 0 ? 1 : 2)).map((side): Kerb => {
      const place = placeOn(network.roads[road], along / 10);
      // Beside a raised crossing, the kerb is not lower than the road.
      const beside = [...this.raisedGrid.near(place, 4)].find((r) => r.road === place.road && Math.abs(r.metres - place.metres) < 2);
      return { ...place, kind: KERBS[kind], side, left: Math.min(KERB_TOP, Math.max(DROP.left[KERBS[kind]], beside ? beside.profile[0][1] : 0)) };
    })) : [];
    for (const k of this.kerbs) this.kerbGrid.add(k, [k], 1);
  }

  /** What is raised within `radius` metres; some of it may be a little farther away. */
  raisedNear(p: Point, radius: number): Set<Raised> {
    return this.raisedGrid.near(p, radius);
  }

  kerbsNear(p: Point, radius: number): Set<Kerb> {
    return this.kerbGrid.near(p, radius);
  }

  /** Metres of the road surface above the usual one */
  roadAt(p: Point) {
    let high = 0;
    for (const r of this.raisedGrid.near(p, 4)) {
      const { s, r: right } = seenAlong(r, p);
      if (Math.abs(right) <= r.road.half + 0.05) high = Math.max(high, heightIn(r.profile, s));
    }
    return high;
  }

  /** From 1 for the usual height of kerb and pavement down to nearly 0 where the kerb is flush with the road */
  kerbShare(p: Point) {
    let left = 1;
    for (const k of this.kerbGrid.near(p, 14)) left = Math.min(left, shareAt(k, p));
    return left;
  }

  /** The height of the ground: `onRoad` says on which side of the kerb the point is. */
  heightAt(p: Point, onRoad: boolean) {
    return onRoad ? this.roadAt(p) : PAVEMENT_TOP * this.kerbShare(p);
  }
}

/** The height of kerb and pavement at a place, as a share of the usual one */
export function shareAt(kerb: Kerb, p: Point) {
  const { s, r } = seenAlong(kerb, p);
  const behind = r * kerb.side - kerb.road.half;
  if (behind < -0.5 || behind > KERB_WIDE + DROP.deep || Math.abs(s) > DROP.half + DROP.flare) return 1;
  const low = share(1 - (Math.abs(s) - DROP.half) / DROP.flare) * share(1 - (behind - KERB_WIDE) / DROP.deep);
  return 1 - low * (1 - kerb.left / KERB_TOP);
}

/** How a car stands on the ground: metres up, and radians with the nose up and with the right side up */
export interface Stand { up: number; pitch: number; roll: number }
export const FLAT: Stand = { up: 0, pitch: 0, roll: 0 };
/** From the heights below the wheels: front left, front right, rear left, rear right */
export function standOn([fl, fr, rl, rr]: readonly number[], long: number, wide: number): Stand {
  return { up: (fl + fr + rl + rr) / 4, pitch: Math.atan((fl + fr - rl - rr) / 2 / long), roll: Math.atan((fr + rr - fl - rl) / 2 / wide) };
}
