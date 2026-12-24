import type { Vehicle } from '../core/car';
import type { Pedestrians } from '../core/pedestrians';
import type { Traffic } from '../core/traffic';

export interface Contact {
  kind: 'car' | 'person';
  other: { readonly x: number; readonly z: number };
}

/** Whom does this car touch? */
export function touching(car: Vehicle, traffic: Traffic, pedestrians: Pedestrians): Contact | null {
  const other = traffic.hit(car);
  if (other) return { kind: 'car', other };
  const person = pedestrians.hit(car);
  return person ? { kind: 'person', other: person } : null;
}

const distance = (car: Vehicle, { other }: Contact) => Math.hypot(car.x - other.x, car.z - other.z);

/** Did the car touch the same one before, and is it now farther away? */
export function isLeaving(before: Vehicle, now: Vehicle, contact: Contact, traffic: Traffic, pedestrians: Pedestrians) {
  return touching(before, traffic, pedestrians)?.other === contact.other && distance(now, contact) > distance(before, contact);
}
