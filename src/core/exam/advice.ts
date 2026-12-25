import { CAR, carPoint, type CarState } from '../car';
import { needsLights, needsWipers } from '../conditions';
import type { Pedestrians } from '../pedestrians';
import { lightState } from '../town';
import type { Exam } from './Exam';
import { TURN_SIDE } from './route';
import type { Driver } from './types';

/** What a driving instructor would say at this moment. */
export type Advice =
  | 'handbrake' | 'tooFast' | 'person' | 'redLight' | 'stopSign' | 'giveWay' | 'lights' | 'wipers' | 'wipersOff'
  | 'mirror' | 'signalLeft' | 'signalRight' | 'signalOff' | 'slowForTurn' | 'lookLeft' | 'lookRight' | 'pullOver';

/** The same tolerance in km/h as in the test */
const TOLERANCE = 4;
/** km/h that are right for a turn */
export const TURN_SPEED = 15;
/** Metres before a junction from which each step makes sense: first the mirror, then the signal, then the shoulder */
const FROM = { mirror: 60, signal: 50, slow: 25, shoulder: 14 };

/** Metres after which a car stands that begins to brake softly in about a second */
const stopWay = (speed: number) => speed * 1.2 + (speed * speed) / 6 + 6;

/** The most important thing to do now, or null when everything is fine. */
export function adviceFor(exam: Exam, car: CarState, driver: Driver, pedestrians?: Pedestrians): Advice | null {
  const { town, conditions } = exam;
  const kmh = Math.abs(car.speed) * 3.6;
  if (car.handbrake) return 'handbrake';
  if (car.reverse) return null;
  if (kmh > town.network.limitAt(car) + TOLERANCE) return 'tooFast';
  if (pedestrians && pedestrians.distanceToStop(car) < stopWay(car.speed)) return 'person';
  return atJunction(exam, car) ?? equipment() ?? forTurn(exam, car, driver);

  function equipment(): Advice | null {
    if (needsLights(conditions) && !driver.lights) return 'lights';
    if (needsWipers(conditions) !== driver.wipers) return driver.wipers ? 'wipersOff' : 'wipers';
    return null;
  }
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

/** The steps before a turn, or before stopping at the end of the test */
function forTurn(exam: Exam, car: CarState, driver: Driver): Advice | null {
  const { plan, pullOver, junction, time } = exam;
  if (pullOver) {
    if (!pullOver.mirrored) return 'mirror';
    return pullOver.signalled ? 'pullOver' : 'signalRight';
  }
  const metres = exam.metresToPlan(car);
  if (!plan?.announced || metres === null || junction.arrived) return null;
  const toLine = metres - CAR.length / 2;
  const side = TURN_SIDE[plan.turn];
  if (!side) return driver.signal && toLine < FROM.signal ? 'signalOff' : null;
  const done = junction.observation.isReady(time, side);
  if (toLine < FROM.mirror && !done.mirror) return 'mirror';
  if (toLine < FROM.signal && driver.signal !== side) return side < 0 ? 'signalLeft' : 'signalRight';
  if (toLine < FROM.slow && car.speed * 3.6 > TURN_SPEED + 5) return 'slowForTurn';
  if (toLine < FROM.shoulder && !done.shoulder) return side < 0 ? 'lookLeft' : 'lookRight';
  return null;
}
