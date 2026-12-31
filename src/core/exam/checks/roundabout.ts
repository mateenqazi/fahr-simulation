import type { CarState } from '../../car';
import { angleBetween, exitsInRing, isInRing, PASSED, seenFrom, type Link } from '../../town';
import type { ReportFault } from '../faults';
import type { Driver, Side } from '../types';

/** Seconds before the car leaves the ring in which a look counts */
const VALID = { mirror: 10, shoulder: 6 };
/** Advice comes again these seconds earlier. */
const SPARE = 2;
/** So many seconds before an exit, a signal means this exit. */
const MEANT = 1;

/** The car at the moment of a fault */
export interface Moment {
  car: CarState;
  time: number;
}

interface Leaving extends Moment {
  signal: Side;
  signalled: boolean;
  mirror: number;
  shoulder: number;
}

/** An exit that the car has passed */
interface Passed extends Moment {
  exit: Link;
  /** The signal was on: others think that the car leaves the ring here. */
  misled: boolean;
  signalled: boolean;
}

/**
 * Watches a way through a roundabout: no signal on the way in, a signal to the right only behind the last exit before the own
 * one, and a look over the right shoulder before leaving.
 */
export class RoundaboutCheck {
  private link: Link | null = null;
  private entry: (Moment & { signal: Side }) | null = null;
  private exits: Link[] = [];
  private angles = new Map<Link, number>();
  private readonly misled = new Set<Link>();
  private passed: Passed[] = [];
  private leaving: Leaving | null = null;
  private wasInside = false;
  /** Has the driver signalled right since the last exit? */
  private signalled = false;
  private signalSince: number | null = null;
  private mirror = -Infinity;
  private shoulder = -Infinity;

  constructor(private report: ReportFault) {}

  /** The looks count also on the way to the roundabout. */
  watch(time: number, driver: Driver) {
    if (driver.mirror) this.mirror = time;
    if (driver.look > 0) this.shoulder = time;
  }

  enter(link: Link, moment: Moment, signal: Side) {
    this.link = link;
    this.exits = exitsInRing(link);
    this.entry = { ...moment, signal };
  }

  /** Would the looks so far be right for leaving the ring in a moment? */
  isReady(time: number) {
    return { mirror: time - this.mirror <= VALID.mirror - SPARE, shoulder: time - this.shoulder <= VALID.shoulder - SPARE };
  }

  /** While the car is in the roundabout */
  update(time: number, car: CarState, { signal }: Driver) {
    if (!this.link) return;
    const { to: node } = this.link;
    this.signalSince = signal > 0 ? this.signalSince ?? time : null;
    this.signalled ||= signal > 0;
    if (Math.hypot(car.x - node.x, car.z - node.z) < node.round!.outer) {
      this.leaving = null;
      this.wasInside = true;
      if (isInRing(car, node)) this.passExits(time, car, signal);
    } else if (this.wasInside)
      this.leaving ??= { car: { ...car }, time, signal, signalled: this.signalled, mirror: this.mirror, shoulder: this.shoulder };
  }

  private passExits(time: number, car: CarState, signal: Side) {
    const { to: node } = this.link!;
    const here = seenFrom(node, car);
    const edge = PASSED / node.round!.radius;
    for (const exit of this.exits) {
      // Metres to an exit are positive; behind it, they are negative.
      const now = angleBetween(exit.path.pose(0).heading, here);
      const before = this.angles.get(exit);
      this.angles.set(exit, now);
      if (before === undefined || Math.abs(before) > 1) continue;
      if (before > edge && now <= edge && this.signalSince !== null && time - this.signalSince >= MEANT) this.misled.add(exit);
      if (before > -edge && now <= -edge) {
        this.passed.push({ car: { ...car }, time, exit, misled: this.misled.delete(exit), signalled: this.signalled });
        this.signalled = signal > 0;
      }
    }
  }

  /** The car has left the roundabout on this road. */
  judge(time: number, car: CarState, exit: Link) {
    const { entry, passed, leaving } = this;
    if (!entry || !this.link) return;
    // Who rolls back out of the entry has not left the ring.
    if (!leaving && exit.road === this.link.road) return;
    const end: Leaving = leaving ?? { car: { ...car }, time, signal: this.signalSince === null ? 0 : 1, signalled: this.signalled, mirror: this.mirror, shoulder: this.shoulder };
    // A car that takes an exit on its left side has not passed it.
    const last = passed.at(-1);
    if (last?.exit === exit && end.time - last.time < 3) {
      passed.pop();
      end.signalled ||= last.signalled;
    }
    const about = (at: Moment) => ({ at, exit, side: 1 as const });
    const wrong = entry.signal ? entry : passed.find((p) => p.misled);
    if (wrong) this.report('signalWrong', 0, about(wrong));
    if (!end.signalled) {
      if (end.signal < 0 && !wrong) this.report('signalWrong', 0, about(end));
      else this.report('signal', 0, about(end));
    }
    // A look into the mirror on the way in is also enough for the first exits.
    if (end.time - end.mirror > VALID.mirror && end.mirror < entry.time - VALID.mirror) {
      if (this.mirror > end.time) this.report('mirrorLate', 0, about(end));
      else if (end.mirror > -Infinity) this.report('mirrorEarly', 0, { ...about(end), looked: end.mirror });
      else this.report('mirror', 0, about(end));
    }
    if (end.time - end.shoulder > VALID.shoulder) {
      if (this.shoulder > end.time) this.report('shoulderLate', 0, about(end));
      else if (end.shoulder > -Infinity) this.report('shoulderEarly', 0, { ...about(end), looked: end.shoulder });
      else this.report('shoulder', 0, about(end));
    }
  }

  /** Begins anew: a look belongs to the next junction only. */
  reset() {
    this.link = this.entry = this.leaving = null;
    this.passed = [];
    this.angles.clear();
    this.misled.clear();
    this.wasInside = this.signalled = false;
    this.signalSince = null;
    this.mirror = this.shoulder = -Infinity;
  }
}
