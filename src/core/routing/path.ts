import { entersResidents, exitsOf, type Link } from '../town';

/** Seconds that a junction costs on average, so that a route does not zigzag through side streets */
const JUNCTION = 9;
/** The same at a traffic light: the usual wait for green with a cycle of 60 to 80 seconds, and slowing down */
const LIGHT = 18;

/** Seconds that a way into a street for residents may be longer around it. Whoever has a goal there may drive in. */
const RESIDENTS = 120;

/** Seconds for a road at its usual speed */
export const secondsOn = (link: Link) => link.limits.reduce((seconds, [from, limit], i) => {
  const end = link.limits[i + 1]?.[0] ?? link.path.length;
  return seconds + (end - from) / ((limit / 3.6) * 0.75);
}, link.arrival.control === 'bend' ? 0 : link.arrival.control === 'light' ? LIGHT : JUNCTION);

interface Step {
  link: Link;
  cost: number;
}

/** The smallest number is always on top. */
class Heap {
  private readonly items: Step[] = [];

  get size() {
    return this.items.length;
  }

  push(step: Step) {
    const { items } = this;
    let at = items.push(step) - 1;
    while (at) {
      const parent = (at - 1) >> 1;
      if (items[parent].cost <= items[at].cost) break;
      [items[parent], items[at]] = [items[at], items[parent]];
      at = parent;
    }
  }

  pop(): Step {
    const { items } = this;
    const top = items[0];
    const last = items.pop()!;
    if (!items.length) return top;
    items[0] = last;
    for (let at = 0; ;) {
      const [a, b] = [2 * at + 1, 2 * at + 2];
      let least = at;
      if (a < items.length && items[a].cost < items[least].cost) least = a;
      if (b < items.length && items[b].cost < items[least].cost) least = b;
      if (least === at) return top;
      [items[least], items[at]] = [items[at], items[least]];
      at = least;
    }
  }
}

/**
 * The quickest legal way from one road to the first one that fits, both included. It respects one-way streets and
 * forbidden turns, and never turns back. `most` is the longest search in seconds of driving.
 */
export function findRoute(from: Link, isGoal: (link: Link) => boolean, { most = Infinity, avoid }: { most?: number; avoid?: (link: Link) => number } = {}): Link[] | null {
  const before = new Map<Link, Link | null>([[from, null]]);
  const costs = new Map<Link, number>([[from, 0]]);
  const heap = new Heap();
  heap.push({ link: from, cost: 0 });
  const done = new Set<Link>();
  while (heap.size) {
    const { link, cost } = heap.pop();
    if (done.has(link)) continue;
    done.add(link);
    if (cost > most) return null;
    if (link !== from && isGoal(link)) {
      const way: Link[] = [];
      for (let l: Link | null = link; l; l = before.get(l)!) way.unshift(l);
      return way;
    }
    for (const exit of exitsOf(link)) {
      const next = cost + secondsOn(exit) + (avoid?.(exit) ?? 0) + (entersResidents(link, exit) ? RESIDENTS : 0);
      if (next >= (costs.get(exit) ?? Infinity)) continue;
      costs.set(exit, next);
      before.set(exit, link);
      heap.push({ link: exit, cost: next });
    }
  }
  return null;
}

export const metresOf = (links: readonly Link[]) => links.reduce((sum, l) => sum + l.path.length, 0);
