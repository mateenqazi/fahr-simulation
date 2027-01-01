import { BRIDGES } from '../simulationConfig';
import { scopeOf } from '../learning/coverage';
import { Encounters } from '../learning/encounters';
import { forward, type CarState } from '../car';
import { CLEAR_DAY, gripOf, type Conditions } from '../conditions';
import type { Hazards } from '../hazards';
import type { Pedestrians } from '../pedestrians';
import { findRoute, generateRoute, isFast, RandomGuide, RouteGuide, type Guide, type Requirement } from '../routing';
import type { TrafficCar } from '../traffic';
import type { Passengers } from '../transit/Passengers';
import { laneAt, PRACTICE_TOWN, type Link, type StartSpot, type Town } from '../town';
import type { Preparation } from '../vehicle/preparation';
import { reviewContact, type ContactReview } from './contactReview';
import { decisionFor } from './decision';
import { assess, type Situation } from './assess';
import { BusLaneCheck } from './checks/busLane';
import { CycleLaneCheck } from './checks/cycleLane';
import { FordCheck } from './checks/ford';
import { EquipmentCheck } from './checks/equipment';
import { HazardCheck } from './checks/hazards';
import { JunctionCheck, type Exit } from './checks/junction';
import { LaneCheck } from './checks/lane';
import { LaneChangeCheck } from './checks/laneChange';
import { hasPlaceToStop, PullOverCheck, standsInTraffic } from './checks/pullOver';
import { SpeedCheck } from './checks/speed';
import { TrafficCheck } from './checks/traffic';
import { TransitCheck } from './checks/transit';
import { ZebraCheck } from './checks/zebra';
import { BEFORE_TURN, FaultList, type Evidence, type FaultId, type FaultPlace, type ReportFault } from './faults';
import { judge } from './competencies';
import { takeExit, directionText, PHRASES } from './phrases';
import { Recorder } from './Recorder';
import type { Plan } from './route';
import { DEFAULT_MINUTES, Stages, type StageId } from './stages';
import { createTask, siteOn, TASK_IDS, TASKS, type Site, type Task, type TaskId } from './tasks';
import { BayParking } from './tasks/parking';
import { lookingInMirror, type Driver, type Mode, type Text } from './types';

/** So much weight of minor faults is allowed; a usual one counts 1. */
export const MAX_MINOR = 5;
/** The examiner speaks so many seconds before a junction, but between these distances in metres. */
const ANNOUNCE = { seconds: 10, least: 70, most: 150 };
/** With more metres than this before the next direction, the examiner says that the drive goes on. */
const LONG_ROAD = 400;
/** On large streets there has to be time to change the lane. */
const ANNOUNCE_WIDE = 230;
const FIRST_DIRECTION_AFTER = 3;

/** Every drive begins here. */
export const startIn = (town: Town, start: StartSpot = town.start): CarState => ({ x: start.x, z: start.z, heading: start.heading, speed: 0, steer: 0, reverse: false });
export const START = startIn(PRACTICE_TOWN);

/** Everybody else on the road. */
export interface Surroundings {
  cars?: readonly TrafficCar[];
  pedestrians?: Pedestrians;
  passengers?: Passengers;
}

const CRASHES = { post: 'crashPost', fixture: 'crash', platform: 'crash', tree: 'crashTree', signal: 'crashSignal', house: 'crash', car: 'crashCar', cyclist: 'crashCyclist', person: 'crashPerson' } as const;

/** Faults that say that a look was missing, or came at the wrong time */
export const ABOUT_LOOKS: ReadonlySet<FaultId> = new Set<FaultId>([
  'shoulder', 'shoulderEarly', 'shoulderLate', 'shoulderWrong', 'mirror', 'mirrorEarly', 'mirrorLate', 'laneMirror', 'laneShoulder', 'pullOverMirror', 'taskLook',
]);

/** Exercises that do not end with the first success */
const ATTEMPTS = 2;
/** What an examiner wants to see in the first part, if it is near */
const IN_TOWN: readonly Requirement[] = ['light', 'rightFirst', 'left', 'right', 'zebra', 'zone30', 'lanes', 'yield', 'stop', 'oneway'];
/** Seconds of driving in which such a place has to be */
const NEARBY = 150;
/** The way of a test is planned for at least so many metres. In a district that has little of this, it goes on by chance. */
const PLANNED = 4000;
/** Metres on a fast road that are enough, and the part of the time in which it has to be reached */
const OUTSIDE = { metres: 1200, share: 0.35 };
/** Metres behind a junction at which a repetition begins again */
const BEHIND_JUNCTION = 22;

export interface TaskResult {
  id: TaskId;
  passed: boolean;
  attempt: number;
  notes: readonly string[];
  time: number;
}

/** What makes this drive different from the usual one */
export interface ExamOptions {
  /** Length of a test in minutes */
  minutes?: number;
  start?: StartSpot;
  /** Makes the guide for a route; a repetition needs a new one. */
  guide?: () => Guide;
  /** What happens at the end of the route: `stop` at the side, or go back to the start and repeat */
  atEnd?: 'stop' | 'repeat';
  /** How often a route or an exercise is driven */
  repeat?: number;
  /** Does the test contain a driving exercise? */
  withTask?: boolean;
  /** One exercise alone */
  task?: { id: TaskId; site: Site };
  hazards?: Hazards;
  preparation?: Preparation | null;
}

/** Gives directions, runs all checks and decides the result. It knows nothing about graphics. */
export class Exam {
  readonly encounters = new Encounters();
  passed = 0;
  private outcome: 'active' | 'insufficient' | 'passed' | 'failed' | 'cancelled' | 'free-ended' | 'trained' = 'active';

  get result() {
    return this.outcome;
  }

  get finished() {
    return this.outcome !== 'active';
  }

  continuing = false;
  continuePractice() {
    if (this.outcome !== 'failed' || this.continuing) return false;
    this.continuing = true;
    this.outcome = 'active';
    return true;
  }

  endDrive() {
    if (!this.finished) this.finish(this.mode === 'free' ? 'free-ended' : 'cancelled');
  }

  private finish(outcome: Exclude<Exam['outcome'], 'active'>) {
    this.outcome = outcome;
    this.stages.end(this.time);
  }

  /** World time also drives traffic lights and replay timestamps. */
  time = 0;
  drivingTime = 0;
  private stationary = 0;
  plan: Plan | null = null;
  /** New sentences of the examiner; the app takes them out. */
  readonly speech: Text[] = [];
  lastSpeech: Text = PHRASES.start;

  private readonly faultList = new FaultList();
  /** The way of the car and the seconds around each fault */
  readonly recorder = new Recorder();
  /** The car at the last moment */
  private car: CarState;
  private currentDriver?: Driver;
  private entryDriver?: Driver;
  private atEntry: Pick<Situation, 'car' | 'cars' | 'people'> | null = null;
  private readonly report: ReportFault = (id, pause, { car, looked, gap, at, exit, note, side, measurements, contact } = {}) => {
    if (this.finished || this.task?.excuses(id)) return;
    // Without a reliable picture of the head, nobody can say that a look was missing.
    const atTurn = !at && BEFORE_TURN.has(id) && this.junction.entry && this.atEntry;
    const driver = at ? undefined : atTurn ? this.entryDriver : this.currentDriver;
    if ((this.isUnproven || driver?.unproven) && ABOUT_LOOKS.has(id)) {
      this.unproven[id] = (this.unproven[id] ?? 0) + 1;
      return;
    }
    // Around an obstacle, one has to use the other side.
    if ((id === 'wrongSide' || id === 'betweenLanes') && this.hazard?.isPassing(this.car, this.others.cars ?? [])) return;
    const { cars = [], pedestrians } = this.others;
    const place = { ...this.placeOf(id, at), ...(exit && { exit }) };
    const scene = atTurn || { car: at?.car ?? this.car, cars, people: pedestrians?.people ?? [] };
    let rider: Situation['cars'][number] | undefined;
    let prior = 0;
    const judged = (serious: boolean, before: number) => {
      prior = before;
      const { cyclist, ...score } = assess(id, serious, { ...scene, side, conditions: this.conditions, limit: place.limit, before });
      rider = cyclist;
      return score;
    };
    const fault = this.faultList.add(id, this.time, place, pause, { other: car && this.recorder.numberOf(car), looked, ...(gap && { gap }), ...(note && { note }) }, judged);
    if (!fault) return;
    if (rider) {
      const live = cars.find(c => c === rider);
      fault.other = rider.actor ?? (live && this.recorder.numberOf(live));
    }
    fault.decision = decisionFor(fault, this.conditions, prior,
      { ...measurements, side }, driver, rider ?? car);
    if (contact) fault.decision.contact = contact;
    this.recorder.mark(fault);
    if (this.mode === 'exam' && !this.continuing && this.failed) this.finish('failed');
  };
  private readonly speed: SpeedCheck;
  private readonly lane: LaneCheck;
  private readonly cycleLane: CycleLaneCheck;
  private readonly busLane: BusLaneCheck;
  readonly junction: JunctionCheck;
  readonly laneChange: LaneChangeCheck;
  private readonly traffic: TrafficCheck;
  private readonly equipment: EquipmentCheck;
  private readonly zebra: ZebraCheck;
  private readonly ford: FordCheck;
  private readonly hazard: HazardCheck | null;
  private readonly transit: TransitCheck;
  pullOver: PullOverCheck | null = null;
  private others: Surroundings = {};
  /** Faults about looking that nobody could judge, because the camera had a gap: how often for each */
  readonly unproven: Partial<Record<FaultId, number>> = {};
  private isUnproven = false;

  /** The parts of a test */
  readonly stages: Stages;
  private guide: Guide;
  /** The exercise that comes next or runs at the moment */
  task: Task | null = null;
  readonly taskResults: TaskResult[] = [];
  private attempt = 1;
  /** How often the route or exercise was driven to its end */
  rounds = 0;
  /** The app puts the car there and takes this away. */
  restart: StartSpot | null = null;
  readonly startSpot: StartSpot;
  private recalculated = 0;
  /** The last road of the fast part */
  private outsideEnd: Link | null = null;
  private hasMoved = false;
  /** The long road on which the examiner has already said that it goes on */
  private goesOn: Link | null = null;
  /** The route or the time is over; only a place to stop is still missing. */
  private isEnding = false;
  readonly preparation: Preparation | null;

  constructor(
    readonly mode: Mode, private readonly random: () => number = Math.random, readonly conditions: Conditions = CLEAR_DAY,
    readonly town: Town = PRACTICE_TOWN, private readonly options: ExamOptions = {},
  ) {
    const { network } = town;
    this.startSpot = options.start ?? town.start;
    this.car = startIn(town, this.startSpot);
    this.preparation = options.preparation ?? null;
    this.stages = new Stages((options.minutes ?? DEFAULT_MINUTES) * 60, mode === 'exam' && !!options.withTask);
    this.hazard = options.hazards ? new HazardCheck(this.report, town, options.hazards) : null;
    this.transit = new TransitCheck(this.report, network, gripOf(conditions));
    this.speed = new SpeedCheck(this.report, network);
    this.lane = new LaneCheck(this.report, network);
    this.cycleLane = new CycleLaneCheck(this.report, network);
    this.busLane = new BusLaneCheck(this.report, network);
    this.junction = new JunctionCheck(this.report, network, gripOf(conditions));
    this.laneChange = new LaneChangeCheck(this.report, network);
    this.zebra = new ZebraCheck(this.report, town);
    this.ford = new FordCheck(this.report, town);
    this.traffic = new TrafficCheck(this.report, gripOf(conditions));
    this.equipment = new EquipmentCheck(this.report, conditions);
    this.say(mode === 'exam' ? PHRASES.start : mode === 'training' ? PHRASES.training : PHRASES.free);
    this.guide = this.newGuide();
    if (options.task) this.prepareTask(options.task.id, options.task.site);
    else if (mode !== 'free') this.plan = this.guide.next(this.startSpot.link, laneAt(this.startSpot.link, this.startSpot.link.path.project(this.startSpot).right));
  }

  /** A given route, or in a test a way that shows many different situations of this town */
  private newGuide(): Guide {
    const free = new RandomGuide(this.random);
    if (this.options.guide) return this.options.guide();
    if (this.mode !== 'exam') return free;
    const { links } = generateRoute(this.town, this.startSpot.link, IN_TOWN, this.random, PLANNED, NEARBY);
    return new RouteGuide(links, undefined, free);
  }

  /** The roads that this drive wants to use; two tests with the same ones are the same test. */
  get route() {
    return this.guide instanceof RouteGuide ? this.guide.rest.map((l) => l.id).join('>') : '';
  }

  /** Points of a given route that are still ahead */
  get targetsLeft() {
    return this.options.guide && this.guide instanceof RouteGuide ? this.guide.left : undefined;
  }

  /** The weights of the minor faults together */
  get weight() {
    return this.faultList.weight;
  }

  /** Slope under the car; only the hill start has one. */
  gradeFor(car: CarState) {
    const { task } = this;
    if (!task?.grade || task.state !== 'active') return 0;
    const { link, along } = task.site;
    const [f, up] = [forward(car.heading), forward(link.path.pose(along).heading)];
    return task.grade * (f.x * up.x + f.z * up.z);
  }

  get totalRounds() {
    return this.options.repeat ?? 1;
  }

  get recalculations() {
    return this.guide.recalculated;
  }

  get faults() {
    return this.faultList.items;
  }

  get uncertainLooks() {
    return Object.values(this.unproven).reduce((sum, count) => sum + count, 0);
  }

  get failed() {
    return this.faultList.hasSerious || this.weight > MAX_MINOR;
  }

  get isPullingOver() {
    return !!this.pullOver;
  }

  readonly reviewedContacts: ContactReview[] = [];

  /** A contact caused by the following vehicle or a verified last-moment cut-in is logged without a fault. */
  vehicleContact(car: CarState, other: TrafficCar) {
    if (this.finished) return;
    const contact = reviewContact(this.time, car, other, this.recorder.numberOf(other), this.recorder.history, gripOf(this.conditions));
    if (contact.cause !== 'contact') {
      this.reviewedContacts.push(contact);
      return;
    }
    if (Math.abs(car.speed) > .3) this.report(other.model === 'cyclist' ? 'crashCyclist' : 'crashCar', 4,
      { car: other, contact, at: { car, time: this.time } });
  }

  crash(into: keyof typeof CRASHES = 'house') {
    this.report(CRASHES[into], 4);
  }

  update(dt: number, car: CarState, driver: Driver, others: Surroundings = {}) {
    if (this.finished) return;
    if (driver.mirror && !lookingInMirror(driver.look, driver.mirror)) driver = { ...driver, mirror: false };
    const { cars: visible = [], pedestrians } = others;
    // Keep both levels in the replay, but judge only traffic sharing the driver's road.
    const cars = visible.filter(c => Math.abs(c.x - car.x) > BRIDGES.interactionRange || Math.abs(c.z - car.z) > BRIDGES.interactionRange || !this.town.bridges.apart(car, c));
    this.currentDriver = driver;
    this.others = { ...others, cars };
    this.isUnproven = !!driver.unproven;
    this.time += dt;
    this.car = { ...car };
    if (!this.hasMoved && Math.abs(car.speed) > 0.5) {
      this.hasMoved = true;
      // Recorded after the first frame, so that the replay has a picture.
      for (const id of this.preparation?.faults ?? []) this.report(id);
    }
    // Allow ordinary waits at lights and in queues, but not extended parking.
    if (this.hasMoved) {
      if (Math.abs(car.speed) > 0.5) this.stationary = 0;
      else this.stationary += dt;
      this.drivingTime += dt - Math.min(dt, Math.max(0, this.stationary - 60));
    }
    this.recorder.update(dt, this.time, car, driver, visible, pedestrians?.people ?? [], others.passengers?.people);
    this.speed.update(dt, car);
    this.lane.update(dt, car);
    this.cycleLane.update(dt, car, driver);
    this.busLane.update(dt, car, cars);
    this.equipment.update(dt, car, driver);
    this.laneChange.update(dt, this.time, car, driver, cars);
    this.encounters.sample(this.time, this.town, cars, car);
    const incoming = this.junction.arrived;
    const exit = this.junction.update(this.time, car, driver);
    if (incoming && exit?.kind === 'passed') this.encounters.exit(incoming, exit.link);
    // Turn faults are reported on exit. Keep the traffic as it was at the recorded entry.
    if (!this.junction.entry) this.atEntry = null;
    else if (!this.atEntry) {
      this.entryDriver = { ...driver };
      this.atEntry = {
        car: this.junction.entry.car,
        cars: cars.map(c => ({ x: c.x, z: c.z, speed: c.speed, heading: c.heading, model: c.model, actor: this.recorder.numberOf(c) })),
        people: pedestrians?.people.map(({ x, z }) => ({ x, z })) ?? [],
      };
    }
    this.traffic.update(dt, this.time, car, driver, cars, this.junction.arrived);
    this.zebra.update(car, pedestrians);
    this.ford.update(dt, this.time, car, pedestrians, this.junction.arrived);
    this.hazard?.update(dt, car, cars, pedestrians, this.junction.arrived);
    this.transit.update(car, cars, others.passengers);
    if (this.finished) return;
    this.updateTask(dt, car, driver);
    if (this.finished || this.restart) return;
    if (exit) this.afterJunction(exit, car);
    if (this.options.guide && this.guide.advance && !this.pullOver && !this.junction.arrived && car.speed > 0) {
      const { link, along, right } = this.town.network.linkOf(car, car.heading);
      if (Math.abs(right) <= link.road.half && this.guide.advance(link, along) && this.options.atEnd !== 'repeat') {
        this.endOn(link, laneAt(link, right), along);
      }
    }
    this.announce(car);
    this.checkRound(car);
    if (!this.pullOver) return;
    const mustWait = !!this.junction.arrived || this.zebra.isWaiting || this.ford.isWaiting || standsInTraffic(car, driver, cars, this.town.network);
    if (this.pullOver.update(dt, car, driver, mustWait) && !this.finished) this.complete();
    else if (this.pullOver.needsWord) this.say(PHRASES.furtherOn);
  }

  /** The end of the drive was reached. A test is only passed when every area was at least sufficient. */
  private complete() {
    if (this.continuing || this.mode !== 'exam') return this.finish('trained');
    if (judge(this.faults).some(j => j.grade === 'insufficient')) return this.finish('failed');
    const { covered } = scopeOf(this.encounters.counts, this.uncertainLooks);
    // A missing camera judgement is not a failure. Ask for another assessment instead.
    this.finish(!covered || this.uncertainLooks ? 'insufficient' : 'passed');
  }

  private prepareTask(id: TaskId, site: Site) {
    this.plan = null;
    this.task = createTask(id, site, (text) => this.say(text), (fault) => this.report(fault), this.random, gripOf(this.conditions));
  }

  private updateTask(dt: number, car: CarState, driver: Driver) {
    const { task } = this;
    if (!task) return;
    task.update({ dt, time: this.time, car, driver, town: this.town });
    // Another road before the exercise began: there is no exercise here any more.
    if (task.state === 'coming' && !this.options.task && !this.junction.arrived && this.town.network.linkOf(car, car.heading).link !== task.site.link) return this.leaveTask(car);
    if (task.state !== 'done' && task.state !== 'failed') return;
    const passed = task.state === 'done';
    this.encounters.add(task.id);
    this.taskResults.push({ id: task.id, passed, attempt: this.attempt, notes: [...task.notes], time: this.time });
    const { site, id, approach } = task;
    if (this.options.task) {
      // Alone, an exercise is repeated until the wanted number of rounds, whether it worked or not.
      this.rounds++;
      this.task = null;
      if (this.rounds >= (this.options.repeat ?? 1)) return this.finish('trained');
      if (!passed) this.say(PHRASES.again);
      this.prepareTask(id, site);
      this.restart = { ...approach };
      return;
    }
    if (passed && task instanceof BayParking) this.lane.exiting = task;
    if (passed || this.attempt >= ATTEMPTS) {
      this.task = null;
      if (!passed) this.report('taskFailed');
      if (this.finished) return;
      this.say(PHRASES.taskDone);
      return this.leaveTask(car);
    }
    this.attempt++;
    this.say(PHRASES.again);
    this.prepareTask(id, site);
    this.restart = { ...approach };
  }

  /** Back to the directions of the examiner */
  private leaveTask(car: CarState) {
    this.task = null;
    if (this.taskResults.some(result => result.passed)) this.stages.close('task');
    this.enter('city');
    const { link, right } = this.town.network.linkOf(car, car.heading);
    this.plan = this.guide.next(link, laneAt(link, right));
  }

  private enter(id: StageId) {
    this.stages.enter(id, this.time);
  }

  /** The car was put somewhere else. Looks, signals and roads from before do not count any more. */
  afterRestart() {
    this.restart = null;
    this.junction.reset();
    this.ford.reset();
    this.atEntry = null;
  }

  /** Ends a round of a repeated junction, a little behind the last junction. */
  private checkRound(car: CarState) {
    if (this.options.atEnd !== 'repeat' || this.pullOver || this.plan || this.options.task || this.junction.arrived) return;
    if (!this.guide.isDone) return;
    const { link, along } = this.town.network.linkOf(car, car.heading);
    if (along < Math.min(link.from.reach + BEHIND_JUNCTION, link.path.length - link.to.reach - 2)) return;
    this.rounds++;
    if (this.rounds >= (this.options.repeat ?? 1)) return this.finish('trained');
    this.say(PHRASES.repeat);
    this.guide = this.newGuide();
    this.plan = this.guide.next(this.startSpot.link, laneAt(this.startSpot.link, this.startSpot.link.path.project(this.startSpot).right));
    this.restart = { ...this.startSpot };
  }

  private placeOf(id: FaultId, at?: Evidence['at']): FaultPlace {
    const { junction, town: { network } } = this;
    const { car, time } = at ?? ((BEFORE_TURN.has(id) && junction.entry) || { car: this.car, time: this.time });
    const { x, z, heading, speed } = car;
    const link = junction.arrived ?? network.linkOf({ x, z }, heading).link;
    return { x, z, heading, speed, time, limit: network.limitAt({ x, z, heading }), link, ...(this.plan?.link === link ? { exit: this.plan.exit } : {}) };
  }

  private say(text: Text) {
    this.lastSpeech = text;
    this.speech.push(text);
  }

  private afterJunction({ link, kind }: Exit, car: CarState) {
    if (kind === 'passed' && !this.pullOver) this.passed++;
    if (this.mode === 'free' || this.finished || this.pullOver || kind === 'bend') return;
    if (kind === 'back' && car.speed <= 0) return;
    if (this.task) return;
    const lane = laneAt(link, link.path.project(car).right);
    if (this.isEnding) return this.endOn(link, lane);
    if (this.mode === 'exam' && this.beginStage(link, lane)) return;
    this.plan = this.guide.next(link, lane);
    if (this.guide.recalculated > this.recalculated && this.options.guide) this.say(PHRASES.recalculated);
    this.recalculated = this.guide.recalculated;
    // The last road of a route is reached.
    if (!this.plan && this.guide.isDone && this.options.atEnd !== 'repeat') this.endOn(link, lane);
  }

  /** The examiner does not ask for a stop where a cycle lane or a sign forbids it. The drive goes on to a street with a legal place. */
  private endOn(link: Link, lane: number, along = link.from.reach) {
    if (hasPlaceToStop(this.town, link, along)) return this.endAtKerb();
    this.guide = new RandomGuide(this.random);
    this.isEnding = true;
    this.plan = this.guide.next(link, lane);
  }

  private endAtKerb() {
    this.plan = null;
    this.enter('finish');
    this.pullOver = new PullOverCheck(this.report, this.town);
    this.say(PHRASES.stop);
  }

  /** Goes on to the next part of the test. Returns true when there is no direction for the next junction. */
  private beginStage(link: Link, lane: number) {
    const due = this.stages.due(this.drivingTime);
    if (due === 'finish') {
      this.endOn(link, lane);
      return true;
    }
    if (this.stages.current === 'outside') {
      if (link !== this.outsideEnd && due !== 'task') return false;
      this.stages.close('outside');
      this.enter('city');
    } else if (due === 'outside') {
      const way = this.wayOutside(link);
      if (way) {
        this.outsideEnd = way[way.length - 1];
        this.guide = new RouteGuide(way, undefined, new RandomGuide(this.random));
        this.recalculated = 0;
        this.say(PHRASES.outside);
        this.enter('outside');
      } else this.stages.close('outside');
    }
    if (due !== 'task' || this.task) return false;
    const possible = TASK_IDS.filter((id) => TASKS[id].inExam);
    // Another exercise in each test, but one that fits to this road
    const first = Math.floor(this.random() * possible.length);
    for (let n = 0; n < possible.length; n++) {
      const id = possible[(first + n) % possible.length];
      const site = siteOn(this.town, id, link, link.from.reach + 15);
      const isTaken = site && this.options.hazards?.obstructions.on(link.road).length;
      if (!site || isTaken) continue;
      this.enter('task');
      this.prepareTask(id, site);
      return true;
    }
    return false;
  }

  /** The way to the nearest fast road and along it; null when there is none in reach */
  private wayOutside(link: Link): Link[] | null {

    const way = isFast(link) ? [link] : findRoute(link, isFast, { most: this.stages.seconds * OUTSIDE.share });
    if (!way) return null;
    for (let metres = 0; metres < OUTSIDE.metres;) {
      const last = way[way.length - 1];
      const next = findRoute(last, isFast, { most: 60, avoid: (l) => (way.includes(l) ? 500 : 0) });
      if (!next || next.length > 4) break;
      way.push(...next.slice(1));
      metres += next.slice(1).reduce((sum, l) => sum + l.path.length, 0);
    }
    return way;
  }

  private announce(car: CarState) {
    const plan = this.plan;
    if (!plan || plan.announced || this.time < FIRST_DIRECTION_AFTER) return;
    const metres = this.metresToPlan(car);
    if (metres === null) return;
    const early = Math.min(ANNOUNCE.most, Math.max(ANNOUNCE.least, car.speed * ANNOUNCE.seconds));
    if (metres > (plan.link.lanes.length > 1 ? ANNOUNCE_WIDE : early)) {
      // Without a word for a long time, one would think that something was missed.
      if (metres < LONG_ROAD || this.goesOn === plan.link || car.speed < 3) return;
      this.goesOn = plan.link;
      return this.say(PHRASES.goesOn);
    }
    plan.announced = true;
    this.say(plan.ringExit ? takeExit(plan.ringExit) : directionText(plan));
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
