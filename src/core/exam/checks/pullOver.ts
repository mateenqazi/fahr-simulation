import { CAR, carPoint, corners, overlap, type CarState } from '../../car';
import { busLaneOf, mayStopAtKerb, PARKING_FLAGS, type Link, type Network, type Town } from '../../town';
import { approachOf, obstacleAhead, type TrafficCar } from '../../traffic';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';
import { laneOf } from './laneChange';

const STILL_FOR = 1.5;
const STUCK_FOR = 6;
/** Metres to the car in front, or to a junction, in which a stop is a wait and not the end of the drive */
const BEHIND = 10;
const BEFORE_JUNCTION = 5;

/** Does a real sign (Zeichen 283) forbid stopping at the right kerb of this place? */
export const isNoStopping = (town: Town, link: Link, along: number) => !!((town.tags?.flagsAt(link, along) ?? 0) & PARKING_FLAGS.NO_STOPPING);

/** Metres that a driver needs to look, signal and brake, and metres without a ban that are easy to hit */
const PLACE_TO_STOP = { after: 25, long: 15 };
/** Can a driver who is `along` metres on this road still find a legal place to stop on it? */
export function hasPlaceToStop(town: Town, link: Link, along: number) {
  if (!mayStopAtKerb(link)) return false;
  const clearance = BEFORE_JUNCTION + CAR.length / 2;
  const [first, last] = [Math.max(link.from.reach + clearance, along + PLACE_TO_STOP.after), link.path.length - link.to.reach - clearance];
  const places = Array.from({ length: Math.floor(link.path.length / 3) + 1 }, (_, k) => k * 3);
  // Without a sign, the next road is as good as this one.
  if (!places.some((s) => isNoStopping(town, link, s))) return true;
  const zebras = [...town.walkwaysNear(link.path.pose(link.path.length / 2), link.path.length / 2 + 10)].filter((c) => c.road === link.road);
  let free = 0;
  for (const s of places) {
    const p = link.path.pose(s);
    const isFree = s >= first && s <= last && !isNoStopping(town, link, s) && !zebras.some((z) => Math.hypot(z.x - p.x, z.z - p.z) < clearance + 5);
    free = isFree ? free + 3 : 0;
    if (free >= PLACE_TO_STOP.long) return true;
  }
  return false;
}

/** Does the car stand because of the car in front or because of the next junction? */
export function standsInTraffic(car: CarState, driver: Driver, cars: readonly TrafficCar[], network: Network) {
  const ahead = obstacleAhead((s) => ({ ...carPoint(car, s), heading: car.heading }), [...cars]);
  if (ahead && ahead.gap < BEHIND && Math.cos(ahead.vehicle.heading - car.heading) > 0.7) return true;
  const next = approachOf(car, driver.signal, network);
  return !!next && next.distance < BEFORE_JUNCTION && next.arrival.control !== 'bend';
}

/** Leave space for the whole car, including its bumpers, clear of junctions and crossings. */
export function atRightKerb(car: CarState, town: Town) {
  const here = laneOf(car, town.network);
  if (!here || here.lane !== 0) return false;
  const { link, along, right } = here;
  const gap = link.road.half - right - CAR.width / 2;
  if (gap < 0 || gap > 0.7 || Math.cos(car.heading - link.path.pose(along).heading) < Math.cos(Math.PI / 12)) return false;
  const clearance = BEFORE_JUNCTION + CAR.length / 2;
  if (along < link.from.reach + clearance || link.path.length - along < link.to.reach + clearance) return false;
  if (corners(car).some((p) => link.path.project(p).far > link.road.half)) return false;
  for (const crossing of town.walkwaysNear(car, 10)) {
    if (Math.hypot(car.x - crossing.x, car.z - crossing.z) < clearance + 2) return false;
  }
  for (const parked of town.parkedNear(car, 6)) if (overlap(car, parked)) return false;
  return true;
}

/** The end of the test: check the mirror, signal right and stop where stopping is allowed. */
export class PullOverCheck {
  private sinceSignal = Infinity;
  private sinceMirror = Infinity;

  get signalled() {
    return this.sinceSignal <= 5;
  }

  get mirrored() {
    return this.sinceMirror <= 10;
  }

  private still = 0;
  /** Seconds in which the car stands at a place that does not count */
  private stuck = 0;
  /** True once for each stop at a wrong place: then the examiner says so, otherwise the driver would wait for ever. */
  needsWord = false;

  constructor(private report: ReportFault, private town: Town) {}

  /** Returns true when the car has stopped. With `mustWait` it stands for another reason. */
  update(dt: number, car: CarState, driver: Driver, mustWait: boolean) {
    const stopping = Math.abs(car.speed) < 0.1 && !mustWait && atRightKerb(car, this.town);
    const isStuck = Math.abs(car.speed) < 0.1 && !mustWait && !stopping;
    const before = this.stuck;
    this.stuck = isStuck ? before + dt : 0;
    this.needsWord = before < STUCK_FOR && this.stuck >= STUCK_FOR;
    // Freeze the observations at the stop. Looking or signalling afterwards is too late.
    if (!stopping) {
      this.sinceSignal = driver.signal === 1 ? 0 : this.sinceSignal + dt;
      this.sinceMirror = driver.mirror ? 0 : this.sinceMirror + dt;
    }
    this.still = stopping ? this.still + dt : 0;
    if (this.still < STILL_FOR) return false;
    if (!this.mirrored) this.report('pullOverMirror', 0, { measurements: { windowSeconds: 10 } });
    if (!this.signalled) this.report('pullOver', 0, { measurements: { thresholdSeconds: 5 } });
    const here = laneOf(car, this.town.network);
    const bus = here && busLaneOf(here.link);
    if (bus) {
      if (here.along > bus.from && here.along < bus.to) this.report('busLane');
    } else if (here && !mayStopAtKerb(here.link)) this.report('pullOverCycle');
    else if (here && isNoStopping(this.town, here.link, here.along)) this.report('pullOverSign');
    return true;
  }
}
