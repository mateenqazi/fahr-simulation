import { angleBetween, insideConvex, Path, smooth, type Point } from './geometry';

/** Half the width of every road; each direction has one lane. */
export const HALF_ROAD = 4;
export const LANE = HALF_ROAD / 2;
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
  /** For `light`: the neighbours that get green first, and the seconds by which the lights are shifted. */
  first?: readonly number[];
  shift?: number;
  /** Any number; it chooses the kind of trees. */
  style?: number;
}

/** A road between two nodes, given by their numbers. The points in `via` bend it like magnets. */
export interface RoadDefinition {
  from: number;
  to: number;
  via?: readonly Point[];
  /** The name of the street */
  name?: string;
  /** Cars may only drive from `from` to `to`. */
  oneway?: boolean;
  /** Directions that lead out of the map. A street that is closed in both directions gets a barrier. */
  closed?: 'forth' | 'back' | 'both';
  /** No centre line, as usual in 30 zones */
  plain?: boolean;
  /** km/h */
  limit: number;
}

/** Everything that matters to a driver who reaches a junction. */
export interface Arrival {
  node: Node;
  /** Direction of travel at the junction */
  heading: number;
  control: Control;
  light: { shift: number; second: boolean } | null;
}

export interface Road {
  id: number;
  name: string;
  limit: number;
  oneway: boolean;
  plain: boolean;
  closed: boolean;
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
  /** The wrong direction of a one-way street, or a closed one */
  closed: boolean;
  /** Metres from the centre line to the middle of the lane */
  lane: number;
  arrival: Arrival;
}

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
  style: number;
}

const FULL = Math.PI * 2;
const vector = (heading: number): Point => ({ x: Math.sin(heading), z: -Math.cos(heading) });
/** A place seen from a node, in the direction of an arm and to its right */
const from = (node: Point, heading: number, along: number, right: number): Point => {
  const d = vector(heading);
  return { x: node.x + d.x * along - d.z * right, z: node.z + d.z * along + d.x * right };
};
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

  constructor(nodes: readonly NodeDefinition[], roads: readonly RoadDefinition[]) {
    this.nodes = nodes.map((n, id) => ({ id, x: n.x, z: n.z, arms: [], reach: 0, corners: [], style: n.style ?? id }));
    this.roads = roads.map((r, id) => this.makeRoad(id, r));
    this.links = this.roads.flatMap((r) => r.links);
    for (const node of this.nodes) this.finish(node, nodes[node.id]);
    this.roads.forEach((road, id) => checkLength(road, !!roads[id].via?.length));
  }

  private makeRoad(id: number, r: RoadDefinition): Road {
    const [a, b] = [this.nodes[r.from], this.nodes[r.to]];
    const path = new Path(smooth([{ x: a.x, z: a.z }, ...(r.via ?? []), { x: b.x, z: b.z }]));
    const road = { id, name: r.name ?? '', limit: r.limit, oneway: !!r.oneway, plain: !!r.plain, closed: r.closed === 'both', path } as Road;
    const link = (n: 0 | 1, start: Node, end: Node, line: Path) =>
      ({ id: id * 2 + n, road, from: start, to: end, path: line, closed: r.closed === 'both' || r.closed === (n ? 'back' : 'forth') || (road.oneway && n === 1), lane: road.oneway ? 0 : LANE }) as Link;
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
    arms.forEach((arm, k) => {
      const next = arms[(k + 1) % arms.length];
      const angle = (next.heading - arm.heading + FULL) % FULL || FULL;
      // Two roads that go straight on have no corner. If they bend outwards only a little, there is a small gap to fill.
      if (arms.length < 2 || (angle < Math.PI + 1e-6 && angle > Math.PI - 0.01)) return;
      const half = Math.tan(angle / 2);
      const tip = from(node, arm.heading, HALF_ROAD / half, HALF_ROAD);
      if (angle > Math.PI) {
        node.corners.push({ shape: [{ x: node.x, z: node.z }, from(node, arm.heading, 0, HALF_ROAD), tip, from(node, next.heading, 0, -HALF_ROAD)], round: null });
        return;
      }
      const reach = exact((HALF_ROAD + CORNER) / half);
      node.reach = Math.max(node.reach, reach);
      const middle = from(node, arm.heading, reach, HALF_ROAD + CORNER);
      node.corners.push({
        shape: [tip, from(node, arm.heading, reach, HALF_ROAD), middle, from(node, next.heading, reach, -HALF_ROAD)],
        round: { ...middle, radius: CORNER },
      });
    });
    node.reach = Math.max(node.reach, HALF_ROAD);

    for (const { in: link } of arms) {
      const neighbour = link.from.id;
      const control = (): Control => {
        if (arms.length <= 2) return 'bend';
        if (definition.control !== 'signs') return definition.control;
        return definition.priority?.includes(neighbour) ? 'priority' : definition.minor ?? 'stop';
      };
      link.arrival = {
        node,
        heading: link.path.pose(link.path.length).heading,
        control: control(),
        light: definition.control === 'light' ? { shift: definition.shift ?? 0, second: !definition.first?.includes(neighbour) } : null,
      };
    }
  }

  /** The roads near a point. The town is divided into squares, so that not every road has to be asked. */
  private near(p: Point): { roads: Road[]; nodes: Node[] } {
    const [i, j] = [Math.floor(p.x / 20), Math.floor(p.z / 20)];
    const key = i * 100000 + j;
    let list = this.cells.get(key);
    if (!list) {
      const middle = { x: i * 20 + 10, z: j * 20 + 10 };
      const roads = this.roads.filter((r) => distanceTo(r, middle) < 32);
      list = { roads, nodes: this.nodes.filter((n) => Math.hypot(n.x - middle.x, n.z - middle.z) < n.reach * 1.6 + 25) };
      this.cells.set(key, list);
    }
    return list;
  }

  nearestNode(p: Point) {
    let best = this.nodes[0];
    let far = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2;
      if (d < far) [best, far] = [n, d];
    }
    return best;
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
    for (const road of roads.length ? roads : this.roads) {
      const place = road.path.project(p);
      const beyond = Math.max(0, -place.along, place.along - road.path.length);
      const far = Math.hypot(place.far, beyond);
      if (!best || far < best.far) best = { road, along: place.along, right: place.right, far };
    }
    return best!;
  }

  /** The direction of the road at a point in which a car with this heading drives */
  linkOf(p: Point, heading: number): { link: Link; along: number; right: number } {
    const { road, along, right } = this.locate(p);
    const forward = Math.abs(angleBetween(road.path.pose(along).heading, heading)) <= Math.PI / 2;
    return forward
      ? { link: road.links[0], along, right }
      : { link: road.links[1], along: road.path.length - along, right: -right };
  }

  /** Speed limit in km/h. Where roads cross, the higher one counts. */
  limitAt(p: Point) {
    let limit = 0;
    for (const { path, limit: own } of this.near(p).roads) {
      const { along, far } = path.project(p);
      const margin = HALF_ROAD + CORNER;
      if (far < margin && along > -margin && along < path.length + margin) limit = Math.max(limit, own);
    }
    return limit || 50;
  }

  onRoad(p: Point) {
    const { roads, nodes } = this.near(p);
    for (const { path } of roads) {
      const { along, far } = path.project(p);
      if (far <= HALF_ROAD && along >= 0 && along <= path.length) return true;
    }
    for (const node of nodes)
      for (const { shape, round } of node.corners)
        if (insideConvex(p, shape) && !(round && Math.hypot(p.x - round.x, p.z - round.z) <= round.radius)) return true;
    return false;
  }
}

/** Junctions need straight roads around them. */
function checkLength({ id, path, links }: Road, isBent: boolean) {
  const { points, length } = path;
  const [a, b] = [links[0].from.reach, links[0].to.reach];
  const piece = (k: number) => Math.hypot(points[k + 1].x - points[k].x, points[k + 1].z - points[k].z);
  // The straight part at both ends has two pieces.
  const straight = isBent ? [piece(0) + piece(1), piece(points.length - 2) + piece(points.length - 3)] : [length, length];
  if (length < a + b + 10 || straight[0] < a || straight[1] < b) throw new Error(`Road ${id} is too short or bends too close to a junction`);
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
