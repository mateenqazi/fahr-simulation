import type { CarState } from '../car';
import type { Pedestrians } from '../pedestrians';
import type { TrafficCar } from '../traffic';
import { BOX, DIRS, LANE, SPACING } from '../town';
import { JunctionCheck, type Exit } from './checks/junction';
import { LaneCheck } from './checks/lane';
import { PullOverCheck, standsInTraffic } from './checks/pullOver';
import { SpeedCheck } from './checks/speed';
import { TrafficCheck } from './checks/traffic';
import { ZebraCheck } from './checks/zebra';
import { FaultList, type ReportFault } from './faults';
import { PHRASES } from './phrases';
import { planRoute, type Plan } from './route';
import type { Driver, Mode, Text } from './types';

export const EXAM_JUNCTIONS = 8;
export const MAX_MINOR = 5;
/** Metres before a junction at which the examiner speaks. */
const ANNOUNCE_AT = 70;
const FIRST_DIRECTION_AFTER = 3;

/** Every drive begins here, on the way north from junction (1, 3). */
export const START: CarState = {
  x: SPACING + LANE,
  z: 3 * SPACING - 20,
  heading: 0,
  speed: 0,
  steer: 0,
  reverse: false,
};

/** Everybody else on the road. */
export interface Surroundings {
  cars?: readonly TrafficCar[];
  pedestrians?: Pedestrians;
}

const CRASHES = { house: 'crash', car: 'crashCar', person: 'zebra' } as const;

/** Gives directions, runs all checks and decides the result. It knows nothing about graphics. */
export class Exam {
  passed = 0;
  finished = false;
  time = 0;
  plan: Plan | null = null;
  /** New sentences of the examiner; the app takes them out. */
  readonly speech: Text[] = [];
  lastSpeech: Text = PHRASES.start;

  private readonly faultList = new FaultList();
  private readonly report: ReportFault = (id, pause) => {
    if (!this.faultList.add(id, this.time, pause)) return;
    if (this.mode === 'exam' && this.faultList.hasSerious) this.finished = true;
  };
  private readonly speed = new SpeedCheck(this.report);
  private readonly lane = new LaneCheck(this.report);
  private readonly junction = new JunctionCheck(this.report);
  private readonly traffic = new TrafficCheck(this.report);
  private readonly zebra = new ZebraCheck(this.report);
  private pullOver: PullOverCheck | null = null;

  constructor(readonly mode: Mode, private readonly random: () => number = Math.random) {
    this.say(mode === 'exam' ? PHRASES.start : PHRASES.free);
    if (mode === 'exam') this.plan = planRoute(1, 3, 0, random);
  }

  get faults() {
    return this.faultList.items;
  }

  get failed() {
    return this.faultList.hasSerious || this.faults.length > MAX_MINOR;
  }

  get isPullingOver() {
    return !!this.pullOver;
  }

  crash(into: keyof typeof CRASHES = 'house') {
    this.report(CRASHES[into], 4);
  }

  update(dt: number, car: CarState, driver: Driver, { cars = [], pedestrians }: Surroundings = {}) {
    if (this.finished) return;
    this.time += dt;
    this.speed.update(dt, car);
    this.lane.update(dt, car);
    const exit = this.junction.update(this.time, car, driver);
    this.traffic.update(dt, this.time, car, driver, cars, this.junction.current);
    this.zebra.update(car, pedestrians);
    if (exit) this.afterJunction(exit, car);
    this.announce(car);
    if (!this.pullOver) return;
    const mustWait = !!this.junction.current || this.zebra.isWaiting || standsInTraffic(car, driver, cars);
    if (this.pullOver.update(dt, car, driver, mustWait)) this.finished = true;
  }

  private say(text: Text) {
    this.lastSpeech = text;
    this.speech.push(text);
  }

  private afterJunction({ i, j, heading, kind }: Exit, car: CarState) {
    if (kind === 'passed') this.passed++;
    if (this.mode !== 'exam' || this.finished || this.pullOver || kind === 'bend') return;
    if (kind === 'back' && car.speed <= 0) return;
    if (this.passed < EXAM_JUNCTIONS) {
      this.plan = planRoute(i, j, heading, this.random);
      return;
    }
    this.plan = null;
    this.pullOver = new PullOverCheck(this.report);
    this.say(PHRASES.stop);
  }

  private announce(car: CarState) {
    const plan = this.plan;
    if (!plan || plan.announced || this.time < FIRST_DIRECTION_AFTER) return;
    const d = DIRS[plan.heading];
    const dx = plan.i * SPACING - car.x;
    const dz = plan.j * SPACING - car.z;
    const ahead = dx * d.x + dz * d.z;
    const beside = Math.abs(dx * d.z) + Math.abs(dz * d.x);
    if (ahead > ANNOUNCE_AT + BOX || ahead < 0 || beside > BOX) return;
    plan.announced = true;
    this.say(PHRASES[plan.turn]);
  }
}
