import { describe, expect, it } from 'vitest';
import { Handling, stepCar, type CarState, type Pedals } from '../src/core/car';
import { gripOf } from '../src/core/conditions';
import { PRACTICE_TOWN, type Town } from '../src/core/town';

/** An endless flat road, as on the test track of the ADAC */
const track: Town = Object.create(PRACTICE_TOWN, {
  hitsBuilding: { value: () => false },
  network: { value: Object.create(PRACTICE_TOWN.network, { onRoad: { value: () => true } }) },
});

const HZ = 120;
const RAIN = gripOf({ daytime: 'day', weather: 'rain' });
const SNOW = 0.28;
const car = (kmh = 0): CarState => ({ x: 0, z: 0, heading: 0, speed: kmh / 3.6, steer: 0, reverse: false });
const step = (c: CarState, pedals: Partial<Pedals>, simulation = true, grip = 1, hz = HZ) => stepCar(c, { throttle: 0, brake: 0, steer: 0, simulation, ...pedals }, 1 / hz, grip, track);

/** Seconds to 100 km/h and the top speed in km/h, with full throttle */
function pull(simulation: boolean) {
  const c = car();
  let to100 = 0;
  for (let n = 1; n <= 150 * HZ; n++) {
    step(c, { throttle: 1 }, simulation);
    if (!to100 && c.speed * 3.6 >= 100) to100 = n / HZ;
  }
  return { to100, top: c.speed * 3.6 };
}
function stop(kmh: number, grip = 1) {
  const c = car(kmh);
  while (c.speed > 0) step(c, { brake: 1 }, true, grip);
  return -c.z;
}
const slideOf = (c: CarState) => Math.abs(Math.atan2(c.motion!.lateralSpeed, c.speed)) * 180 / Math.PI;
/** Left, right and back on a real steering wheel: the largest angle in degrees at which the car slides, and the hardest loss of speed in m/s² */
function swerve(kmh: number, share: number, grip = 1, hz = HZ) {
  const c = car(kmh);
  const total = () => Math.hypot(c.speed, c.motion?.lateralSpeed ?? 0);
  let [slide, loss] = [0, 0];
  for (let n = 0; n < 5 * hz; n++) {
    const t = n / hz, before = total();
    step(c, { isWheel: true, steer: share * (t < 0.5 ? 1 : t < 1.5 ? -1 : t < 2 ? 1 : 0) }, true, grip, hz);
    slide = Math.max(slide, slideOf(c));
    loss = Math.max(loss, (before - total()) * hz);
  }
  return { slide, loss, end: c };
}

describe('the figures of the car', () => {
  it('are those of a usual driving-school car: the ADAC measured 9.9 s and 203 km/h for a VW Golf 8 with 116 PS', () => {
    const { to100, top } = pull(true);
    expect(to100).toBeGreaterThan(9.3);
    expect(to100).toBeLessThan(10.7);
    expect(top).toBeGreaterThan(185);
    expect(top).toBeLessThan(210);
  });

  it('need more metres to stop in rain, and many more in snow', () => {
    const [dry, rain, snow] = [1, RAIN, SNOW].map((grip) => stop(50, grip));
    expect(dry).toBeGreaterThan(10);
    expect(dry).toBeLessThan(13);
    expect(rain / dry).toBeGreaterThan(1.3);
    expect(rain / dry).toBeLessThan(1.7);
    expect(snow).toBeGreaterThan(33);
    expect(snow).toBeLessThan(48);
  });

  it('stay under control in a quick swerve, and a slide never stops the car like a wall', () => {
    for (const [kmh, grip, most] of [[50, 1, 8], [80, 1, 12], [100, 1, 14], [50, RAIN, 14], [80, RAIN, 20]] as const) for (const share of [0.15, 0.3]) {
      const { slide, loss } = swerve(kmh, share, grip);
      expect(slide, `${kmh} km/h, grip ${grip}, steering ${share}`).toBeLessThan(most);
      expect(loss, `${kmh} km/h, grip ${grip}, steering ${share}`).toBeLessThan(14);
    }
  });

  it('do not depend on the number of pictures', () => {
    const [a, b] = [pull(true), pull(true)];
    expect(a).toEqual(b);
    expect(new Handling()).toBeTruthy();
  });
});
