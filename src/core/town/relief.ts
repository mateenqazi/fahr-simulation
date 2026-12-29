import type { Point } from './geometry';
import { Grid } from './Grid';
import type { Arm, Network, Node, Road } from './network';

/** Raised parts of a road, in the order of the file. `table`: a raised crossing; `hump`: long and round; `bump`: short and round. */
export const RAISED = ['table', 'hump', 'bump'] as const;
export type RaisedKind = (typeof RAISED)[number];
/** Kerbs that are lower than usual, in the order of the file */
export const KERBS = ['lowered', 'flush'] as const;
export type KerbKind = (typeof KERBS)[number];

/** The file that tools/importStreetObjects.mjs writes. `along` is in tenths of a metre along the centre line. */
export interface ReliefFile {
  date: string;
  /** Number of roads in streets.json. For another map, the numbers of the roads would be wrong. */
  roads: number;
  /** With a fourth number, a longer part of the street is raised: tenths of a metre from its middle to its end */
  raised: [road: number, along: number, kind: number, half?: number][];
  /** Numbers of the junctions that are raised as a whole */
  junctions?: number[];
  /** One entry for each side: a place on the edge of the road in centimetres, and the direction of the kerb in thousandths of a radian, with the pavement on its right. So a kerb around a corner fits, too. */
  kerbs: [x: number, z: number, heading: number, kind: number][];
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
/** The ramp of a raised crossing, a raised street or a raised junction */
export const RAMP = { high: 0.08, long: 0.8 };
const longTable = (half: number): Profile => [[0, RAMP.high], [half - RAMP.long, RAMP.high], [half, 0]];
/** ESTIMATES: the height that is left of a kerb, metres along the road with this height, and the slopes beside and behind it. 3 cm is the usual lowered kerb. */
export const DROP = { left: { lowered: 0.03, flush: 0.005 } as Record<KerbKind, number>, half: 1.6, flare: 1, deep: 1.5 };

/** A place with its own directions: `s` ahead and `r` to the right */
interface Place extends Point {
  sin: number;
  cos: number;
}
/** Its middle is on the centre line; ahead is along the road. */
export interface Raised extends Place {
  road: Road;
  metres: number;
  kind: RaisedKind;
  profile: Profile;
}
/** It lies on the edge of the road; ahead is along the kerb, and the pavement is on the right. */
export interface Kerb extends Place {
  kind: KerbKind;
  /** Height of the kerb where people cross */
  left: number;
}

const placeAt = ({ x, z, heading }: Point & { heading: number }): Place => ({ x, z, sin: Math.sin(heading), cos: Math.cos(heading) });
/** Seen from the place: metres ahead and to the right */
export const seenAlong = ({ x, z, sin, cos }: Place, p: Point) => {
  const [dx, dz] = [p.x - x, p.z - z];
  return { s: dx * sin - dz * cos, r: dx * cos + dz * sin };
};

/** A junction that is raised up to the ends of its corners, with a ramp in each street */
export interface RaisedJunction extends Point {
  node: Node;
  arms: (Place & { half: number })[];
}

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
  readonly junctions: readonly RaisedJunction[];
  readonly kerbs: readonly Kerb[];
  private readonly raisedGrid = new Grid<Raised>(40);
  private readonly junctionGrid = new Grid<RaisedJunction>(40);
  private readonly kerbGrid = new Grid<Kerb>(40);

  constructor(file: ReliefFile, private readonly network: Network) {
    const fits = file.roads === network.roads.length;
    this.raised = fits ? file.raised.map(([road, along, kind, half]) => ({ ...placeAt(network.roads[road].path.pose(along / 10)), road: network.roads[road], metres: along / 10, kind: RAISED[kind], profile: half ? longTable(half / 10) : PROFILES[RAISED[kind]] })) : [];
    for (const r of this.raised) this.raisedGrid.add(r, [r], lengthOf(r));
    const armOf = (node: Node, { out: { path, road } }: Arm) => ({ ...placeAt(path.pose(node.reach)), half: road.half });
    this.junctions = fits ? (file.junctions ?? []).map((id) => network.nodes[id]).map((node) => ({ x: node.x, z: node.z, node, arms: node.arms.map((arm) => armOf(node, arm)) })) : [];
    for (const j of this.junctions) this.junctionGrid.add(j, [j], j.node.reach + 4);
    this.kerbs = fits ? file.kerbs.map(([x, z, heading, kind]): Kerb => {
      const place = placeAt({ x: x / 100, z: z / 100, heading: heading / 1000 });
      // Beside a raised crossing, the kerb is not lower than the road: 30 cm in front of the stones counts.
      const road = this.roadAt({ x: place.x - place.cos * 0.3, z: place.z - place.sin * 0.3 });
      return { ...place, kind: KERBS[kind], left: Math.min(KERB_TOP, Math.max(DROP.left[KERBS[kind]], road)) };
    }) : [];
    for (const k of this.kerbs) this.kerbGrid.add(k, [k], 1);
  }

  /** What is raised within `radius` metres; some of it may be a little farther away. */
  raisedNear(p: Point, radius: number): Set<Raised> {
    return this.raisedGrid.near(p, radius);
  }

  junctionsNear(p: Point, radius: number): Set<RaisedJunction> {
    return this.junctionGrid.near(p, radius);
  }

  /** Is the road raised somewhere near? A quick answer for most places in the city */
  isRaisedNear(p: Point, radius: number) {
    return this.raisedGrid.near(p, radius).size > 0 || this.junctionGrid.near(p, radius).size > 0;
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
    for (const { node, arms } of this.junctionGrid.near(p, 1)) {
      if (this.network.junctionAt(p) === node) return RAMP.high;
      for (const arm of arms) {
        const { s, r: right } = seenAlong(arm, p);
        if (Math.abs(right) <= arm.half + 0.05 && s > -0.5 && s < RAMP.long) high = Math.max(high, RAMP.high * Math.min(1, 1 - s / RAMP.long));
      }
    }
    return high;
  }

  /** From 1 for the usual height of kerb and pavement down to nearly 0 where the kerb is flush with the road */
  kerbShare(p: Point) {
    let left = 1;
    for (const k of this.kerbGrid.near(p, 4)) left = Math.min(left, shareAt(k, p));
    return left;
  }

  /** Metres by which something that stands or lies there goes up, or down at a lowered kerb */
  lift(p: Point) {
    return this.network.onRoad(p) ? this.roadAt(p) : -PAVEMENT_TOP * (1 - this.kerbShare(p));
  }

  /** The height of the ground: `onRoad` says on which side of the kerb the point is. */
  heightAt(p: Point, onRoad: boolean) {
    return onRoad ? this.roadAt(p) : PAVEMENT_TOP * this.kerbShare(p);
  }
}

/** The height of kerb and pavement at a place, as a share of the usual one */
export function shareAt(kerb: Kerb, p: Point) {
  const { s, r: behind } = seenAlong(kerb, p);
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
