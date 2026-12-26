import { describe, expect, it } from 'vitest';
import { Handling, stepCar, type CarState, type Pedals } from '../src/core/car';
import { atRest } from '../src/core/car/dynamics';
import { PRACTICE_TOWN, type Town } from '../src/core/town';
import { Suspension } from '../src/render/Suspension';

// A flat test track isolates tyre behaviour from traffic, buildings and junctions.
const track = (onRoad = (_p: { x: number }) => true): Town => {
  const town = Object.create(PRACTICE_TOWN);
  town.hitsBuilding = () => false;
  town.network = Object.assign(Object.create(PRACTICE_TOWN.network), { onRoad });
  return town;
};
const asphalt = track();
const car = (speed = 0): CarState => ({ x: 0, z: 0, heading: 0, speed, steer: 0, reverse: false });
const rest = { throttle: 0, brake: 0, steer: 0, simulation: true };
function drive(c: CarState, seconds: number, inputs: Partial<Pedals> = {}, grip = 1, town = asphalt, hz = 120) {
  for (let i = 0; i < Math.round(seconds * hz); i++)
    stepCar(c, { ...rest, ...inputs }, 1 / hz, grip, town);
}

describe('automatic hatchback', () => {
  it('starts in simulation mode, holds on the brake and creeps in the selected direction', () => {
    const c = car();
    const controls = new Handling();
    expect(controls.update(1 / 120, { throttle: 0, brake: 0, steer: 0 }, c).simulation).toBe(true);
    drive(c, 2, { brake: 0.3 });
    expect(c.speed).toBe(0);
    drive(c, 8);
    expect(c.speed).toBeGreaterThan(1);
    expect(c.speed).toBeLessThan(2);
    drive(c, 2, { brake: 1 });
    c.reverse = true;
    drive(c, 2);
    expect(c.speed).toBeLessThan(-0.4);
    expect(c.motion?.gear).toBe(-1);
  });

  it('interrupts torque on a shift, drops rpm and decelerates on overrun', () => {
    const c = car();
    let before = 0, reduced = false;
    for (let i = 0; i < 1200 && (c.motion?.gear ?? 1) === 1; i++) {
      before = c.motion?.rpm ?? 0;
      drive(c, 1 / 120, { throttle: 1 });
    }
    expect(c.motion?.gear).toBe(2);
    for (let i = 0; i < 60; i++) {
      drive(c, 1 / 120, { throttle: 1 });
      reduced ||= c.motion!.load < 0.5;
    }
    expect(reduced).toBe(true);
    expect(c.motion!.rpm).toBeLessThan(before);
    const v = c.speed;
    drive(c, 2);
    expect(c.speed).toBeLessThan(v - 0.5);
  });

  it('transfers load forward and needs more stopping distance on wet asphalt', () => {
    const stop = (grip: number) => {
      const c = car(50 / 3.6);
      drive(c, 0.1, { brake: 1 }, grip);
      expect(c.abs).toBeDefined();
      expect(c.motion!.frontLoad).toBeGreaterThan(atRest().frontLoad);
      drive(c, 4, { brake: 1 }, grip);
      expect(c.speed).toBe(0);
      expect(c.abs).toBeUndefined();
      return -c.z;
    };
    const dry = stop(1), wet = stop(0.62);
    expect(dry).toBeGreaterThan(10);
    expect(dry).toBeLessThan(15);
    expect(wet).toBeGreaterThan(dry * 1.4);
  });

  it('shares grip between steering and braking and retains yaw after centring', () => {
    const turn = car(18), brake = car(18);
    const input = { isWheel: true, steer: 0.25 };
    drive(turn, 0.25, input);
    drive(brake, 0.25, { ...input, brake: 1 });
    expect(turn.motion!.yawRate).toBeGreaterThan(brake.motion!.yawRate);
    expect(turn.motion!.slip).toBeGreaterThan(0);
    drive(turn, 0.075, { isWheel: true });
    expect(turn.steer).toBe(0);
    expect(turn.motion!.yawRate).toBeGreaterThan(0);
  });

  it('samples each wheel and feels extra drag on a soft shoulder', () => {
    const a = car(12), b = car(12);
    drive(a, 1);
    drive(b, 1, {}, 1, track(p => p.x <= 0));
    expect(b.motion!.roughness).toBe(0.5);
    expect(b.motion!.roadRoll).toBeGreaterThan(0);
    expect(b.speed).toBeLessThan(a.speed);
  });

  it('preserves the rear axle turning circle when reversing at parking speed', () => {
    const c = car(-1);
    c.reverse = true;
    c.steer = 0.6;
    drive(c, 0.5, { steer: 1 });
    expect(c.heading).toBeLessThan(0);
    expect(c.x).toBeLessThan(0);
    expect(c.motion!.yawRate / c.speed).toBeCloseTo(Math.tan(0.6) / 2.6, 6);
  });

  it('gives identical trajectories at 30, 60 and 120 Hz', () => {
    const runs = [30, 60, 120].map(hz => {
      const c = car();
      drive(c, 6, { throttle: 0.8, steer: 0.12 }, 0.62, asphalt, hz);
      drive(c, 2, { brake: 0.6 }, 0.62, asphalt, hz);
      return c;
    });
    expect(runs[0]).toEqual(runs[1]);
    expect(runs[0]).toEqual(runs[2]);
  });

  it('uses measured forces for body movement even with the wheels straight', () => {
    const s = new Suspension(), c = car(14);
    c.motion = { ...atRest(), longitudinal: -6, lateral: 3 };
    for (let i = 0; i < 60; i++) s.update(1 / 60, c);
    expect(s.pitch).toBeLessThan(-0.02);
    expect(s.roll).toBeGreaterThan(0.01);
  });
});
