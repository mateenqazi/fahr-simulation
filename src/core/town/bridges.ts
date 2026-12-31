import { Path, type Pose } from './geometry';
import { LEVELS } from './levels';
import type { Link, Network } from './network';

// Modelled metres above the existing terrain, not surveyed deck heights.
const RISE = 5.6;
const MAX_RUN = 110;

export class Bridge {
  readonly path: Path;
  readonly centre: number;
  readonly start: number;
  readonly end: number;
  readonly half: number;

  constructor(readonly left: Link, readonly right: Link, readonly below: Link[]) {
    this.path = new Path([...left.path.points].reverse().concat(right.path.points.slice(1)));
    this.centre = left.path.length;
    this.start = this.centre - Math.min(MAX_RUN, left.path.length - left.to.reach);
    this.end = this.centre + Math.min(MAX_RUN, right.path.length - right.to.reach);
    this.half = Math.max(left.road.half, right.road.half);
  }

  height(s: number) {
    // Smooth ends keep the wheels level at the neighbouring junctions.
    const run = s < this.centre ? this.centre - this.start : this.end - this.centre;
    const t = Math.max(0, Math.min(1, (run - Math.abs(s - this.centre)) / (run - 5)));
    // Constant grade between short parabolic transitions avoids a steep midpoint on short streets.
    const blend = .12;
    const rise = t < blend ? t * t / (2 * blend)
      : t > 1 - blend ? 1 - blend - (1 - t) ** 2 / (2 * blend)
      : t - blend / 2;
    return RISE * rise / (1 - blend);
  }

  sample(p: Pose) {
    const { along, far } = this.path.project(p);
    if (along <= this.start || along >= this.end || far > this.half + .65) return;
    const alignment = Math.cos(p.heading - this.path.pose(along).heading);
    // At the overlap the direction of travel distinguishes the two carriageways, in either direction.
    for (const link of this.below) {
      const q = link.path.project(p);
      if (q.along >= -1 && q.far <= link.road.half + 1 &&
        Math.abs(Math.cos(p.heading - link.path.pose(q.along).heading)) > Math.abs(alignment)) return;
    }
    const grade = (this.height(along + 1) - this.height(along - 1)) * alignment / 2;
    return { up: this.height(along), grade, bridge: this, far };
  }
}

export class Bridges {
  readonly spans: Bridge[] = [];

  constructor(network: Network) {
    for (const place of LEVELS) {
      const node = network.nodes[place.node];
      if (place.isOpen || !node || !node.arms.every(a => a.in.arrival.level)) continue;
      // Theodor-Heuss-Allee carries more traffic but runs underneath Emser Brücke.
      const upper = place.node === 5391 ? place.small : place.large;
      const links = node.arms.map(a => a.out);
      const above = links.filter(l => upper.includes(l.road.id));
      const below = links.filter(l => !upper.includes(l.road.id));
      if (above.length !== 2 || below.length !== 2 || above.some(l => l.path.length - l.to.reach < 20)) continue;
      this.spans.push(new Bridge(above[0], above[1], below));
      for (const arm of node.arms) arm.in.arrival.separated = true;
    }
  }

  at(p: Pose) {
    for (const span of this.spans) {
      const node = span.left.from;
      if (Math.abs(p.x - node.x) > MAX_RUN + 15 || Math.abs(p.z - node.z) > MAX_RUN + 15) continue;
      const sample = span.sample(p);
      if (sample) return sample;
    }
  }

  apart(a: Pose, b: Pose) {
    const first = this.at(a), second = this.at(b);
    return first?.bridge !== second?.bridge && Math.abs((first?.up ?? 0) - (second?.up ?? 0)) > 3.5;
  }

  hitsEdge(before: Pose, after: Pose) {
    const a = this.at(before), b = this.at(after);
    if (Math.abs((a?.up ?? 0) - (b?.up ?? 0)) > 1) return true;
    return !!a && !!b && b.far > b.bridge.half - .85 && b.far > a.far;
  }
}
