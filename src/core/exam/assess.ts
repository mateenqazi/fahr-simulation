import { forward, type CarState, type Vehicle } from '../car';
import type { Conditions } from '../conditions';
import type { Point } from '../town';
import type { FaultId } from './faults';

/** What was around the car at the moment of a fault */
export interface Situation {
  car: CarState;
  cars: readonly (Vehicle & { readonly model?: string; readonly actor?: number })[];
  people: readonly Point[];
  conditions: Conditions;
  /** km/h */
  limit: number;
  /** How often this fault was already noted in this drive */
  before: number;
  side?: -1 | 1;
}

export interface Assessment {
  /** 1 is a usual minor fault; 0.5 disturbed nobody; 2 was dangerous */
  weight: number;
  serious: boolean;
  /** Why the fault counts more or less than usual */
  reason?: string;
  cyclist?: Situation['cars'][number];
}

/** Metres in which somebody notices what the driver does */
const NOTICED = 45;
const NEAR = 25;
/** Metres in which a cyclist beside the car is in danger */
const BESIDE = 3.5;

const FOR_OTHERS = new Set<FaultId>(['signal', 'signalWrong', 'laneSignal', 'pullOver', 'mirror', 'mirrorEarly', 'mirrorLate', 'pullOverMirror']);
const SHOULDER = new Set<FaultId>(['shoulder', 'shoulderEarly', 'shoulderLate', 'shoulderWrong', 'laneShoulder']);

/** The same fault is not always equally bad: it depends on who is near, on the road and on the weather. */
export function assess(id: FaultId, serious: boolean, { car, cars, people, conditions, limit, before, side }: Situation): Assessment {
  if (serious) return { weight: 5, serious };
  const far = (p: Point) => Math.hypot(p.x - car.x, p.z - car.z);
  const cyclist = cars.find((c) => c.model === 'cyclist' && inBlindSpot(car, c, side));
  if (SHOULDER.has(id) && cyclist) return { weight: 5, serious: true, cyclist, reason: 'A cyclist was alongside or approaching on the side of your manoeuvre.' };
  if (id === 'speed') {
    if (people.some((p) => far(p) < NEAR)) return { weight: 2, serious, reason: 'People were close to the road.' };
    if (limit <= 30) return { weight: 2, serious, reason: 'It happened in a 30 km/h zone, where children may play.' };
    if (conditions.weather !== 'clear') return { weight: 2, serious, reason: conditions.weather === 'rain' ? 'The road was wet.' : 'You could not see far in the fog.' };
  }
  if (id === 'distance' && conditions.weather === 'rain') return { weight: 2, serious, reason: 'The road was wet.' };
  if (id === 'lights' && conditions.daytime === 'night') return { weight: 2, serious, reason: 'It was night.' };
  if (id === 'kerb' && Math.abs(car.speed) > 25 / 3.6) return { weight: 2, serious, reason: 'You were fast when you touched the kerb.' };
  if (before >= 2) return { weight: 1.5, serious, reason: 'You made this fault several times.' };
  if (FOR_OTHERS.has(id) && !cars.some((c) => far(c) < NOTICED) && !people.some((p) => far(p) < NEAR)) return { weight: 0.5, serious, reason: 'Nobody was near.' };
  return { weight: 1, serious };
}

/** Local coordinates at manoeuvre onset. A distant follower or the opposite flank is not a blind-spot conflict. */
function inBlindSpot(car: CarState, rider: Vehicle, side?: -1 | 1) {
  const f = forward(car.heading);
  const dx = rider.x - car.x, dz = rider.z - car.z;
  const ahead = dx * f.x + dz * f.z;
  const right = dz * f.x - dx * f.z;
  const across = side ? right * side : Math.abs(right);
  const direction = Math.cos(rider.heading - car.heading);
  const closing = rider.speed * direction - car.speed;
  const lateralSpeed = Math.sin(rider.heading - car.heading) * rider.speed * Math.sign(right);
  // A parallel rider alongside is already exposed. Farther back, require a closing path within 1.5 s.
  return direction > 0.5 && across > 0.6 && across < BESIDE && lateralSpeed <= 1
    && ahead < 2.5 && (ahead >= -4 || (ahead > -9 && ahead + 1.5 * closing >= -2));
}
