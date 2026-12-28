import { describe, expect, it } from 'vitest';
import { stepCar, type CarState, type Pedals } from '../src/core/car';
import { gripOf, type Conditions } from '../src/core/conditions';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { driveInTraffic } from './helpers/trafficDrive';

const DT = 1 / 120;
const DRY = 1;
const WET = gripOf({ daytime: 'day', weather: 'rain' });
const car = (more: Partial<CarState> = {}): CarState => ({ x: 102, z: 280, heading: 0, speed: 0, steer: 0, reverse: false, ...more });

/** Brakes until the car stands. */
function stop(kmh: number, pedals: Partial<Pedals>, grip: number) {
  const c = car({ speed: kmh / 3.6 });
  let abs = false;
  while (c.speed > 0) {
    stepCar(c, { throttle: 0, brake: 0, steer: 0, ...pedals }, DT, grip);
    abs ||= c.abs !== undefined;
  }
  return { metres: Math.hypot(c.x - 102, c.z - 280), abs, turned: c.heading, end: c };
}

describe('wet road', () => {
  it('needs a longer way to stop', () => {
    const [dry, wet] = [stop(50, { brake: 1 }, DRY), stop(50, { brake: 1 }, WET)];
    expect(dry.metres).toBeGreaterThan(10);
    expect(dry.metres).toBeLessThan(14);
    expect(wet.metres / dry.metres).toBeGreaterThan(1.4);
    expect(wet.metres / dry.metres).toBeLessThan(1.8);
  });
  it('ABS works for a full brake, not for a normal one, and is off when the car stands', () => {
    expect(stop(50, { brake: 1 }, WET).abs).toBe(true);
    expect(stop(50, { brake: 0.5 }, WET).abs).toBe(false);
    expect(stop(50, { brake: 0.5 }, DRY).abs).toBe(false);
    expect(stop(50, { brake: 1 }, WET).end.abs).toBeUndefined();
  });
  it('the car can still be steered while ABS works, but less than on a dry road', () => {
    const [dry, wet] = [stop(50, { brake: 1, steer: 1 }, DRY), stop(50, { brake: 1, steer: 1 }, WET)];
    expect(wet.turned).toBeGreaterThan(0.05);
    const early = (grip: number) => {
      const c = car({ speed: 14 });
      for (let t = 0; t < 0.8; t += DT) stepCar(c, { throttle: 0, brake: 1, steer: 1 }, DT, grip);
      return c.heading;
    };
    expect(early(WET)).toBeLessThan(early(DRY));
    expect(dry.turned).toBeGreaterThan(0);
  });
  it('the car speeds up less', () => {
    const after = (grip: number) => {
      const c = car();
      for (let t = 0; t < 2; t += DT) stepCar(c, { throttle: 1, brake: 0, steer: 0 }, DT, grip);
      return c.speed;
    };
    expect(after(WET)).toBeLessThan(after(DRY) * 0.96);
  });
});

describe('a careful driver', () => {
  const weathers: Conditions[] = [{ daytime: 'night', weather: 'rain' }, { daytime: 'day', weather: 'fog' }, { daytime: 'evening', weather: 'clear' }];
  it('passes in rain, fog and in the dark', () => {
    for (const conditions of weathers)
      for (let seed = 1; seed <= 8; seed++)
        expect({ conditions, ...driveInTraffic(seed, {}, conditions) }).toEqual({ conditions, seed, faults: [], finished: true, passed: true });
  });
  it('gets faults without lights and wipers', () => {
    const { faults } = driveInTraffic(2, { equipment: false }, weathers[0]);
    expect(faults).toContain('lights');
    expect(faults).toContain('wipers');
  });
  it('gets a fault for each missing look', () => {
    expect(driveInTraffic(3, { mirror: false }).faults).toContain('mirror');
    // A short test: after more turns without a mirror, it would end before the last stop.
    expect(driveInTraffic(3, { mirror: false }, undefined, 0.5).faults).toContain('pullOverMirror');
    expect(driveInTraffic(3, { look: false }).faults).toContain('shoulder');
  });
});

describe('the wheels of other cars', () => {
  it('turn into the bend, smoothly, and are straight on a straight road', () => {
    const traffic = new Traffic(seeded(3));
    const step = 1 / 60;
    const seen = { left: 0, right: 0 };
    let before = traffic.cars.map((c) => ({ steer: c.steer, heading: c.heading }));
    for (let t = 0; t < 120; t += step) {
      traffic.update(step, t, null);
      traffic.cars.forEach((c, n) => {
        expect(Math.abs(c.steer - before[n].steer)).toBeLessThan(0.02);
        const turned = Math.atan2(Math.sin(c.heading - before[n].heading), Math.cos(c.heading - before[n].heading));
        expect(Math.abs(turned)).toBeLessThan(0.05);
        const { turn, distance } = c.approach;
        if (c.isInJunction && Math.abs(c.steer) > 0.15) {
          expect(Math.sign(c.steer)).toBe(turn === 'right' ? 1 : -1);
          seen[turn === 'right' ? 'right' : 'left']++;
        }
        if (!c.isInJunction && distance > 8 && distance < 60 && c.speed > 5) expect(Math.abs(c.steer)).toBeLessThan(0.02);
        expect(PRACTICE_TOWN.network.onRoad(c)).toBe(true);
      });
      before = traffic.cars.map((c) => ({ steer: c.steer, heading: c.heading }));
    }
    expect(seen.left).toBeGreaterThan(50);
    expect(seen.right).toBeGreaterThan(50);
  });
});
