import type { CarState } from '../car';
import { CLEAR_DAY, gripOf, type Conditions } from '../conditions';
import type { Pedestrians } from '../pedestrians';
import type { TrafficCar } from '../traffic';
import { laneAt, mayStopAtKerb, PRACTICE_TOWN, type Town } from '../town';
import { CycleLaneCheck } from './checks/cycleLane';
import { EquipmentCheck } from './checks/equipment';
import { JunctionCheck, type Exit } from './checks/junction';
import { LaneCheck } from './checks/lane';
import { LaneChangeCheck } from './checks/laneChange';
import { PullOverCheck, standsInTraffic } from './checks/pullOver';
import { SpeedCheck } from './checks/speed';
import { TrafficCheck } from './checks/traffic';
import { ZebraCheck } from './checks/zebra';
import { BEFORE_TURN, FaultList, type FaultId, type FaultPlace, type ReportFault } from './faults';
import { PHRASES } from './phrases';
import { Recorder } from './Recorder';
import { planRoute, type Plan } from './route';
import type { Driver, Mode, Text } from './types';

export const EXAM_JUNCTIONS = 8;
export const MAX_MINOR = 5;
/** Metres before a junction at which the examiner speaks. */
const ANNOUNCE_AT = 70;
/** On large streets there has to be time to change the lane. */
const ANNOUNCE_WIDE = 230;
const FIRST_DIRECTION_AFTER = 3;

/** Every drive begins here. */
export const startIn = ({ start }: Town): CarState => ({ x: start.x, z: start.z, heading: start.heading, speed: 0, steer: 0, reverse: false });
export const START = startIn(PRACTICE_TOWN);

/** Everybody else on the road. */
export interface Surroundings {
  cars?: readonly TrafficCar[];
  pedestrians?: Pedestrians;
}

const CRASHES = { house: 'crash', car: 'crashCar', person: 'crashPerson' } as const;

/** Gives directions, runs all checks and decides the result. It knows nothing about graphics. */
export class Exam {
  passed = 0;
  private outcome: 'active' | 'passed' | 'failed' | 'cancelled' | 'free-ended' = 'active';

  get result() {
    return this.outcome;
  }

  get finished() {
    return this.outcome !== 'active';
  }

  endDrive() {
    if (!this.finished) this.outcome = this.mode === 'free' ? 'free-ended' : 'cancelled';
  }

  time = 0;
  plan: Plan | null = null;
  /** New sentences of the examiner; the app takes them out. */
  readonly speech: Text[] = [];
  lastSpeech: Text = PHRASES.start;

  private readonly faultList = new FaultList();
  /** The way of the car and the seconds around each fault */
  readonly recorder = new Recorder();
  /** The car at the last moment */
  private car: CarState;
  private readonly report: ReportFault = (id, pause, { car, looked } = {}) => {
    if (this.finished) return;
    const fault = this.faultList.add(id, this.time, this.placeOf(id), pause, { other: car && this.recorder.numberOf(car), looked });
    if (!fault) return;
    this.recorder.mark(fault);
    if (this.mode === 'exam' && this.failed) this.outcome = 'failed';
  };
  private readonly speed: SpeedCheck;
  private readonly lane: LaneCheck;
  private readonly cycleLane: CycleLaneCheck;
  readonly junction: JunctionCheck;
  readonly laneChange: LaneChangeCheck;
  private readonly traffic: TrafficCheck;
  private readonly equipment: EquipmentCheck;
  private readonly zebra: ZebraCheck;
  pullOver: PullOverCheck | null = null;

  constructor(
    readonly mode: Mode, private readonly random: () => number = Math.random, readonly conditions: Conditions = CLEAR_DAY,
    readonly town: Town = PRACTICE_TOWN,
  ) {
    const { network, start } = town;
    this.car = startIn(town);
    this.speed = new SpeedCheck(this.report, network);
    this.lane = new LaneCheck(this.report, network);
    this.cycleLane = new CycleLaneCheck(this.report, network);
    this.junction = new JunctionCheck(this.report, network);
    this.laneChange = new LaneChangeCheck(this.report, network);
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
    this.car = { ...car };
    this.recorder.update(dt, this.time, car, driver, cars, pedestrians?.people ?? []);
    this.speed.update(dt, car);
    this.lane.update(dt, car);
    this.cycleLane.update(dt, car, driver);
    this.equipment.update(dt, car, driver);
    this.laneChange.update(dt, this.time, car, driver, cars);
    const exit = this.junction.update(this.time, car, driver);
    this.traffic.update(dt, this.time, car, driver, cars, this.junction.arrived);
    this.zebra.update(car, pedestrians);
    if (this.finished) return;
    if (exit) this.afterJunction(exit, car);
    this.announce(car);
    if (!this.pullOver) return;
    const mustWait = !!this.junction.arrived || this.zebra.isWaiting || standsInTraffic(car, driver, cars, this.town.network);
    if (this.pullOver.update(dt, car, driver, mustWait) && !this.finished) this.outcome = 'passed';
  }

  private placeOf(id: FaultId): FaultPlace {
    const { junction, town: { network } } = this;
    const { car, time } = (BEFORE_TURN.has(id) && junction.entry) || { car: this.car, time: this.time };
    const { x, z, heading, speed } = car;
    return { x, z, heading, speed, time, limit: network.limitAt({ x, z, heading }), link: junction.arrived ?? network.linkOf({ x, z }, heading).link };
  }

  private say(text: Text) {
    this.lastSpeech = text;
    this.speech.push(text);
  }

  private afterJunction({ link, kind }: Exit, car: CarState) {
    if (kind === 'passed' && !this.pullOver) this.passed++;
    if (this.mode !== 'exam' || this.finished || this.pullOver || kind === 'bend') return;
    if (kind === 'back' && car.speed <= 0) return;
    // The examiner does not ask for a stop where a cycle lane forbids it. The test goes on to a street without one.
    if (this.passed < EXAM_JUNCTIONS || !mayStopAtKerb(link)) {
      this.plan = planRoute(link, this.random, laneAt(link, link.path.project(car).right));
      return;
    }
    this.plan = null;
    this.pullOver = new PullOverCheck(this.report, this.town);
    this.say(PHRASES.stop);
  }

  private announce(car: CarState) {
    const plan = this.plan;
    if (!plan || plan.announced || this.time < FIRST_DIRECTION_AFTER) return;
    const metres = this.metresToPlan(car);
    if (metres === null || metres > (plan.link.lanes.length > 1 ? ANNOUNCE_WIDE : ANNOUNCE_AT)) return;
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
