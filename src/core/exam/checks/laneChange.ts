import { CAR, sizeOf, type CarState, type Vehicle } from '../../car';
import { angleBetween, laneAt, type LaneNumber, type Link, type Network } from '../../town';
import type { ReportFault } from '../faults';
import type { Driver, Side } from '../types';

/** Seconds before the change in which a look or the signal counts */
const VALID = { signal: 1.5, mirror: 10, shoulder: 5 };
/** Advice asks again a little earlier. */
const SPARE = 1.5;
/** A car belongs to the other lane when its middle is this much nearer to it, in metres. */
const CLEARLY = 0.5;
/** So close to the line between two lanes, a car needs both. */
const ON_LINE = 0.8;
/** Metres between two cars in the same lane that nobody may cut off */
const LEAST_GAP = 3;

/** The lane on whose road a car drives, or null in a junction and across the road */
export function laneOf(car: Vehicle, network: Network): { link: Link; along: number; right: number; lane: LaneNumber } | null {
  if (network.junctionAt(car)) return null;
  const { link, along, right } = network.linkOf(car, car.heading);
  if (link.closed || Math.cos(angleBetween(link.path.pose(along).heading, car.heading)) < 0.8) return null;
  return { link, along, right, lane: laneAt(link, right) };
}

/** Can a car change into this lane, without making others brake hard? With `spare`, a careful driver asks for more room. */
export function laneIsFree(car: Vehicle, link: Link, lane: LaneNumber, others: readonly Vehicle[], spare = 0) {
  const me = link.path.project(car).along;
  return others.every((o) => {
    if (Math.abs(o.x - car.x) > 90 || Math.abs(o.z - car.z) > 90) return true;
    const there = link.path.project(o);
    if (there.along < 0 || there.along > link.path.length || laneAt(link, there.right) !== lane || there.far > link.road.half) return true;
    if (Math.cos(angleBetween(link.path.pose(there.along).heading, o.heading)) < 0.5) return true;
    const gap = Math.abs(there.along - me) - (sizeOf(o).length + CAR.length) / 2;
    // The one behind must have time, whoever that is.
    const closer = there.along < me ? o.speed - car.speed : car.speed - o.speed;
    return gap > LEAST_GAP + spare + Math.max(0, closer) * (1.2 + spare * 0.15);
  });
}

/** Watches how a driver changes between the lanes of a large street. */
export class LaneChangeCheck {
  /** The side to which the car has gone into another lane at this moment */
  changed: Side = 0;
  private last: { link: Link; lane: LaneNumber } | null = null;
  private readonly signalled = new Map<Side, number>();
  private readonly looked = new Map<Side, number>();
  private mirrored = -Infinity;
  private between = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, time: number, car: CarState, driver: Driver, others: readonly Vehicle[]) {
    this.changed = 0;
    this.signalled.set(driver.signal, time);
    this.looked.set(driver.look, time);
    if (driver.mirror) this.mirrored = time;
    const here = car.speed > 0.3 ? laneOf(car, this.network) : null;
    if (!here || here.link.lanes.length < 2) {
      if (car.speed > 0.3) this.last = null;
      this.between = 0;
      return;
    }
    const { link, right, lane } = here;
    this.watchLine(dt, car, link, right);
    if (this.last?.link !== link) {
      this.last = { link, lane };
      return;
    }
    const { lane: before } = this.last;
    if (lane === before || Math.abs(right - link.lanes[lane]) > Math.abs(right - link.lanes[before]) - CLEARLY) return;
    this.last = { link, lane };
    const side = lane < before ? 1 : -1;
    this.changed = side;
    const ready = this.isReady(time, side, 0);
    if (!ready.signal) this.report('laneSignal');
    if (!ready.mirror) this.report('laneMirror');
    if (!ready.shoulder) this.report('laneShoulder');
    if (!laneIsFree(car, link, lane, others)) this.report('laneCut', 4);
  }

  /** Has the driver done everything for a change to this side? */
  isReady(time: number, side: Exclude<Side, 0>, spare = SPARE) {
    const since = (moment: number | undefined) => time - (moment ?? -Infinity);
    return {
      signal: since(this.signalled.get(side)) <= VALID.signal,
      mirror: since(this.mirrored) <= VALID.mirror - spare,
      shoulder: since(this.looked.get(side)) <= VALID.shoulder - spare,
    };
  }

  private watchLine(dt: number, car: CarState, { lanes }: Link, right: number) {
    const isOnLine = car.speed > 3 && Math.abs(right - (lanes[0] + lanes[1]) / 2) < ON_LINE;
    this.between = isOnLine ? this.between + dt : 0;
    if (this.between > 4) this.report('betweenLanes', 12);
  }
}
