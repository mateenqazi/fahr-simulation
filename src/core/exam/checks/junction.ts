import { CAR, carPoint, type CarState } from '../../car';
import { angleBetween, exitsByLane, isAllowed, knowsLanes, laneAt, lightState, turnBetween, type LaneNumber, type Link, type Network, type Point, type Turn } from '../../town';
import type { ReportFault } from '../faults';
import { TURN_SIDE } from '../route';
import { Observation } from './observation';
import { RoundaboutCheck } from './roundabout';
import type { Driver, Side } from '../types';

/** From this change of direction in radians, the car is turning. */
const TURNING = 0.2;
/** Seconds to react and m/s² on a dry road with which everybody can stop at yellow. `spare`: the rest is no fault yet. */
const YELLOW = { reaction: 1, brake: 3.5, spare: 1.1 };
/** Up to this speed in m/s and so many metres before the line, a car waits for a gap to turn left. */
const WAITS = { speed: 2.5, metres: 6 };
/** Metres from the stop line to the junction */
const LINE = 0.4;

/** Can a driver who sees yellow now still stop before the line? */
const yellowDistance = (speed: number, grip: number) =>
  (speed * YELLOW.reaction + speed ** 2 / (2 * YELLOW.brake * grip)) * YELLOW.spare;
export const canStopAtYellow = (speed: number, toLine: number, grip = 1) => toLine > yellowDistance(speed, grip);

interface Visit {
  /** The road on which the car has come */
  link: Link;
  signal: Side;
  lane: LaneNumber;
  /** The car and the time at the moment when it came in */
  car: CarState;
  time: number;
  /** The light was yellow, and the car could have stopped */
  yellow?: { waited: boolean; toLine: number; required: number };
}

/** How the car left a junction. */
export interface Exit {
  /** The road on which the car goes on */
  link: Link;
  kind: 'passed' | 'bend' | 'back';
}

/** Watches stop signs, traffic lights, signals, mirrors and shoulder checks. */
export class JunctionCheck {
  private visit: Visit | null = null;
  /** The road at whose end the car has stopped */
  stoppedFor: Link | null = null;
  /** What was possible at the moment when the light ahead became yellow */
  private yellow: { link: Link; canStop: boolean; waited: boolean; toLine: number; required: number } | null = null;
  readonly observation: Observation;
  readonly roundabout: RoundaboutCheck;
  /** Has the car left a roundabout at this moment? */
  leftRing = false;

  constructor(private report: ReportFault, private network: Network, private grip = 1) {
    this.observation = new Observation(report);
    this.roundabout = new RoundaboutCheck(report);
  }

  /** The road on which the car has come into the junction where it is now; null outside of junctions */
  get arrived(): Link | null {
    return this.visit?.link ?? null;
  }

  /** The car and the time when it came into the present junction */
  get entry(): Readonly<Pick<Visit, 'car' | 'time'>> | null {
    return this.visit;
  }

  /** Returns the exit in the moment when the car has left a junction. */
  update(time: number, car: CarState, driver: Driver): Exit | null {
    this.observation.watch(time, driver, this.isTurning(car), !!this.visit);
    this.roundabout.watch(time, driver);
    this.roundabout.update(time, car, driver);
    this.leftRing = false;
    const front = carPoint(car, CAR.length / 2);
    if (!this.visit) {
      this.approach(time, car, front, driver);
      return null;
    }
    const node = this.visit.link.to;
    if (this.network.isInside(front, node) || this.network.isInside(car, node)) return null;
    const exit = this.leave(time, car, this.visit, this.network.armTowards(car, node).out);
    this.leftRing = !!node.round;
    this.observation.reset();
    this.roundabout.reset();
    this.visit = null;
    this.stoppedFor = null;
    return exit;
  }

  /** The car was put somewhere else. */
  reset() {
    this.visit = null;
    this.stoppedFor = null;
    this.yellow = null;
    this.observation.reset();
  }

  private approach(time: number, car: CarState, front: Point, driver: Driver) {
    const node = this.network.nearestNode(front);
    const arm = this.network.armTowards(car, node);
    const link = arm.in;
    const isYellow = link.arrival.control === 'light' && lightState(link.arrival, time) === 'yellow';
    if (!isYellow) this.yellow = null;
    if (!this.network.isInside(front, node)) {
      const distance = this.network.distanceBefore(front, node, arm);
      if (isYellow && this.yellow?.link !== link) {
        const [speed, toLine] = [Math.max(0, car.speed), distance - LINE];
        this.yellow = { link, toLine, required: yellowDistance(speed, this.grip), canStop: canStopAtYellow(speed, toLine, this.grip), waited: speed < WAITS.speed && toLine < WAITS.metres };
      }
      // The stop line is 0.4 m before the junction. Waiting in a queue farther
      // back or crawling past the line does not count as a stop.
      const atLine = link.arrival.control === 'stop' && distance >= 0 && distance <= 2.5;
      if (atLine && car.speed === 0) this.stoppedFor = link;
      else if (!atLine || this.stoppedFor !== link) this.stoppedFor = null;
      return;
    }
    this.visit = { link, signal: driver.signal, lane: laneAt(link, link.path.project(car).right), car: { ...car }, time };
    if (node.round && car.speed > 0) this.roundabout.enter(link, { car: { ...car }, time }, driver.signal);
    // Whoever comes the wrong way sees no light and no sign: that is another fault.
    if (car.speed <= 0 || !isAllowed(link)) return;
    const { control } = link.arrival;
    if (control === 'stop' && this.stoppedFor !== link) this.report('stop', 3, { measurements: { stopped: false } });
    if (control === 'light' && lightState(link.arrival, time).startsWith('red')) this.report('red', 3, { measurements: { light: 'red' } });
    if (isYellow && this.yellow?.link === link && this.yellow.canStop) this.visit.yellow = this.yellow;
  }

  private isTurning(car: CarState) {
    if (!this.visit) return false;
    return Math.abs(angleBetween(this.visit.link.arrival.heading, car.heading)) > TURNING;
  }

  private leave(time: number, car: CarState, visit: Visit, link: Link): Exit {
    const { arrival, road } = visit.link;
    const turn = turnBetween(arrival.heading, link.path.pose(0).heading);
    // Whoever has waited for a gap to turn left goes when the oncoming cars stop.
    if (visit.yellow && !(visit.yellow.waited && turn === 'left')) this.report('yellow', 3, { measurements: { light: 'yellow', availableMetres: visit.yellow.toLine, stoppingMetres: visit.yellow.required } });
    if (visit.link.forbidden?.has(link)) {
      this.report('forbiddenTurn');
      return { link, kind: 'passed' };
    }
    if (visit.link.to.round) {
      this.roundabout.judge(time, car, link);
      return { link, kind: link.road === road ? 'back' : 'passed' };
    }
    if (link.road === road || turn === 'back') return { link, kind: 'back' };
    if (arrival.control === 'bend') return { link, kind: 'bend' };
    this.checkTurn(time, visit, turn);
    if (link.closed || !knowsLanes(visit.link) || exitsByLane(visit.link)[visit.lane].includes(link)) return { link, kind: 'passed' };
    this.report('turnLane');
    return { link, kind: 'passed' };
  }

  private checkTurn(time: number, { signal }: Visit, turn: Turn) {
    const side = TURN_SIDE[turn];
    if (side && !signal) this.report('signal');
    else if (signal !== side) this.report('signalWrong');
    if (side) this.observation.judge(time, side);
  }
}
