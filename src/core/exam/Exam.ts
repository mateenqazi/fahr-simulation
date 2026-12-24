import type { CarState } from '../car';
import { CLEAR_DAY, gripOf, type Conditions } from '../conditions';
import type { Pedestrians } from '../pedestrians';
import type { TrafficCar } from '../traffic';
import { PRACTICE_TOWN, type Town } from '../town';
import { EquipmentCheck } from './checks/equipment';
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

/** Every drive begins here. */
export const startIn = ({ start }: Town): CarState => ({ x: start.x, z: start.z, heading: start.heading, speed: 0, steer: 0, reverse: false });
export const START = startIn(PRACTICE_TOWN);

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
  private readonly speed: SpeedCheck;
  private readonly lane: LaneCheck;
  private readonly junction: JunctionCheck;
  private readonly traffic: TrafficCheck;
  private readonly equipment: EquipmentCheck;
  private readonly zebra: ZebraCheck;
  private pullOver: PullOverCheck | null = null;

  constructor(
    readonly mode: Mode, private readonly random: () => number = Math.random, conditions: Conditions = CLEAR_DAY,
    private readonly town: Town = PRACTICE_TOWN,
  ) {
    const { network, start } = town;
    this.speed = new SpeedCheck(this.report, network);
    this.lane = new LaneCheck(this.report, network);
    this.junction = new JunctionCheck(this.report, network);
    this.zebra = new ZebraCheck(this.report, town);
    this.traffic = new TrafficCheck(this.report, gripOf(conditions));
    this.equipment = new EquipmentCheck(this.report, conditions);
    this.say(mode === 'exam' ? PHRASES.start : PHRASES.free);
    if (mode === 'exam') this.plan = planRoute(start.link, random);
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
    this.equipment.update(dt, car, driver);
    const exit = this.junction.update(this.time, car, driver);
    this.traffic.update(dt, this.time, car, driver, cars, this.junction.arrived);
    this.zebra.update(car, pedestrians);
    if (exit) this.afterJunction(exit, car);
    this.announce(car);
    if (!this.pullOver) return;
    const mustWait = !!this.junction.arrived || this.zebra.isWaiting || standsInTraffic(car, driver, cars, this.town.network);
    if (this.pullOver.update(dt, car, driver, mustWait)) this.finished = true;
  }

  private say(text: Text) {
    this.lastSpeech = text;
    this.speech.push(text);
  }

  private afterJunction({ link, kind }: Exit, car: CarState) {
    if (kind === 'passed') this.passed++;
    if (this.mode !== 'exam' || this.finished || this.pullOver || kind === 'bend') return;
    if (kind === 'back' && car.speed <= 0) return;
    if (this.passed < EXAM_JUNCTIONS) {
      this.plan = planRoute(link, this.random);
      return;
    }
    this.plan = null;
    this.pullOver = new PullOverCheck(this.report);
    this.say(PHRASES.stop);
  }

  private announce(car: CarState) {
    const plan = this.plan;
    if (!plan || plan.announced || this.time < FIRST_DIRECTION_AFTER) return;
    const metres = this.metresToPlan(car);
    if (metres === null || metres > ANNOUNCE_AT) return;
    plan.announced = true;
    this.say(PHRASES[plan.turn]);
  }

  /** Metres to the junction of the next direction, or null while the car is on another road */
  metresToPlan(car: CarState) {
    if (!this.plan) return null;
    const { path, to } = this.plan.link;
    const { along, far } = path.project(car);
    if (far > to.reach || along < 0 || along > path.length) return null;
    return path.length - along - to.reach;
  }
}
