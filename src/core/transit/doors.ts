import { forward, type Vehicle } from '../car/geometry';
import { SPECIAL_MODELS, TRAM_PARTS } from '../car/models';
import type { Pose } from '../town/geometry';

/** A door on the right side of a stiff part of a vehicle. `z` is measured from the middle of the part to its back, in metres. */
export interface Door { part: number; z: number }

/** The doors of a tram part of this length; `nose` is -1 at the front of the tram, 1 at its back and 0 in the middle. */
export function tramDoors(long: number, nose: -1 | 0 | 1): number[] {
  if (!nose) return [0];
  const [front, back] = [-1, 1].map((end) => end * (long / 2 - (end === nose ? 0 : 0.25)));
  const from = front + (nose < 0 ? 1.6 : 0.35), to = back - (nose > 0 ? 1.6 : 0.35);
  return [0.2, 0.75].map((share) => from + (to - from) * share);
}

const last = TRAM_PARTS.length - 1;
/** From the front to the back. Their places are those of our own models, not of a real type. */
export const DOORS: Record<'bus' | 'tram', readonly Door[]> = {
  bus: [-SPECIAL_MODELS.bus.length / 2 + 1.1, 0.6].map((z) => ({ part: 0, z })),
  tram: TRAM_PARTS.flatMap((long, part) => tramDoors(long, part === 0 ? -1 : part === last ? 1 : 0).map((z) => ({ part, z }))),
};
/** Metres between the leaves of an open door */
export const DOOR_WIDTH = 1.2;

/** The place `out` metres outside of a door, looking away from the vehicle. The door moves with its own part, also in a bend. */
export function besideDoor(vehicle: Vehicle, { part, z }: Door, out = 0): Pose {
  const body = vehicle.parts?.[part] ?? vehicle;
  const f = forward(body.heading);
  const right = (vehicle.size?.width ?? 2.4) / 2 + out;
  return { x: body.x - f.x * z - f.z * right, z: body.z - f.z * z + f.x * right, heading: body.heading + Math.PI / 2 };
}

/** Metres from the middle of a standing vehicle forward to each of its doors, on a straight road */
export function doorsAhead(kind: 'bus' | 'tram'): number[] {
  if (kind === 'bus') return DOORS.bus.map(({ z }) => -z);
  const middles = TRAM_PARTS.map((long, k) => SPECIAL_MODELS.tram.length / 2 - TRAM_PARTS.slice(0, k).reduce((sum, l) => sum + l, 0) - long / 2);
  return DOORS.tram.map(({ part, z }) => middles[part] - z);
}
