import type { Vehicle } from '../core/car';
import type { Pedestrian, Pedestrians, Stroller, Strollers } from '../core/pedestrians';
import { TrafficCar, type Traffic } from '../core/traffic';

export type Contact =
  | { kind: 'person'; other: Pedestrian | Stroller }
  | { kind: 'car' | 'cyclist' | 'house'; other: Vehicle };

const isBarrier = (v: Vehicle) => v.speed === 0 && (v.size?.length ?? 0) > 9 && !(v instanceof TrafficCar);

/** Whom does this car touch? */
export function touching(car: Vehicle, traffic: Traffic, pedestrians: Pedestrians, strollers?: Strollers): Contact | null {
  const other = traffic.hit(car);
  // Barriers of roadworks have no wheels: they count like a wall.
  if (other) return { kind: other instanceof TrafficCar && other.model === 'cyclist' ? 'cyclist' : isBarrier(other) ? 'house' : 'car', other };
  const person = pedestrians.hit(car) ?? strollers?.hit(car);
  return person ? { kind: 'person', other: person } : null;
}

const distance = (car: Vehicle, { other }: Contact) => Math.hypot(car.x - other.x, car.z - other.z);

/** Did the car touch the same one before, and is it now farther away? */
export function isLeaving(before: Vehicle, now: Vehicle, contact: Contact, traffic: Traffic, pedestrians: Pedestrians, strollers?: Strollers) {
  return touching(before, traffic, pedestrians, strollers)?.other === contact.other && distance(now, contact) > distance(before, contact);
}
