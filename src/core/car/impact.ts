import { forward, type CarState, type Vehicle } from './geometry';

export interface Impact { surface?: 'tree' | 'signal' | 'post' | 'fixture' | 'platform' | 'person'; strength: number; side: number; forward: number; glass: number }

/** Approximate the closing speed along the contact normal. Glancing contact transfers less energy. */
export function impact(car: CarState, other?: Pick<Vehicle, 'x' | 'z'> & Partial<Vehicle>): Impact {
  const f = forward(car.heading), o = forward(other?.heading ?? 0);
  const dx = other ? other.x - car.x : f.x * Math.sign(car.speed);
  const dz = other ? other.z - car.z : f.z * Math.sign(car.speed);
  const distance = Math.hypot(dx, dz) || 1;
  const front = (f.x * dx + f.z * dz) / distance;
  const side = (f.x * dz - f.z * dx) / distance;
  const closing = Math.max(0, car.speed * front + (car.motion?.lateralSpeed ?? 0) * side
    - (other?.speed ?? 0) * (o.x * dx + o.z * dz) / distance);
  // Visual damage only. These thresholds are illustrative, not glass failure predictions.
  const severity = closing * Math.max(0, front);
  return { strength: Math.min(1, closing / 13), side, forward: front, glass: severity < 8 ? 0 : severity < 14 ? 1 : 2 };
}
