import { forward, type CarState } from '../car';
import type { Hazards } from '../hazards';
import type { Pedestrian } from '../pedestrians';
import { crossingsAhead, exitsOf, isFord, turnInto, type Link, type Point, type Town } from '../town';
import { mustGiveWay, waysMeet, type TrafficCar } from '../traffic';
import { wayThrough } from '../traffic/priority';
import type { Exam } from './Exam';
import type { Text } from './types';

/** What a long test should contain. Everything of it can also happen by itself. */
export const SITUATIONS = {
  rightFirst: { de: 'Fahrzeug von rechts', en: 'A car from the right' },
  pedestrian: { de: 'Fußgänger am Überweg', en: 'Somebody at a crossing' },
  cyclist: { de: 'Radfahrer auf der Fahrbahn', en: 'A cyclist on the road' },
  obstacle: { de: 'Hindernis mit Gegenverkehr', en: 'An obstacle with oncoming traffic' },
  leftTurn: { de: 'Linksabbiegen mit Gegenverkehr', en: 'A left turn with oncoming traffic' },
} satisfies Record<string, Text>;
export type SituationId = keyof typeof SITUATIONS;
const IDS = Object.keys(SITUATIONS) as SituationId[];

/** What the traffic does for a situation. Each one returns null when the place is not free. */
export interface Stage {
  send(model: 'car' | 'cyclist', link: Link, metres: number, goal?: Link): TrafficCar | null;
  /** Takes a car away that was sent a moment ago and does not fit. Nobody has seen it. */
  withdraw(car: TrafficCar): void;
  people(): readonly Pedestrian[];
}

/** One situation of a drive: planned, on its way, or how it ended */
export interface Situation {
  id: SituationId;
  /** Seconds of driving at which it is due */
  due: number;
  state: 'planned' | 'coming' | 'met' | 'cancelled';
  /** When it happened, in seconds since the start */
  time?: number;
}

/** At most so many in a test, one for about so many minutes */
const PLAN = { most: 6, minutes: 4, first: 0.1, last: 0.86 };
/** Seconds between the end of one situation and the next one, so that nobody has to manage two at once */
const PAUSE = 40;
/** After so many seconds without a fitting place, another kind may take its turn. */
const LATE = 60;
/** So many seconds before its turn, a situation that comes by itself already counts. */
const EARLY = 180;
/** Seconds after which a situation that nobody met is over */
const LONGEST = 45;
/** The driver has at least so many seconds, and could stop with this braking in m/s² after a second and a half. */
const FAIR = { seconds: 4.5, brake: 2.5, reacts: 1.5 };
/** No car appears closer than this in metres, and never where one could see it. */
const HIDDEN = 40;
const THINK = 0.25;

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const stopWay = (speed: number, grip = 1) => speed * FAIR.reacts + speed ** 2 / (2 * FAIR.brake * grip);

/** Do houses hide this place from the driver? */
export function isHidden(town: Town, eye: Point, p: Point) {
  const long = far(eye, p);
  if (long < HIDDEN) return false;
  // Both sides of a car have to be hidden.
  const [rx, rz] = [(-(p.z - eye.z) / long) * 1.2, ((p.x - eye.x) / long) * 1.2];
  return [-1, 0, 1].every((s) => {
    for (let m = 4; m < long - 1; m += 2) if (town.hitsBuilding({ x: eye.x + ((p.x + rx * s - eye.x) * m) / long, z: eye.z + ((p.z + rz * s - eye.z) * m) / long })) return true;
    return false;
  });
}

/** Seconds of a test at which situations are due, spread evenly with a little chance */
export function planFor(minutes: number, random: () => number): Situation[] {
  const count = Math.min(PLAN.most, Math.floor(minutes / PLAN.minutes));
  const kinds = [...IDS];
  for (let n = kinds.length - 1; n > 0; n--) {
    const k = Math.floor(random() * (n + 1));
    [kinds[n], kinds[k]] = [kinds[k], kinds[n]];
  }
  return Array.from({ length: count }, (_, n) => ({
    id: kinds[n % kinds.length], state: 'planned' as const, due: minutes * 60 * (PLAN.first + ((PLAN.last - PLAN.first) * (n + random() * 0.4)) / Math.max(1, count - 0.6)),
  }));
}

interface Going { of: Situation; since: number; isMet(car: CarState): boolean; isOver(car: CarState): boolean }

/**
 * Brings the situations of a test to where the driver goes. It judges nothing: the same checks as always do that, and only for what really
 * happened. Without a safe place, a situation waits or is left out.
 */
export class SituationPlanner {
  readonly list: Situation[];
  private going: Going | null = null;
  private freeFrom = 0;
  private wait = 0;

  constructor(private readonly town: Town, minutes: number, private readonly random: () => number, private readonly stage: Stage, private readonly grip = 1, private readonly hazards: Hazards | null = null) {
    this.list = planFor(minutes, random);
  }

  update(dt: number, exam: Exam, car: CarState, cars: readonly TrafficCar[]) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = THINK;
    const { going } = this;
    if (going) {
      if (going.of.state === 'coming' && going.isMet(car)) Object.assign(going.of, { state: 'met', time: exam.time });
      if (!going.isOver(car) && exam.time - going.since < LONGEST) return;
      if (going.of.state === 'coming') {
        // Not met after all: it may come again later, once.
        going.of.state = going.of.time === undefined && going.of.due < Infinity ? 'planned' : 'cancelled';
        going.of.due = exam.drivingTime + PAUSE;
      }
      this.going = null;
      this.freeFrom = exam.time + PAUSE;
      return;
    }
    // Exercises and the end of the test need the attention for themselves.
    if (exam.finished || exam.isPullingOver || exam.junction.arrived || exam.time < this.freeFrom || car.speed < 4 || car.reverse) return;
    if (exam.task) return;
    // What comes by itself is better than anything that is arranged.
    for (const s of this.list) if (s.state === 'planned' && s.due - exam.drivingTime < EARLY && this.isThere(s.id, exam, car, cars)) {
      Object.assign(s, { state: 'met', time: exam.time });
      this.freeFrom = exam.time + PAUSE;
      return;
    }
    const due = this.list.filter((s) => s.state === 'planned' && s.due <= exam.drivingTime);
    if (!due.length) return;
    const isLate = exam.drivingTime - due[0].due > LATE;
    // A place that fits to a later one is not wasted: both change their turns.
    const all = isLate ? [...due, ...this.list.filter((s) => s.state === 'planned' && !due.includes(s))] : due;
    for (const situation of all) {
      const found = this.begin(situation.id, exam, car, cars);
      if (!found) continue;
      situation.state = 'coming';
      this.going = { of: situation, since: exam.time, ...found };
      return;
    }
  }

  /** At the end, what never found a place is cancelled. */
  close() {
    for (const s of this.list) if (s.state !== 'met') s.state = 'cancelled';
  }

  private begin(id: SituationId, exam: Exam, car: CarState, cars: readonly TrafficCar[]): Omit<Going, 'of' | 'since'> | null {
    const { network } = this.town;
    const { link, along } = network.linkOf(car, car.heading);
    const rest = link.path.length - link.to.reach - along;
    switch (id) {
      case 'rightFirst': return this.fromRight(exam, car, link, rest);
      case 'pedestrian': return this.atCrossing(car);
      case 'cyclist': return this.cyclistAhead(exam, car, link, rest);
      case 'obstacle': return this.atObstacle(exam, car, link, along, rest, cars);
      case 'leftTurn': return this.turningLeft(exam, link, rest, cars);
    }
  }

  private isFair(metres: number, speed: number) {
    return metres > stopWay(speed, this.grip) && metres / Math.max(speed, 3) > FAIR.seconds;
  }

  /** At a junction without signs, a car from the right that arrives a moment before the driver */
  private fromRight({ plan }: Exam, car: CarState, link: Link, rest: number) {
    if (link.arrival.control !== 'right' || link.to.round || rest > 110 || !this.isFair(rest, car.speed) || !plan || plan.link !== link) return null;
    const seconds = rest / Math.max(car.speed, 5);
    const me = link.arrival.heading;
    for (const { in: other } of link.to.arms) {
      const turned = Math.atan2(Math.sin(other.arrival.heading - me), Math.cos(other.arrival.heading - me));
      // Who comes from the right drives to the left as seen from here.
      if (other === link || other.closed || turned > -0.6 || turned < -2.5) continue;
      const speed = Math.min(8, (other.road.limit / 3.6) * 0.85);
      const metres = other.path.length - other.from.reach - other.to.reach - 3 - Math.max(20, seconds * speed);
      if (metres < 5 || !isHidden(this.town, car, other.path.pose(metres + other.from.reach))) continue;
      for (let n = 0; n < 4; n++) {
        const sent = this.stage.send('car', other, metres);
        if (!sent) break;
        const mine = { ...sent.approach, arrival: link.arrival, exit: plan.exit, turn: plan.turn, lane: 0, into: 0, way: wayThrough(link, plan.exit) };
        if (!mustGiveWay(mine, sent.approach) || !waysMeet(mine, sent.approach)) {
          this.stage.withdraw(sent);
          continue;
        }
        const isNear = (c: Point) => far(c, link.to) < link.to.reach + 28;
        return { isMet: (c: CarState) => isNear(c) && isNear(sent), isOver: (c: CarState) => network(this.town, c) !== link && far(c, link.to) > link.to.reach + 5 };
      }
    }
    return null;
  }

  /** Somebody on the pavement begins to walk to the crossing, early enough to be seen there. */
  private atCrossing(car: CarState) {
    const [ahead] = crossingsAhead(car, this.town, true).filter((c) => c.distance > 0 && !c.isBehindTurn && !isFord(c.crossing));
    if (!ahead || ahead.distance > 130 || !this.isFair(ahead.distance, car.speed)) return null;
    const seconds = ahead.distance / Math.max(car.speed, 5);
    const person = this.stage.people().find((p) => p.crossing === ahead.crossing && Math.abs(p.secondsToKerb - seconds + 2) < 4.5 && p.call());
    if (!person) return null;
    const { crossing } = ahead;
    return { isMet: (c: CarState) => far(c, crossing) < 45 && (person.phase === 'wait' || person.phase === 'cross'), isOver: (c: CarState) => isBehind(c, crossing) || person.phase === 'leave' };
  }

  /** On the road into which the driver goes next */
  private cyclistAhead({ plan }: Exam, car: CarState, link: Link, rest: number) {
    if (!plan?.announced || plan.link !== link || link.to.round || rest > 90 || rest < 25) return null;
    const { exit } = plan;
    const metres = 28;
    if (exit.road.limit > 50 || exit.lanes.length > 1 || exit.path.length - exit.from.reach - exit.to.reach < 75 || !isHidden(this.town, car, exit.path.pose(exit.from.reach + metres))) return null;
    const sent = this.stage.send('cyclist', exit, metres);
    return sent && { isMet: (c: CarState) => far(c, sent) < 28 && !isBehind(c, sent), isOver: (c: CarState) => isBehind(c, sent) && far(c, sent) > 8 || far(c, sent) > 160 };
  }

  /** The obstacle stands there already; a car comes from the other side at the same time. */
  private atObstacle(exam: Exam, car: CarState, link: Link, along: number, rest: number, cars: readonly TrafficCar[]) {
    const found = this.hazards?.obstructions.of(link).find((o) => this.isFair(o.from - along - 15, car.speed) && o.from - along < 170);
    if (!found) return this.putObstacle(exam, car, link, rest, cars);
    const back = link.road.links.find((l) => l !== link)!;
    const seconds = (found.from - along) / Math.max(car.speed, 5);
    const wanted = seconds * 8 - (back.path.length - (link.path.length - found.to));
    for (const { in: before } of back.from.arms) {
      if (before.closed || before === link || !exitsOf(before).includes(back)) continue;
      const long = before.path.length - before.from.reach - before.to.reach;
      const metres = Math.min(long - 8, Math.max(5, long - Math.max(10, wanted)));
      if (metres < 5 || !isHidden(this.town, car, before.path.pose(metres + before.from.reach))) continue;
      const sent = this.stage.send('car', before, metres, back);
      if (sent) return { isMet: (c: CarState) => sent.here.link === back && far(c, sent) < 60, isOver: (c: CarState) => link.path.project(c).along > found.to + 5 || network(this.town, c) !== link };
    }
    return null;
  }

  /** Around the next corner, where nobody can see yet that something is put there */
  private putObstacle({ plan }: Exam, car: CarState, link: Link, rest: number, cars: readonly TrafficCar[]) {
    if (!plan || plan.link !== link || link.to.round || rest < 20 || rest > 160) return null;
    const { exit } = plan;
    // Nothing may appear on or right in front of somebody who drives there.
    if (cars.some((c) => c.here.link.road === exit.road || c.onto.link.road === exit.road)) return null;
    const middle = Math.min(exit.path.length / 2 + 10, exit.from.reach + 75);
    if (![-8, 0, 8].every((m) => isHidden(this.town, car, exit.path.beside(middle + m, exit.lanes[0])))) return null;
    const o = this.hazards?.obstructions.plan(exit, middle, this.random);
    return o ? { isMet: (c: CarState) => network(this.town, c) === exit && far(c, exit.path.pose(o.from)) < 35, isOver: (c: CarState) => network(this.town, c) === exit && exit.path.project(c).along > o.to + 5 } : null;
  }

  /** Does the situation come by itself just now? The driver has to be close enough to have to deal with it. */
  private isThere(id: SituationId, exam: Exam, car: CarState, cars: readonly TrafficCar[]): boolean {
    const { link, along } = this.town.network.linkOf(car, car.heading);
    const rest = link.path.length - link.to.reach - along;
    const { plan } = exam;
    if (id === 'cyclist') return cars.some((c) => c.model === 'cyclist' && c.here.link === link && !c.here.inJunction && far(c, car) < 25 && !isBehind(car, c));
    if (id === 'pedestrian') {
      const [ahead] = crossingsAhead(car, this.town, true).filter((c) => c.distance > 0 && c.distance < 30 && !c.isBehindTurn && !isFord(c.crossing));
      return !!ahead && this.stage.people().some((p) => p.crossing === ahead.crossing && p.isInWayOf(ahead.heading));
    }
    if (id === 'obstacle') {
      const o = this.hazards?.obstructions.of(link).find((x) => x.from > along && x.from - along < 35);
      return !!o && cars.some((c) => c.here.link.road === link.road && c.here.link !== link && !c.here.inJunction && link.path.project(c).along > o.from && far(c, car) < 90);
    }
    if (!plan || plan.link !== link || rest > 25 || link.to.round) return false;
    if (id === 'leftTurn') return !!this.turningLeft(exam, link, rest, cars);
    if (link.arrival.control !== 'right') return false;
    const mine = { arrival: link.arrival, exit: plan.exit, turn: plan.turn, lane: 0, into: 0, way: wayThrough(link, plan.exit), distance: rest, speed: car.speed, length: 4.2, entered: false };
    return cars.some((c) => !c.here.inJunction && c.approach.arrival.node === link.to && c.approach.distance < 30 && c.speed > 1 && c.here.link !== link && mustGiveWay(mine, c.approach) && waysMeet(mine, c.approach));
  }

  /** It comes by itself on busy streets. Here it is only noticed, so that no other situation disturbs it. */
  private turningLeft({ plan }: Exam, link: Link, rest: number, cars: readonly TrafficCar[]) {
    if (!plan?.announced || plan.link !== link || plan.turn !== 'left' || rest > 60 || link.to.round || link.arrival.control === 'bend') return null;
    const comes = (o: TrafficCar) => o.here.link.to === link.to && !o.here.inJunction && o.speed > 1 && turnInto(o.here.link, o.onto.link) !== 'left' && Math.cos(o.heading - link.arrival.heading) < -0.7 && o.approach.distance < 60;
    if (!cars.some(comes)) return null;
    return { isMet: () => true, isOver: (c: CarState) => network(this.town, c) !== link && far(c, link.to) > link.to.reach + 5 };
  }
}

const network = (town: Town, c: CarState) => town.network.linkOf(c, c.heading).link;
function isBehind(car: CarState, p: Point) {
  const f = forward(car.heading);
  return (p.x - car.x) * f.x + (p.z - car.z) * f.z < -2;
}
