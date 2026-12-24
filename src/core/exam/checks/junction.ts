import { CAR, carPoint, type CarState } from '../../car';
import { BOX, control, inBox, lightState, nearestNode, sideOf, SPACING, turnDir, type Dir, type Point } from '../../town';
import type { ReportFault } from '../faults';
import { TURN_SIDE, turnBetween } from '../route';
import type { Driver, Side, Turn } from '../types';

/** A shoulder check counts when it was at most this many seconds before the junction. */
const LOOK_MEMORY = 6;

interface Visit {
  i: number;
  j: number;
  heading: Dir;
  signal: Side;
  at: number;
}

/** How the car left a junction. */
export interface Exit {
  i: number;
  j: number;
  heading: Dir;
  kind: 'passed' | 'bend' | 'back';
}

/** Watches stop signs, traffic lights, signals and shoulder checks. */
export class JunctionCheck {
  private visit: Visit | null = null;
  private stoppedFor = '';
  private lookedAt = { left: -Infinity, right: -Infinity };

  constructor(private report: ReportFault) {}

  /** The junction where the car is now. */
  get current(): Readonly<Visit> | null {
    return this.visit;
  }

  /** Returns the exit in the moment when the car has left a junction. */
  update(time: number, car: CarState, driver: Driver): Exit | null {
    if (driver.look) this.lookedAt[driver.look < 0 ? 'left' : 'right'] = time;
    const front = carPoint(car, CAR.length / 2);
    if (!this.visit) {
      this.approach(time, car, front, driver);
      return null;
    }
    const { i, j } = this.visit;
    if (inBox(front, i, j) || inBox(car, i, j)) return null;
    const exit = this.leave(this.visit, sideOf(car, i, j));
    this.visit = null;
    this.stoppedFor = '';
    return exit;
  }

  private approach(time: number, car: CarState, front: Point, driver: Driver) {
    const { i, j } = nearestNode(front);
    const heading = turnDir(sideOf(car, i, j), 2);
    const key = `${i},${j},${heading}`;
    const distance = Math.max(Math.abs(front.x - i * SPACING), Math.abs(front.z - j * SPACING)) - BOX;
    if (distance >= 0) {
      if (distance < 5 && Math.abs(car.speed) < 0.15) this.stoppedFor = key;
      else if (distance > 12) this.stoppedFor = '';
      return;
    }
    this.visit = { i, j, heading, signal: driver.signal, at: time };
    if (car.speed <= 0) return;
    const rule = control(i, j, heading);
    if (rule === 'stop' && this.stoppedFor !== key) this.report('stop', 3);
    if (rule === 'light' && lightState(i, j, heading, time).startsWith('red')) this.report('red', 3);
  }

  private leave(visit: Visit, heading: Dir): Exit {
    const { i, j } = visit;
    const turn = turnBetween(visit.heading, heading);
    if (!turn) return { i, j, heading, kind: 'back' };
    if (control(i, j, visit.heading) === 'bend') return { i, j, heading, kind: 'bend' };
    this.checkTurn(visit, turn);
    return { i, j, heading, kind: 'passed' };
  }

  private checkTurn({ signal, at }: Visit, turn: Turn) {
    const side = TURN_SIDE[turn];
    if (side && !signal) this.report('signal');
    else if (signal !== side) this.report('signalWrong');
    const looked = side < 0 ? this.lookedAt.left : this.lookedAt.right;
    if (side && looked < at - LOOK_MEMORY) this.report('shoulder');
  }
}
