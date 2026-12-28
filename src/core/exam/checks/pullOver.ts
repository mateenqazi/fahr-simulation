import { CAR, carPoint, corners, overlap, type CarState } from '../../car';
import { busLaneOf, mayStopAtKerb, type Network, type Town } from '../../town';
import { approachOf, obstacleAhead, type TrafficCar } from '../../traffic';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';
import { laneOf } from './laneChange';

const STILL_FOR = 1.5;
/** Metres to the car in front, or to a junction, in which a stop is a wait and not the end of the drive */
const BEHIND = 10;
const BEFORE_JUNCTION = 5;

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

  constructor(private report: ReportFault, private town: Town) {}

  /** Returns true when the car has stopped. With `mustWait` it stands for another reason. */
  update(dt: number, car: CarState, driver: Driver, mustWait: boolean) {
    const stopping = Math.abs(car.speed) < 0.1 && !mustWait && atRightKerb(car, this.town);
    // Freeze the observations at the stop. Looking or signalling afterwards is too late.
    if (!stopping) {
      this.sinceSignal = driver.signal === 1 ? 0 : this.sinceSignal + dt;
      this.sinceMirror = driver.mirror ? 0 : this.sinceMirror + dt;
    }
    this.still = stopping ? this.still + dt : 0;
    if (this.still < STILL_FOR) return false;
    if (!this.mirrored) this.report('pullOverMirror');
    if (!this.signalled) this.report('pullOver');
    const here = laneOf(car, this.town.network);
    const bus = here && busLaneOf(here.link);
    if (bus) {
      if (here.along > bus.from && here.along < bus.to) this.report('busLane');
    } else if (here && !mayStopAtKerb(here.link)) this.report('pullOverCycle');
    return true;
  }
}
