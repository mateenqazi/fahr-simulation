import { lerp } from '../core/math';
import { STEP_SECONDS as STEP, VEHICLE } from '../core/simulationConfig';
import { manualGearbox, selectGear, type Shift } from '../core/car/powertrain';
import { terrainGrade } from '../core/town/grade';
import { collision, Damage } from '../core/car/damage';
import { TrafficCar } from '../core/traffic';
import type { Roadside } from '../core/car/roadside';
import { impact, type Impact } from '../core/car/impact';
import { tick } from '../audio';
import { Handling, stepCar, type CarState, type Pedals } from '../core/car';
import { isLeaving, touching } from './contact';
import { carsFor, SHARE, type Hazards } from '../core/hazards';
import { seeded } from '../core/random';
import { prepareSession, type Session } from '../core/session';
import { CLEAR_DAY, gripOf, type Conditions } from '../core/conditions';
import { Exam, startIn, type Driver, type ExamOptions, type Mode, type Side } from '../core/exam';
import { DEFAULT_MINUTES } from '../core/exam/stages';
import { SituationPlanner } from '../core/exam/situations';
import { Pedestrians, Strollers } from '../core/pedestrians';
import { PRACTICE_TOWN, type StartSpot, type Town } from '../core/town';
import { Traffic, type Player } from '../core/traffic';
import { Passengers, stopsOn } from '../core/transit/Passengers';
import { gazeOf } from '../core/observation/gaze';
import { Observer } from '../core/observation/Observer';
import { Indicator } from './Indicator';

/** Slower than this in m/s, a car leans against something, but does not crash into it. */
const CRASH_FROM = 0.3;
/** Up to this slope, an automatic gearbox holds the car that stands. */
const HELD = 0.08;

/** Looks that are held now: with keys, and with the buttons of a wheel */
export interface Looks {
  look: Side;
  mirror: boolean;
  wheel?: { look: Side; mirror: boolean };
}

/** One drive from start to result: the car, its indicator, the others on the road and the exam. */
export class Drive {
  readonly car: CarState;
  roadside?: Roadside;
  readonly damage = new Damage();
  private lastContact?: object;
  readonly exam: Exam;
  readonly indicator = new Indicator(tick);
  readonly traffic: Traffic;
  readonly pedestrians: Pedestrians;
  /** People on the pavements. No rule of the test looks at them, but a car on the pavement can hit them. */
  readonly strollers: Strollers;
  /** Those of them who wait for a bus or tram, get on or get off */
  readonly passengers: Passengers;
  /** Where the driver looks, from keys, a wheel or a camera, on the clock of this drive */
  readonly observer = new Observer();
  /** Brings important situations into a long test; null in all other drives */
  readonly situations: SituationPlanner | null;
  /** Switches that the driver has to think of */
  lights = false;
  /** The lever for the main beam; it only lights together with the low beam. */
  mainBeam = false;
  wipers = false;
  /** Obstacles and doors; null in a drive without them */
  readonly hazards: Hazards | null;
  private readonly handling: Handling;
  private readonly grip: number;
  /** Seconds that are not simulated yet: less than one step */
  private rest = 0;
  /** The car one step ago */
  private previous: CarState;

  /** Without a session, the traffic is different each time and there are no special hazards. */
  constructor(readonly mode: Mode, conditions: Conditions = CLEAR_DAY, readonly town: Town = PRACTICE_TOWN, readonly session: Session | null = null) {
    const options: ExamOptions = session ? prepareSession(town, session) : {};
    this.hazards = options.hazards ?? null;
    this.handling = new Handling(session?.handling);
    const settings = this.hazards?.settings;
    const random = (n: number) => (session ? seeded(session.seed + n) : Math.random);
    this.car = { ...startIn(town, options.start), handbrake: true };
    if (session?.transmission === 'manual') this.car.manual = manualGearbox();
    this.previous = { ...this.car };
    this.grip = gripOf(conditions);
    town.isNight = conditions.daytime === 'night';
    this.exam = new Exam(mode, random(1), conditions, town, options);
    this.traffic = new Traffic(random(2), this.car, this.grip, settings && carsFor(town.carCount, settings.density), town, this.hazards, session ? conditions : undefined);
    this.pedestrians = new Pedestrians(random(3), town, settings?.hazards ? SHARE[settings.density].stray : 0, session?.seed, this.car, settings?.density);
    this.strollers = new Strollers(town, (session?.seed ?? Math.floor(Math.random() * 2 ** 31)) + 11, conditions, (p, radius) => this.roadside?.near(p, radius) ?? []);
    const isTest = session?.kind === 'exam' || session?.kind === 'practice';
    this.situations = isTest && settings?.hazards ? new SituationPlanner(town, session!.minutes ?? DEFAULT_MINUTES, random(7), {
      send: (...wanted) => this.traffic.send(...wanted), withdraw: (car) => this.traffic.withdraw(car), people: () => this.pedestrians.people,
    }, this.grip, this.hazards) : null;
    this.passengers = new Passengers(town, (session?.seed ?? 0) + 13, this.strollers, ({ kind, link, along }) => {
      const { window } = this.traffic;
      if (!window || !town.timetable) return [];
      return town.timetable.linesOn(link, kind).filter((line) => town.timetable!.placesOf(line, link).some((s) => Math.abs(s + link.from.reach - along) < 3)).map((line) => ({ name: line.name, weight: line.perHour(window) }));
    });
    this.traffic.welcome = this.passengers.welcome;
    this.meet();
  }

  /** In a practice of stops, a bus or tram is there each time. */
  private meet() {
    const { session, town, car, traffic } = this;
    if (session?.meets) traffic.meet(session.meets, car, stopsOn(town, town.network.linkOf(car, car.heading).link));
  }

  /** The picture shows the moment this many seconds before the last step. Then everything moves evenly, however many steps fit into one picture. */
  get behind() {
    return Math.max(0, STEP - this.rest);
  }

  /** The car at that moment */
  get shown(): CarState {
    const { car, previous, rest } = this;
    // The car was put somewhere else, for example back after a crash.
    if (Math.hypot(car.x - previous.x, car.z - previous.z) > 1) return car;
    const fraction = Math.min(1, rest / STEP);
    return {
      ...car, x: lerp(previous.x, car.x, fraction), z: lerp(previous.z, car.z, fraction), heading: lerp(previous.heading, car.heading, fraction),
      speed: lerp(previous.speed, car.speed, fraction), steer: lerp(previous.steer, car.steer, fraction),
    };
  }

  shift(request: Shift, clutch: number) {
    const { car } = this;
    if (!car.manual) return;
    car.manual = selectGear(car.manual, request, car.speed, clutch);
    car.reverse = car.manual.gear === -1;
  }

  toggleReverse() {
    if (this.car.manual) return;
    if (Math.abs(this.car.speed) < VEHICLE.directionChangeSpeed) this.car.reverse = !this.car.reverse;
  }

  toggleLights() {
    this.lights = !this.lights;
    if (!this.lights) this.mainBeam = false;
  }

  toggleMainBeam() {
    this.mainBeam = this.lights && !this.mainBeam;
  }

  toggleHandbrake() {
    this.car.handbrake = !this.car.handbrake;
    tick(this.car.handbrake);
  }

  /** Everything that the driver does besides steering and pedals */
  driver(eyes: Looks): Driver {
    const { observer, exam: { time } } = this;
    for (const source of ['keyboard', 'wheel'] as const) {
      const held = source === 'wheel' ? eyes.wheel : eyes;
      if (held) observer.add({ source, gaze: gazeOf(held.look, held.mirror), confidence: 1, at: time }, time);
    }
    const { look, mirror } = observer.at(time);
    return { look, mirror, ...(observer.isProof(time) ? {} : { unproven: true }), signal: this.indicator.side, lights: this.lights, wipers: this.wipers };
  }

  /** Moves on in small equal steps, so the drive is the same on slow and fast computers. */
  update(dt: number, pedals: Pedals, eyes: Looks) {
    this.rest += dt;
    while (this.rest >= STEP && !this.exam.finished) {
      this.rest -= STEP;
      this.previous = { ...this.car };
      this.move(this.handling.update(STEP, pedals, this.car));
      this.moveOthers(STEP, this.exam.time, { car: this.car, signal: this.indicator.side });
      this.exam.update(STEP, this.car, this.driver(eyes), { cars: this.traffic.cars, pedestrians: this.pedestrians, passengers: this.passengers });
      this.situations?.update(STEP, this.exam, this.car, this.traffic.cars);
      this.indicator.update(STEP, this.car, this.exam.laneChange.changed || (this.exam.junction.leftRing ? 1 : 0));
      this.hazards?.update(STEP, this.car);
      this.showTask();
      if (this.exam.restart) this.putAt(this.exam.restart);
    }
  }

  /** The cars of an exercise stand on the road like any other obstacle: the traffic drives around them. */
  private showTask() {
    if (!this.hazards) return;
    const { task } = this.exam;
    const { obstructions } = this.hazards;
    if (!task?.parked.length) {
      if (obstructions.extra.length) obstructions.extra = [];
    } else if (obstructions.extra[0]?.bodies !== task.parked) {
      const at = task.parked.map((p) => task.site.link.path.project(p).along);
      obstructions.extra = [{ kind: 'narrow', link: task.site.link, from: Math.min(...at) - 2.4, to: Math.max(...at) + 2.4, width: 2.05, bodies: task.parked }];
    }
  }

  /** Puts the car back for another round. */
  private putAt({ x, z, heading }: StartSpot) {
    this.handling.reset();
    if (this.car.manual) this.car.manual = manualGearbox();
    this.lastContact = undefined;
    Object.assign(this.car, { x, z, heading, impact: undefined, glass: 0, motion: undefined, speed: 0, steer: 0, reverse: false, handbrake: false, abs: undefined });
    this.previous = { ...this.car };
    this.observer.reset(this.exam.time);
    this.traffic.clearAround(this.car);
    this.meet();
    this.exam.afterRestart();
  }

  /** The slope below the car; uphill is positive. The hill of an exercise counts more than the ground. */
  private slope({ throttle }: Pedals) {
    const { town, car, exam } = this;
    const exercise = exam.gradeFor(car);
    if (exercise) return exercise;
    const ground = this.mode === 'free' && town.profiles ? terrainGrade(town, car) : town.terrain?.slopeFor(car).ahead ?? 0;
    const ahead = ground + (town.bridges.at(car)?.grade ?? 0);
    // A car with an automatic gearbox holds itself on a usual street: nobody rolls away at a red light.
    return !car.manual && Math.abs(car.speed) < 0.1 && !throttle && Math.abs(ahead) < HELD ? 0 : ahead;
  }

  /** Without a player, this is the town behind the menu. */
  moveOthers(dt: number, time: number, player: Player | null) {
    const { traffic, pedestrians, passengers } = this;
    traffic.update(dt, time, player, (car) => Math.min(pedestrians.distanceToStop(car), passengers.distanceToStop(car)));
    if (player) pedestrians.follow(player.car);
    pedestrians.update(dt, player ? [...traffic.cars, player.car] : traffic.cars, time);
    this.strollers.update(dt, player?.car ?? null);
    passengers.update(dt, player ? [...traffic.cars, player.car] : traffic.cars, player?.car ?? null);
  }

  private hit(event: Impact, solid = true) {
    if (event.strength < 0.025) return;
    this.car.impact = event;
    if (solid) this.car.glass = Math.max(this.car.glass ?? 0, event.glass);
  }

  private move(pedals: Pedals) {
    const before = { ...this.car };
    if (stepCar(this.car, pedals, STEP, this.grip, this.town, this.slope(pedals)) && Math.abs(before.speed) > CRASH_FROM) {
      this.hit(impact(before));
      this.exam.crash();
      return;
    }
    if (this.town.bridges.hitsEdge(before, this.car)) {
      Object.assign(this.car, before, { speed: 0, motion: undefined });
      if (Math.abs(before.speed) > CRASH_FROM) {
        this.hit(impact(before));
        this.exam.crash();
      }
      return;
    }
    const { task } = this.exam;
    // The bay of the exercise lies behind the kerb, where otherwise lamps and trees stand.
    const bay = task?.id === 'bay' ? { ...task.site.link.path.beside(task.site.along, task.site.link.road.half + 3), radius: 9 } : null;
    const obstacle = this.roadside?.contact(before, this.car, STEP, bay);
    if (obstacle) {
      if (Math.abs(this.car.speed) > CRASH_FROM) this.exam.crash(obstacle.surface);
      Object.assign(this.car, before, { speed: 0, motion: undefined, abs: undefined });
      if (obstacle.dent) this.damage.add(this.car, obstacle.dent);
      this.hit(obstacle);
      return;
    }
    const touched = touching(this.car, this.traffic, this.pedestrians, this.strollers);
    if (!touched || touched.other !== this.lastContact) this.lastContact = undefined;
    // Who already touches somebody may move away, so that nobody gets stuck.
    if (!touched || isLeaving(before, this.car, touched, this.traffic, this.pedestrians, this.strollers)) return;
    const event = impact(this.car, touched.other);
    const trafficContact = touched.other instanceof TrafficCar ? touched.other : null;
    if (trafficContact && !this.lastContact) this.exam.vehicleContact(this.car, trafficContact);
    if (touched.kind === 'car' && !this.lastContact) {
      const other = touched.other;
      const hit = collision(this.car, other);
      if (hit) {
        this.lastContact = other;
        this.damage.add(this.car, hit.first);
        this.damage.add(other, hit.second);
        event.strength = Math.min(1, hit.closing / 13);
        event.glass = hit.first.nz < -0.7 ? (hit.closing >= 14 ? 2 : hit.closing >= 8 ? 1 : 0) : 0;
        if (other instanceof TrafficCar) other.receiveImpact(hit.closing, hit.push);
      }
    }
    if (trafficContact) this.lastContact = trafficContact;
    if (Math.abs(this.car.speed) > CRASH_FROM) {
      if (touched.kind === 'person') {
        touched.other.struckBy(this.car);
        event.surface = 'person';
        event.glass = 0;
      }
      if (!trafficContact) this.exam.crash(touched.kind);
    }
    Object.assign(this.car, before, { speed: 0, motion: undefined, abs: undefined });
    if (Math.abs(before.speed) > CRASH_FROM || !before.impact) this.hit(event, touched.kind === 'car' || touched.kind === 'house');
  }
}
