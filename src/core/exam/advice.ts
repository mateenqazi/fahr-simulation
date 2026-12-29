import { CAR, carPoint, type CarState, type Vehicle } from '../car';
import { needsLights, needsWipers } from '../conditions';
import type { Pedestrians } from '../pedestrians';
import { busLaneOf, lanesFor, lightState, ringWay, mayStopAtKerb, lightAhead, metresOnRoad } from '../town';
import { hears, laneIsFree, TrafficCar } from '../traffic';
import { laneOf } from './checks/laneChange';
import { isNoStopping } from './checks/pullOver';
import { isSpeeding } from './checks/speed';
import { transitAdvice, type TransitAdvice } from './checks/transit';
import type { Exam } from './Exam';
import { TURN_SIDE } from './route';
import { STEPS } from './steps';
import type { Driver } from './types';

/** What a driving instructor would say at this moment. */
export type Advice =
  | 'handbrake' | 'tooFast' | 'person' | 'redLight' | 'stopSign' | 'giveWay' | 'lights' | 'wipers' | 'wipersOff'
  | 'mirror' | 'signalLeft' | 'signalRight' | 'signalOff' | 'signalOffRing' | 'slowForTurn' | 'lookLeft' | 'lookRight' | 'pullOver'
  | TransitAdvice
  | 'changeLeft' | 'changeRight' | 'laneTaken' | 'siren';

/** km/h that are right for a turn */
export const TURN_SPEED = 15;

/** Metres after which a car stands that begins to brake softly in about a second */
const stopWay = (speed: number) => speed * 1.2 + (speed * speed) / 6 + 6;

/** The most important thing to do now, or null when everything is fine. */
export function adviceFor(exam: Exam, car: CarState, driver: Driver, pedestrians?: Pedestrians, cars: readonly Vehicle[] = []): Advice | null {
  const { town, conditions } = exam;
  if (car.handbrake) return 'handbrake';
  if (car.reverse) return null;
  if (cars.some((c) => c instanceof TrafficCar && c.hasSiren && Math.cos(c.heading - car.heading) > 0.7 && hears(car, c))) return 'siren';
  if (isSpeeding(car.speed, town.network.limitAt(car))) return 'tooFast';
  const light = lightAhead(car, town.fords, exam.time, CAR.length, (ford) => metresOnRoad(ford, car)?.metres ?? null);
  if (light && light.distance >= 0 && light.light.startsWith('red') && light.distance < stopWay(car.speed)) return 'redLight';
  if (pedestrians && pedestrians.distanceToPeople({ ...car, ...turningInto(exam, car) }) < stopWay(car.speed)) return 'person';
  const atStop = transitAdvice(car, cars.filter((c): c is TrafficCar => c instanceof TrafficCar), town.network, stopWay(car.speed));
  if (atStop) return atStop;
  return atJunction(exam, car) ?? equipment() ?? forLane(exam, car, driver, cars) ?? forTurn(exam, car, driver);

  function equipment(): Advice | null {
    if (needsLights(conditions) && !driver.lights) return 'lights';
    if (needsWipers(conditions) !== driver.wipers) return driver.wipers ? 'wipersOff' : 'wipers';
    return null;
  }
}

/** The road into which the driver turns next: people on the crossing there go first. */
function turningInto(exam: Exam, car: CarState) {
  const { plan } = exam;
  const metres = plan?.announced && plan.turn !== 'straight' ? exam.metresToPlan(car) : null;
  // About the length of a turn
  return plan && metres !== null && metres < 25 ? { onto: { link: plan.exit, metres: metres + (plan.turn === 'left' ? 16 : 9) } } : {};
}

/** Traffic lights and stop signs on this road */
function atJunction({ town, junction, time }: Exam, car: CarState): Advice | null {
  if (junction.arrived) return null;
  const front = carPoint(car, CAR.length / 2);
  const { link, along } = town.network.linkOf(front, car.heading);
  const metres = link.path.length - link.to.reach - along;
  if (metres < 0 || metres > stopWay(car.speed)) return null;
  const { control } = link.arrival;
  if (control === 'light' && lightState(link.arrival, time).startsWith('red')) return 'redLight';
  if (control === 'yield' && car.speed > 6) return 'giveWay';
  return control === 'stop' && junction.stoppedFor !== link ? 'stopSign' : null;
}

/** Behind this distance in metres to the junction, it is too late to change the lane. */
const TOO_LATE = 18;

/** Metres before a bus lane, and before its broken line, at which the steps into the other lane begin */
const BEFORE_BUS_LANE = 50;

/** On a large street: the steps into the lane for the next direction, or to the right side at the end of the test */
function forLane(exam: Exam, car: CarState, driver: Driver, cars: readonly Vehicle[]): Advice | null {
  const { plan, pullOver, laneChange, time, town } = exam;
  const here = laneOf(car, town.network);
  if (!here || here.link.lanes.length < 2 || car.speed < 1) return null;
  const { link, lane, along } = here;
  if (link.path.length - link.to.reach - along < TOO_LATE) return null;
  const bus = busLaneOf(link);
  let wanted = pullOver ? (mayStopAtKerb(link) ? [0] : []) : plan?.announced && plan.link === link ? lanesFor(link, plan.exit) : [];
  // Out of the bus lane, or not into it: cars cross it only where its line is broken.
  if (bus && along < bus.open - (lane ? BEFORE_BUS_LANE : 0)) wanted = along > bus.from - BEFORE_BUS_LANE ? [1] : [];
  if (!wanted.length || wanted.includes(lane)) return null;
  const side = wanted[0] < lane ? 1 : -1;
  const done = laneChange.isReady(time, side);
  if (!done.mirror) return 'mirror';
  if (driver.signal !== side) return side < 0 ? 'signalLeft' : 'signalRight';
  if (!done.shoulder) return side < 0 ? 'lookLeft' : 'lookRight';
  if (bus && side > 0 && along < bus.open) return null;
  if (!laneIsFree(car, link, wanted[0], cars, 2)) return 'laneTaken';
  return side < 0 ? 'changeLeft' : 'changeRight';
}

/** The steps before a turn, or before stopping at the end of the test */
function forTurn(exam: Exam, car: CarState, driver: Driver): Advice | null {
  const { plan, pullOver, junction, time, town } = exam;
  if (pullOver) {
    // On a street with a cycle lane, and where a sign forbids stopping, one drives on.
    const here = laneOf(car, town.network);
    if (here && (!mayStopAtKerb(here.link) || isNoStopping(town, here.link, here.along))) return null;
    if (!pullOver.mirrored) return 'mirror';
    return pullOver.signalled ? 'pullOver' : 'signalRight';
  }
  if (plan?.announced && plan.link.to.round) return atRoundabout(exam, car, driver);
  const metres = exam.metresToPlan(car);
  if (!plan?.announced || metres === null || junction.arrived) return null;
  const toLine = metres - CAR.length / 2;
  const side = TURN_SIDE[plan.turn];
  if (!side) return driver.signal && (toLine < STEPS.signal || plan.link.lanes.length > 1) ? 'signalOff' : null;
  const done = junction.observation.isReady(time, side);
  if (toLine < STEPS.mirror && !done.mirror) return 'mirror';
  if (toLine < STEPS.signal && driver.signal !== side) return side < 0 ? 'signalLeft' : 'signalRight';
  if (toLine < STEPS.slow && car.speed * 3.6 > TURN_SPEED + 5) return 'slowForTurn';
  if (toLine < STEPS.shoulder && !done.shoulder) return side < 0 ? 'lookLeft' : 'lookRight';
  return null;
}

/** On the way to a roundabout, without a signal; then around the island, and in time out of it */
function atRoundabout(exam: Exam, car: CarState, driver: Driver): Advice | null {
  const { junction, time } = exam;
  const { link, exit } = exam.plan!;
  const done = junction.roundabout.isReady(time);
  if (junction.arrived === link) {
    const { way, ...steps } = ringWay(link, exit);
    const { along } = way.project(car);
    if (along < steps.signal) return driver.signal ? 'signalOffRing' : null;
    if (driver.signal !== 1) return 'signalRight';
    if (!done.mirror) return 'mirror';
    return done.shoulder || along > steps.leave ? null : 'lookRight';
  }
  const metres = exam.metresToPlan(car);
  if (junction.arrived || metres === null) return null;
  const toLine = metres - CAR.length / 2;
  if (toLine < STEPS.signal && driver.signal) return 'signalOffRing';
  if (toLine < STEPS.mirror && !done.mirror) return 'mirror';
  return toLine < STEPS.slow && car.speed * 3.6 > TURN_SPEED + 5 ? 'slowForTurn' : null;
}
