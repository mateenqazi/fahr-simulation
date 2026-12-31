import { angleBetween, type Pose } from '../town';
import type { FaultId } from './faults';
import type { Frame } from './Recorder';

const STOP = new Set<FaultId>(['red', 'stop', 'zebra', 'giveWay', 'turnPerson', 'passengerDanger', 'busOvertake']);

/** An earlier stop along the recorded approach. The other road users keep their original tracks.
 * No assumed reaction by other drivers or claim that this is a safe route through the junction. */
export function brakingExample(id: FaultId, time: number, grip: number, frames: readonly Frame[]) {
  if (!STOP.has(id) || !(grip > 0) || frames.length < 2) return;
  let end = frames.length - 1;
  while (end >= 0 && frames[end].time > time) end--;
  if (end < 1) return;
  const deceleration = 3.5 * grip;
  const distance = new Array<number>(end + 1);
  distance[end] = 0;
  for (let i = end - 1; i >= 0; i--) {
    const a = frames[i], b = frames[i + 1];
    const step = Math.hypot(b.x - a.x, b.z - a.z);
    const dt = b.time - a.time;
    if (dt <= 0 || dt > .3 || a.speed < 0 || b.speed < 0 || step > Math.max(a.speed, b.speed) * dt + .5) return;
    distance[i] = distance[i + 1] + step;
    const braking = a.speed ** 2 / (2 * deceleration);
    // Leave at least two metres before the recorded event. Begin one reaction second earlier.
    if (a.speed < 1 || distance[i] < 2 + braking + a.speed) continue;
    const pose = (now: number): Pose | undefined => {
      if (now < a.time) return;
      const elapsed = now - a.time;
      const slowing = Math.min(a.speed / deceleration, Math.max(0, elapsed - 1));
      const remaining = distance[i] - a.speed * Math.min(elapsed, 1) - slowing * (a.speed - deceleration * slowing / 2);
      let n = i;
      while (n + 1 < end && distance[n + 1] >= remaining) n++;
      const from = frames[n], to = frames[n + 1];
      const ratio = (distance[n] - remaining) / (distance[n] - distance[n + 1] || 1);
      return { x: from.x + ratio * (to.x - from.x), z: from.z + ratio * (to.z - from.z),
        heading: from.heading + ratio * angleBetween(from.heading, to.heading) };
    };
    return { pose, start: a.time, stop: a.time + 1 + a.speed / deceleration, metres: a.speed + braking };
  }
}
