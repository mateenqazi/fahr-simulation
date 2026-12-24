import { describe, expect, it } from 'vitest';
import { maxSteer, stepCar, type CarState, type Pedals } from '../src/core/car';

const DT = 1 / 60;
const car = (more: Partial<CarState> = {}): CarState => ({ x: 102, z: 250, heading: 0, speed: 0, steer: 0, reverse: false, ...more });
const run = (state: CarState, pedals: Partial<Pedals>, seconds: number) => {
  let crashed = false;
  for (let t = 0; t < seconds; t += DT) crashed = stepCar(state, { throttle: 0, brake: 0, steer: 0, ...pedals }, DT) || crashed;
  return crashed;
};

describe('car', () => {
  it('drives north and turns right to the east', () => {
    const c = car();
    run(c, { throttle: 1 }, 2);
    expect(c.z).toBeLessThan(250);
    expect(c.x).toBe(102);
    run(c, { steer: 1 }, 0.5);
    expect(c.heading).toBeGreaterThan(0);
    expect(c.x).toBeGreaterThan(102);
  });
  it('brakes to a stop and does not roll back', () => {
    const c = car({ speed: 14 });
    run(c, { brake: 1 }, 3);
    expect(c.speed).toBe(0);
  });
  it('drives backwards in reverse gear', () => {
    const c = car({ reverse: true });
    run(c, { throttle: 1 }, 2);
    expect(c.speed).toBeLessThan(0);
    expect(c.z).toBeGreaterThan(250);
  });
  it('steers less at high speed', () => expect(maxSteer(25)).toBeLessThan(maxSteer(5)));
  it('stops at a house', () => {
    const c = car({ heading: Math.PI / 2, speed: 10 });
    expect(run(c, { throttle: 1 }, 2)).toBe(true);
    expect(c.speed).toBeLessThan(0.1);
  });
});
