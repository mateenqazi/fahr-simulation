import { forward, type Vehicle } from '../core/car';
import type { Point } from '../core/town';

/** Metres per second in air of about 20 °C */
const SOUND = 343;

/** -1 left of the listener, 1 right */
export const sideOf = (listener: Vehicle, { x, z }: Point) => {
  const [dx, dz] = [x - listener.x, z - listener.z];
  return (dx * Math.cos(listener.heading) + dz * Math.sin(listener.heading)) / Math.max(1, Math.hypot(dx, dz));
};

/** By how much a tone sounds higher (above 1) or lower, because both vehicles move towards or away from each other */
export function dopplerOf(listener: Vehicle, source: Vehicle) {
  const [dx, dz] = [source.x - listener.x, source.z - listener.z];
  const far = Math.max(1, Math.hypot(dx, dz));
  /** Speed along the line from the listener to the source */
  const along = ({ heading, speed }: Vehicle) => (speed * (forward(heading).x * dx + forward(heading).z * dz)) / far;
  return (SOUND + along(listener)) / (SOUND + along(source));
}
