import { exitNumber, exitsByLane, exitsOf, laneInto, turnInto, type Link } from '../town';
import { hasRoomForLane, planRoute, type Plan } from '../exam/route';
import { findRoute } from './path';
import type { RouteTarget } from './savedRoute';

/** Decides where the examiner sends the driver. */
export interface Guide {
  /** The next direction for a driver who comes into this road */
  next(link: Link, lane: number): Plan | null;
  /** True when reaching the final pin between junctions. */
  advance?(link: Link, along: number): boolean;
  /** Has the driver reached the end of the route? */
  readonly isDone: boolean;
  /** How often a new way was calculated because the driver went elsewhere */
  readonly recalculated: number;
}

/** A new direction at each junction, without a goal */
export class RandomGuide implements Guide {
  readonly isDone = false;
  readonly recalculated = 0;

  constructor(private readonly random: () => number) {}

  next(link: Link, lane: number) {
    return planRoute(link, this.random, lane);
  }
}

/** Leads along a fixed way. Whoever leaves it gets a new way to the next place that was not visited yet. */
export class RouteGuide implements Guide {
  recalculated = 0;
  private way: Link[];
  /** The number of the road in `way` where the driver is */
  private at = 0;
  private readonly targets: RouteTarget[];

  /** Without explicit pins the guide ends on entry to the last road. */
  constructor(links: readonly Link[], targets: readonly RouteTarget[] = [], private readonly fallback: Guide | null = null) {
    this.way = [...links];
    this.targets = [...targets];
    if (!targets.length && links.length) this.targets.push({ link: links[links.length - 1], along: 0 });
  }

  get isDone() {
    return !this.targets.length && this.at >= this.way.length - 1 && !this.fallback;
  }

  /** Points that were not reached yet */
  get left() {
    return this.targets.length;
  }

  get rest(): readonly Link[] {
    return this.way.slice(this.at);
  }

  /** Planning ahead around a bend must never count as driving past a pin. */
  advance(link: Link, along: number) {
    const before = this.targets.length;
    while (this.targets[0]?.link === link && this.targets[0].along <= along) this.targets.shift();
    return before > 0 && this.isDone;
  }

  next(link: Link, lane: number): Plan | null {
    const visited = new Set<Link>();
    while (!visited.has(link)) {
      visited.add(link);
      if (!this.reach(link)) return this.fallback?.next(link, lane) ?? null;
      const wanted = this.way[this.at + 1];
      if (!wanted) return this.fallback?.next(link, lane) ?? null;
      if (link.arrival.control === 'bend') {
        const [exit] = exitsOf(link);
        if (!exit) return null;
        lane = laneInto(link, lane, exit);
        link = exit;
        continue;
      }
      // On a short road nobody can change the lane: the direction fits to the lane, and the way is calculated anew behind the junction.
      const open = exitsByLane(link)[Math.min(lane, link.lanes.length - 1)];
      const exit = link.lanes.length > 1 && !hasRoomForLane(link) && !open.includes(wanted) ? open[0] : wanted;
      return exit ? { link, exit, turn: turnInto(link, exit), ...(link.to.round && { ringExit: exitNumber(link, exit) }), announced: false } : null;
    }
    return null;
  }

  /** Goes on to this road. Returns false when the route is over or nothing leads to it any more. */
  private reach(link: Link) {
    if (this.way[this.at] === link) {
      this.advance(link, 0);
      return true;
    }
    if (this.way[this.at + 1] === link) {
      this.at++;
      this.advance(link, 0);
      return true;
    }
    const goal = this.targets[0]?.link ?? this.way[this.way.length - 1];
    if (!goal) return false;
    this.recalculated++;
    if (goal === link) {
      this.way = [link];
      this.at = 0;
      this.advance(link, 0);
      return this.lead(link);
    }
    this.way = [link];
    this.at = 0;
    return this.lead(link);
  }

  /** Calculates the way through all places that are still missing. */
  private lead(link: Link) {
    const goals = this.targets.length ? [...this.targets] : [];
    let from = link;
    for (const { link: goal } of goals) {
      if (goal === from) continue;
      const way = findRoute(from, (l) => l === goal);
      if (!way) continue;
      this.way.push(...way.slice(1));
      from = goal;
    }
    return true;
  }
}
