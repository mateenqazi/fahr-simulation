import { shareRoad, type CycleDefinition } from './cycleways';
import { Grid } from './Grid';
import { limitAcross } from './limits';
import { angleBetween, insideConvex, Path, smooth, type Point } from './geometry';
import { mouthOf, roundOf, type Round } from './roundabout';

/** Half the width of a normal road; each direction has one lane. */
export const HALF_ROAD = 4;
export const LANE = HALF_ROAD / 2;
/** Up to this change of direction in radians, a road goes on in the next one. */
const GOES_ON = 0.8;
/** Metres on which a large street becomes a normal one */
const TAPER = 12;
/** Width of a lane on large streets */
export const WIDE_LANE = 3.5;
/** Half the width of a large street with two lanes for each direction */
export const HALF_AVENUE = 2 * WIDE_LANE;
/** Radius of the kerb at the corners of junctions */
export const CORNER = 5;

export type Control = 'light' | 'stop' | 'yield' | 'priority' | 'right' | 'bend';
export type Turn = 'straight' | 'right' | 'left';

/** A junction, or a bend where only two roads meet. */
export interface NodeDefinition extends Point {
  /** `right` means right before left. */
  control: 'light' | 'signs' | 'right';
  /** For `signs`: the neighbours whose roads have priority. The others get a stop sign, or with `yield` a give-way sign. */
  priority?: readonly number[];
  minor?: 'stop' | 'yield';
  /** Neighbours with individual STOP signs, even when other side roads only give way. */
  stops?: readonly number[];
  /** Incoming neighbour to permitted turns, starting with the driver's rightmost lane. */
  turnLanes?: Record<number, Turn[][]>;
  /** For `light`: neighbours whose phase comes first, and the shift of the lights, in seconds of a cycle of 24. signals.ts finds out who can drive together. */
  first?: readonly number[];
  shift?: number;
  /** A real roundabout: metres from its middle to the middle of the lane around the island. It needs three roads or more. */
  round?: { radius: number };
  /** Any number; it chooses the kind of trees. */
  style?: number;
}

/** From this many metres after the start of a direction, this limit in km/h counts; with 1, it is the limit of a zone (Zeichen 274.1). */
export type LimitSection = [metres: number, limit: number, zone?: 1];

/** A road between two nodes, given by their numbers. The points in `via` bend it like magnets. */
export interface RoadDefinition {
  from: number;
  to: number;
  via?: readonly Point[];
  /** The name of the street */
  name?: string;
  /** Cars may only drive from `from` to `to`. */
  oneway?: boolean;
  /** Lanes for each direction; 1 is normal. */
  lanes?: 1 | 2;
  /** Directions that lead only to a dead end. The traffic does not go there. A street that is closed in both directions gets a barrier. */
  closed?: 'forth' | 'back' | 'both';
  /** No centre line, as usual in 30 zones */
  plain?: boolean;
  /** Cycle lanes and tracks, where the map knows them */
  cycle?: CycleDefinition;
  /** km/h; where it changes on the way, the one on most metres */
  limit: number;
  /** The limit belongs to a real zone. */
  zone?: boolean;
  /** Only for roads whose limit changes on the way or is not the same in both directions: forth and back */
  limits?: readonly [readonly LimitSection[], readonly LimitSection[]];
}

/** Everything that matters to a driver who reaches a junction. */
export interface Arrival {
  node: Node;
  /** Direction of travel at the junction */
  heading: number;
  control: Control;
  turnLanes?: readonly (readonly Turn[])[];
  /** The shift of the map, and whether the phase of this approach comes first; signals.ts makes the program from it. Null without a light. */
  light: { shift: number; first: boolean } | null;
  /** 1 or 2 where two streets cross on a bridge; see levels.ts */
  level?: 1 | 2;
  separated?: boolean;
}

export interface Road {
  id: number;
  name: string;
  limit: number;
  oneway: boolean;
  plain: boolean;
  closed: boolean;
  /** Half the width, from the centre line to the kerb */
  half: number;
  cycle?: CycleDefinition;
  /** Metres that the cycle lanes on the road take at the kerb, right and left; 0 without one, or where there is no room */
  cycleWidths: readonly number[];
  /** The centre line */
  path: Path;
  /** Both directions: along the centre line and back */
  links: [Link, Link];
}

/** One direction of a road. */
export interface Link {
  id: number;
  road: Road;
  from: Node;
  to: Node;
  /** The centre line in this direction */
  path: Path;
  /** Nobody drives here: the wrong direction of a one-way street, a closed street, or the way into a dead end */
  closed: boolean;
  /** Allowed, but one has to turn around */
  isDeadEnd: boolean;
  /** Exits prohibited specifically for traffic arriving from this direction. */
  forbidden?: Set<Link>;
  /** The speed limits on the way; the first one begins at 0. */
  limits: readonly LimitSection[];
  /** Metres from the centre line to the middle of each lane, beginning with the right one */
  lanes: readonly number[];
  arrival: Arrival;
}

/** May a driver go this way? The other cars do not use the ways into dead ends, but they are allowed: lights, signs and lines belong there. */
export const isAllowed = ({ closed, isDeadEnd }: Link) => !closed || isDeadEnd;

/** A road seen from one of its nodes. */
export interface Arm {
  /** The direction away from the node */
  heading: number;
  out: Link;
  in: Link;
}

/** The kerb between two neighbouring arms. */
export interface Corner {
  /** The piece of ground between the two kerb lines that belongs to the junction */
  shape: Point[];
  /** Part of the pavement inside of `shape`; null at the outside of a bend */
  round: (Point & { radius: number }) | null;
}

export interface Node extends Point {
  id: number;
  /** Clockwise, beginning in the north */
  arms: Arm[];
  /** The junction reaches this far along each arm. */
  reach: number;
  corners: Corner[];
  /** The ring of a roundabout; null for all other junctions */
  round: Round | null;
  style: number;
}

const FULL = Math.PI * 2;
const vector = (heading: number): Point => ({ x: Math.sin(heading), z: -Math.cos(heading) });
/** A place seen from a node, in the direction of an arm and to its right */
const from = (node: Point, heading: number, along: number, right: number): Point => {
  const d = vector(heading);
  return { x: node.x + d.x * along - d.z * right, z: node.z + d.z * along + d.x * right };
};
/**
 * Where the kerbs of two neighbouring roads meet: metres along each of them, for lines `a` and `b` metres beside their centre
 * lines and a round corner. With `step`, the roads go on in each other; a wide one becomes narrow on the first metres of
 * the other one.
 */
export function cornerOf(angle: number, a: number, b: number, radius: number): { step: boolean; trims: [number, number] } {
  const off = Math.abs(angle - Math.PI);
  if (a !== b && off < GOES_ON) return { step: true, trims: a > b ? [0, TAPER] : [TAPER, 0] };
  const [p, q] = [a + radius, b + radius];
  if (a === b) return { step: off < 0.01, trims: [p / Math.tan(angle / 2), p / Math.tan(angle / 2)] };
  return { step: false, trims: [(q + p * Math.cos(angle)) / Math.sin(angle), (p + q * Math.cos(angle)) / Math.sin(angle)] };
}

const exact = (v: number) => Math.round(v * 1e6) / 1e6;

export function turnBetween(arriving: number, leaving: number): Turn | 'back' {
  const change = angleBetween(arriving, leaving);
  if (Math.abs(change) < Math.PI / 4) return 'straight';
  if (Math.abs(change) > (Math.PI * 5) / 6) return 'back';
  return change > 0 ? 'right' : 'left';
}

/** Roads and junctions of any shape, and the answers to where something is. */
export class Network {
  readonly nodes: Node[];
  readonly roads: Road[];
  readonly links: Link[];
  private readonly cells = new Map<number, { roads: Road[]; nodes: Node[] }>();
  private readonly roadGrid = new Grid<Road>();
  private readonly nodeGrid = new Grid<Node>(100);

  constructor(nodes: readonly NodeDefinition[], roads: readonly RoadDefinition[], restrictions: readonly [number, number][] = []) {
    this.nodes = nodes.map((n, id) => ({ id, x: n.x, z: n.z, arms: [], reach: 0, corners: [], round: null, style: n.style ?? id }));
    this.roads = roads.map((r, id) => this.makeRoad(id, r));
    this.links = this.roads.flatMap((r) => r.links);
    for (const [from, to] of restrictions) {
      const incoming = this.links[from], outgoing = this.links[to];
      if (!incoming || !outgoing || incoming.to !== outgoing.from) throw new Error('Invalid turn restriction');
      (incoming.forbidden ??= new Set()).add(outgoing);
    }
    for (const node of this.nodes) this.finish(node, nodes[node.id]);
    this.roads.forEach((road, id) => checkLength(road, !!roads[id].via?.length));
    for (const road of this.roads) this.roadGrid.add(road, road.path.points);
    for (const node of this.nodes) this.nodeGrid.add(node, [node]);
  }

  private makeRoad(id: number, r: RoadDefinition): Road {
    const [a, b] = [this.nodes[r.from], this.nodes[r.to]];
    const path = new Path(smooth([{ x: a.x, z: a.z }, ...(r.via ?? []), { x: b.x, z: b.z }]));
    const road = { id, name: r.name ?? '', limit: r.limit, oneway: !!r.oneway, plain: !!r.plain, closed: r.closed === 'both', path, cycle: r.cycle } as Road;
    // Two lanes of a one-way street have room on a road of normal width, but then nobody can park there.
    const isWide = r.lanes === 2;
    road.half = isWide && !r.oneway ? HALF_AVENUE : HALF_ROAD;
    // Beside a cycle lane, the cars drive a little nearer to the middle.
    const { widths, lanes } = shareRoad(road.half, isWide ? 2 : 1, road.oneway, r.cycle);
    road.cycleWidths = widths;
    const link = (n: 0 | 1, start: Node, end: Node, line: Path) =>
      ({ id: id * 2 + n, road, from: start, to: end, path: line, closed: r.closed === 'both' || r.closed === (n ? 'back' : 'forth') || (road.oneway && n === 1), isDeadEnd: r.closed !== 'both' && !road.oneway && r.closed === (n ? 'back' : 'forth'), lanes: lanes[n], limits: r.limits?.[n] ?? [r.zone ? [0, r.limit, 1] : [0, r.limit]] }) as unknown as Link;
    road.links = [link(0, a, b, path), link(1, b, a, path.reversed())];
    a.arms.push({ heading: 0, out: road.links[0], in: road.links[1] });
    b.arms.push({ heading: 0, out: road.links[1], in: road.links[0] });
    return road;
  }

  /** Sorts the arms, finds the corners, and gives each arriving road its rule. */
  private finish(node: Node, definition: NodeDefinition) {
    for (const arm of node.arms) arm.heading = (arm.out.path.pose(0).heading + FULL) % FULL;
    node.arms.sort((a, b) => a.heading - b.heading);
    const { arms } = node;
    if (definition.round && arms.length > 2) node.round = roundOf(definition.round.radius);
    if (node.round) this.finishRound(node, node.round);
    else arms.forEach((arm, k) => {
      const next = arms[(k + 1) % arms.length];
      const angle = (next.heading - arm.heading + FULL) % FULL || FULL;
      if (arms.length < 2) return;
      const [a, b] = [arm.out.road.half, next.out.road.half];
      const { step, trims } = cornerOf(angle, a, b, 0);
      if (step) {
        if (a !== b) {
          const [first, second] = trims;
          node.reach = Math.max(node.reach, TAPER);
          node.corners.push({
            shape: [from(node, arm.heading, first, 0), from(node, arm.heading, first, a), from(node, next.heading, second, -b), from(node, next.heading, second, 0)], round: null,
          });
        }
        // On the outside of a slight bend, there is a small gap to fill.
        if (angle > Math.PI + 1e-6) node.corners.push({ shape: [{ x: node.x, z: node.z }, from(node, arm.heading, 0, a), from(node, next.heading, 0, -b)], round: null });
        return;
      }
      const tip = from(node, arm.heading, trims[0], a);
      if (angle > Math.PI) {
        node.corners.push({ shape: [{ x: node.x, z: node.z }, from(node, arm.heading, 0, a), tip, from(node, next.heading, 0, -b)], round: null });
        return;
      }
      const [first, second] = cornerOf(angle, a, b, CORNER).trims.map(exact);
      node.reach = Math.max(node.reach, first, second);
      const middle = from(node, arm.heading, first, a + CORNER);
      node.corners.push({
        shape: [tip, from(node, arm.heading, first, a), middle, from(node, next.heading, second, -b)],
        round: { ...middle, radius: CORNER },
      });
    });
    node.reach = Math.max(node.reach, HALF_ROAD);

    for (const { in: link } of arms) {
      const neighbour = link.from.id;
      const control = (): Control => {
        if (arms.length <= 2) return 'bend';
        // Who comes into a roundabout always gives way.
        if (node.round) return 'yield';
        if (definition.control !== 'signs') return definition.control;
        if (definition.stops?.includes(neighbour)) return 'stop';
        return definition.priority?.includes(neighbour) ? 'priority' : definition.minor ?? 'stop';
      };
      link.arrival = {
        node,
        heading: link.path.pose(link.path.length).heading,
        control: control(),
        turnLanes: node.round ? undefined : definition.turnLanes?.[neighbour],
        light: control() === 'light' ? { shift: definition.shift ?? 0, first: !!definition.first?.includes(neighbour) } : null,
      };
    }
  }

  /** The corners of a roundabout: each kerb goes over into the outer circle. */
  private finishRound(node: Node, { outer }: Round) {
    const { arms } = node;
    arms.forEach((arm, k) => {
      const next = arms[(k + 1) % arms.length];
      const angle = (next.heading - arm.heading + FULL) % FULL || FULL;
      const [a, b] = [arm.out.road.half, next.out.road.half];
      const [first, second] = [mouthOf(outer, a, CORNER), mouthOf(outer, b, CORNER)];
      if (angle < first.angle + second.angle) {
        // The two roads meet before they reach the circle.
        const [tip] = cornerOf(angle, a, b, 0).trims;
        const trims = cornerOf(angle, a, b, CORNER).trims.map(exact);
        node.reach = Math.max(node.reach, ...trims);
        const middle = from(node, arm.heading, trims[0], a + CORNER);
        node.corners.push({
          shape: [from(node, arm.heading, tip, a), from(node, arm.heading, trims[0], a), middle, from(node, next.heading, trims[1], -b)],
          round: { ...middle, radius: CORNER },
        });
        return;
      }
      for (const [{ heading }, half, mouth, side] of [[arm, a, first, 1], [next, b, second, -1]] as const) {
        node.reach = Math.max(node.reach, exact(mouth.along));
        const middle = from(node, heading, mouth.along, side * (half + CORNER));
        node.corners.push({
          shape: [from(node, heading, Math.sqrt(outer ** 2 - half ** 2), side * half), from(node, heading, mouth.along, side * half), middle, from(node, heading + side * mouth.angle, outer, 0)],
          round: { ...middle, radius: CORNER },
        });
      }
    });
  }

  /** The roads near a point. The town is divided into squares, so that not every road has to be asked. */
  private near(p: Point): { roads: Road[]; nodes: Node[] } {
    const [i, j] = [Math.floor(p.x / 20), Math.floor(p.z / 20)];
    const key = i * 100000 + j;
    let list = this.cells.get(key);
    if (!list) {
      const middle = { x: i * 20 + 10, z: j * 20 + 10 };
      const byNumber = (a: { id: number }, b: { id: number }) => a.id - b.id;
      const roads = [...this.roadGrid.near(middle, 32)].filter((r) => distanceTo(r, middle) < 32).sort(byNumber);
      const nodes = [...this.nodeGrid.near(middle, 90)].filter((n) => Math.hypot(n.x - middle.x, n.z - middle.z) < n.reach * 1.6 + 25).sort(byNumber);
      list = { roads, nodes };
      this.cells.set(key, list);
    }
    return list;
  }

  /** The roads of which a part is closer than about `radius` metres */
  roadsNear(p: Point, radius: number): Set<Road> {
    return this.roadGrid.near(p, radius);
  }

  nodesNear(p: Point, radius: number): Set<Node> {
    return this.nodeGrid.near(p, radius);
  }

  /** The junction whose edge is nearest. A large junction may begin closer to the middle of the one before than to its own. */
  nearestNode(p: Point) {
    // All nodes in this distance are in the squares that are asked; without one, ask all.
    for (const radius of [100, 400]) {
      const best = nearestOf(this.nodeGrid.near(p, radius), p);
      if (best && Math.hypot(best.x - p.x, best.z - p.z) <= radius) return best;
    }
    return nearestOf(this.nodes, p)!;
  }

  /** Is this point inside of the junction? */
  isInside(p: Point, node: Node) {
    const [x, z] = [p.x - node.x, p.z - node.z];
    if (Math.hypot(x, z) > node.reach * 1.6) return false;
    return node.arms.every((arm) => ahead(arm, x, z) < node.reach);
  }

  junctionAt(p: Point) {
    const node = this.nearestNode(p);
    return this.isInside(p, node) ? node : null;
  }

  /** The arm on whose side of the node the point lies */
  armTowards(p: Point, node: Node) {
    const [x, z] = [p.x - node.x, p.z - node.z];
    return node.arms.reduce((best, arm) => (ahead(arm, x, z) > ahead(best, x, z) ? arm : best));
  }

  /** Metres from the edge of the junction to a point on this arm; negative inside */
  distanceBefore(p: Point, node: Node, arm: Arm) {
    return ahead(arm, p.x - node.x, p.z - node.z) - node.reach;
  }

  /** The road on which a point lies, or the nearest one. `right` is seen in the direction of the centre line. */
  locate(p: Point) {
    const { roads } = this.near(p);
    let best: { road: Road; along: number; right: number; far: number } | null = null;
    for (const road of roads.length ? roads : this.nearestRoads(p)) {
      const place = road.path.project(p);
      const beyond = Math.max(0, -place.along, place.along - road.path.length);
      const far = Math.hypot(place.far, beyond);
      if (!best || far < best.far) best = { road, along: place.along, right: place.right, far };
    }
    return best!;
  }

  /** For a place away from all roads */
  private nearestRoads(p: Point): Iterable<Road> {
    for (const radius of [100, 400]) {
      const roads = this.roadGrid.near(p, radius);
      if (roads.size) return roads;
    }
    return this.roads;
  }

  /** The direction of the road at a point in which a car with this heading drives */
  linkOf(p: Point, heading: number): { link: Link; along: number; right: number } {
    const { road, along, right } = this.locate(p);
    const forward = Math.abs(angleBetween(road.path.pose(along).heading, heading)) <= Math.PI / 2;
    return forward
      ? { link: road.links[0], along, right }
      : { link: road.links[1], along: road.path.length - along, right: -right };
  }

  /** Speed limit in km/h, for a driver with this heading. Where roads cross, the higher one counts. */
  limitAt(p: Point & { heading?: number }) {
    let limit = 0;
    for (const road of this.near(p).roads) {
      const { along, right, far } = road.path.project(p);
      const margin = road.half + CORNER;
      if (far < margin && along > -margin && along < road.path.length + margin) limit = Math.max(limit, limitAcross(road, along, right, p.heading));
    }
    // In a wide roundabout, the middle of the next road may be far away.
    const round = this.roundNear(p, CORNER);
    if (round) limit = Math.max(limit, ...round.arms.map((arm) => arm.out.road.limit));
    return limit || 50;
  }

  /** The roundabout whose outer kerb is closer than `space` metres, or around this place */
  roundNear(p: Point, space = 0) {
    return this.near(p).nodes.find((n) => n.round && Math.hypot(p.x - n.x, p.z - n.z) < n.round.outer + space);
  }

  onRoad(p: Point) {
    const { roads, nodes } = this.near(p);
    const round = this.roundNear(p);
    if (round) return Math.hypot(p.x - round.x, p.z - round.z) >= round.round!.inner;
    for (const { path, half } of roads) {
      const { along, far } = path.project(p);
      if (far <= half && along >= 0 && along <= path.length) return true;
    }
    for (const node of nodes)
      for (const { shape, round } of node.corners)
        if (insideConvex(p, shape) && !(round && Math.hypot(p.x - round.x, p.z - round.z) <= round.radius)) return true;
    return false;
  }
}

function nearestOf(nodes: Iterable<Node>, p: Point) {
  let best: Node | null = null;
  let far = Infinity;
  for (const n of nodes) {
    const d = Math.hypot(n.x - p.x, n.z - p.z) - n.reach;
    if (d < far || (d === far && n.id < best!.id)) [best, far] = [n, d];
  }
  return best;
}

/** Junctions need straight roads around them. */
function checkLength({ id, path, links }: Road, isBent: boolean) {
  const { points, length } = path;
  const [a, b] = [links[0].from.reach, links[0].to.reach];
  const piece = (k: number) => Math.hypot(points[k + 1].x - points[k].x, points[k + 1].z - points[k].z);
  // The straight part at both ends has two pieces.
  const straight = isBent ? [piece(0) + piece(1), piece(points.length - 2) + piece(points.length - 3)] : [length, length];
  if (length < a + b + 5 || straight[0] < a || straight[1] < b) throw new Error(`Road ${id} is too short or bends too close to a junction`);
}

const ahead = (arm: Arm, x: number, z: number) => {
  const { points, length } = arm.out.path;
  // The first piece of the road gives the exact direction.
  if (points.length === 2) return (x * (points[1].x - points[0].x) + z * (points[1].z - points[0].z)) / length;
  return x * Math.sin(arm.heading) - z * Math.cos(arm.heading);
};

const distanceTo = (road: Road, p: Point) => {
  const { along, far } = road.path.project(p);
  return Math.hypot(far, Math.max(0, -along, along - road.path.length));
};
