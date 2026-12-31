import type { ContactReview } from './contactReview';
import { forward, type Vehicle } from '../car';
import { gripOf, type Conditions } from '../conditions';
import type { Fault, FaultId } from './faults';
import type { Driver, Side } from './types';

/** Simulator policy, not an official scoring schedule. Distances are metres, times seconds, speeds m/s. */
export const POLICY = 'sim-1';
export interface Measurements {
  duration?: number;
  thresholdSeconds?: number;
  thresholdKmh?: number;
  availableMetres?: number;
  stoppingMetres?: number;
  arrivalSeconds?: number;
  light?: 'red' | 'yellow';
  stopped?: boolean;
  cutIn?: boolean;
  graceSeconds?: number;
  minimumMetres?: number;
  lateralMetres?: number;
  longitudinalMetres?: number;
  windowSeconds?: number;
  side?: Side;
}

export interface Decision {
  policy: string;
  rule: FaultId;
  occurred: number;
  detected: number;
  control: string;
  speed: number;
  limit: number;
  grip: number;
  weather: Conditions['weather'];
  daytime: Conditions['daytime'];
  driver?: Driver;
  measurements: Measurements;
  other?: ReturnType<typeof relativeMotion>;
  gap?: { metres: number; seconds: number };
  looked?: number;
  note?: string;
  prior: number;
  actor?: number;
  contact?: ContactReview;
}

/** Constant-velocity projection for context only. Centre separation is not collision clearance. */
export function relativeMotion(car: Vehicle, other: Vehicle) {
  const f = forward(car.heading), g = forward(other.heading);
  const x = other.x - car.x, z = other.z - car.z;
  const vx = g.x * other.speed - f.x * car.speed, vz = g.z * other.speed - f.z * car.speed;
  const vv = vx * vx + vz * vz;
  const dot = x * vx + z * vz;
  const range = Math.hypot(x, z);
  const seconds = vv ? Math.max(0, Math.min(3, -dot / vv)) : 0;
  return {
    ahead: x * f.x + z * f.z, right: z * f.x - x * f.z,
    speed: other.speed, range, closing: range ? -dot / range : 0,
    nearest: Math.hypot(x + vx * seconds, z + vz * seconds), seconds,
  };
}

export function decisionFor(fault: Fault, conditions: Conditions, prior: number, measurements: Measurements,
  driver?: Driver, other?: Vehicle): Decision {
  const { place, id, time, gap, looked, note } = fault;
  return {
    policy: POLICY, rule: id, occurred: place.time, detected: time, prior,
    speed: place.speed, limit: place.limit, control: place.link.arrival.control,
    weather: conditions.weather, daytime: conditions.daytime, grip: gripOf(conditions),
    driver: driver && { signal: driver.signal, look: driver.look, mirror: driver.mirror,
      lights: driver.lights, wipers: driver.wipers, unproven: !!driver.unproven },
    measurements: { ...measurements }, gap: gap && { ...gap }, looked, note,
    actor: fault.other, other: other && relativeMotion(place, other),
  };
}
