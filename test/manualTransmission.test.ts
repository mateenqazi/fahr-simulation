import { expect, it, vi } from 'vitest';
import { type CarState, type Pedals, stepCar } from '../src/core/car';
import { gearLabel, manualGearbox, selectGear } from '../src/core/car/powertrain';
import { START } from '../src/core/exam';
import { isRecordOfSession } from '../src/core/session';
import { pedalsFrom, readSetup, Wheel } from '../src/app/wheel';

function car(gear = 0): CarState {
  return { ...START, reverse: gear === -1, manual: selectGear(manualGearbox(), gear, 0, 1) };
}

function run(c: CarState, seconds: number, inputs: Partial<Pedals> = {}, grade = 0) {
  for (let i = 0; i < Math.round(120 * seconds); i++) {
    stepCar(c, { throttle: 0, steer: 0, brake: 0, ...inputs }, 1 / 120, 1, undefined, grade);
  }
}

it('revs without accelerating in neutral or with the clutch down', () => {
  for (const gear of [0, 1, -1]) {
    const c = car(gear);
    run(c, 1, { throttle: 1, clutch: gear ? 1 : 0 });
    expect(c.speed).toBe(0);
    expect(c.motion!.rpm).toBeGreaterThan(5000);
    expect(c.motion!.rpm).toBeLessThanOrEqual(6250);
  }
});

it('has six persistent gears and refuses clutchless, over-rev and reverse shifts', () => {
  let box = manualGearbox();
  for (let gear = 1; gear <= 6; gear++) {
    expect(selectGear(box, gear, 0, .6).gear).toBe(gear - 1);
    box = selectGear(box, 'up', 0, 1);
    expect(gearLabel(box.gear)).toBe(String(gear));
  }
  expect(selectGear(box, 'up', 0, 1).gear).toBe(6);
  expect(selectGear(box, 1, 25, 1).gear).toBe(6);
  expect(selectGear(box, -1, 10, 1).gear).toBe(6);
  expect(selectGear(box, 1, -2, 1).gear).toBe(6);
  expect(selectGear(box, 'down', 20, 1).gear).toBe(5);
  expect(gearLabel(selectGear(box, 0, 20, 1).gear)).toBe('N');
  expect(gearLabel(selectGear(box, -1, 0, 1).gear)).toBe('R');
});

it.each([1, -1])('launches with a keyboard clutch in gear %i without automatic shifts', gear => {
  const c = car(gear);
  run(c, .25, { throttle: .7, clutch: 1 });
  run(c, 2, { throttle: .7 });
  expect(c.speed * gear).toBeGreaterThan(2);
  expect(c.motion?.gear).toBe(gear);
  expect(c.manual?.stalled).toBe(false);
});

it('transmits progressively more drive through the bite point', () => {
  const speeds = [.8, .55, .3].map(clutch => {
    const c = car(1);
    run(c, .4, { throttle: .8, clutch, analogClutch: true });
    return c.speed;
  });
  expect(speeds[0]).toBe(0);
  expect(speeds[1]).toBeGreaterThan(0);
  expect(speeds[2]).toBeGreaterThan(speeds[1]);
});

it('stalls when stopped in gear, stays off and restarts only when decoupled', () => {
  const c = car(1);
  run(c, 1, { brake: 1 });
  expect(c.motion?.rpm).toBe(0);
  run(c, .5, { throttle: 1 });
  expect(c.speed).toBe(0);
  expect(selectGear(c.manual!, 'restart', 0, 0).stalled).toBe(true);
  c.manual = selectGear(c.manual!, 'restart', 0, 1);
  run(c, .5, { clutch: 1 });
  expect(c.manual.stalled).toBe(false);
  expect(c.motion?.rpm).toBeCloseTo(820);
});

it('allows hill rollback in neutral and holds with the parking brake', () => {
  const c = car();
  c.handbrake = true;
  run(c, 1, {}, .07);
  expect(c.speed).toBe(0);
  c.handbrake = false;
  run(c, 1, {}, .07);
  expect(c.speed).toBeLessThan(0);
});

it('slows more under engine braking than coasting with the clutch depressed', () => {
  const a = car(2), b = car(2);
  a.speed = b.speed = 12;
  run(a, 1, { analogClutch: true, clutch: 0 });
  run(b, 1, { clutch: 1 });
  expect(a.speed).toBeLessThan(b.speed);
});

it('accepts a calibrated inverted third pedal and safely ignores a missing axis', () => {
  const axis = { axis: 0, from: 0, to: 1 };
  const setup = { id: 'wheel', steer: axis, throttle: { ...axis, axis: 1 }, brake: { ...axis, axis: 2 }, clutch: { axis: 3, from: 1, to: -1 } };
  expect(readSetup(setup)).toEqual(setup);
  expect(readSetup({ ...setup, clutch: {} })).toBeNull();
  expect(pedalsFrom([0, 0, 0], setup).clutch).toBe(0);
  expect(pedalsFrom([0, 0, 0, -1], setup).clutch).toBe(1);
  expect(pedalsFrom([0, 0, 0, 0], setup).clutch).toBeCloseTo(.48, 2);
});

it('accepts legacy drives and rejects invalid stored gearbox choices', () => {
  const session = { kind: 'free', map: 'practice', seed: 1 };
  expect(isRecordOfSession(session)).toBe(true);
  expect(isRecordOfSession({ ...session, transmission: 'manual' })).toBe(true);
  expect(isRecordOfSession({ ...session, transmission: 'invalid' })).toBe(false);
});

it('can ease forward at the bite point but stalls after an abrupt release at rest', () => {
  const c = car(1);
  run(c, 1, { clutch: .54, analogClutch: true });
  expect(c.speed).toBeGreaterThan(.1);
  expect(c.manual!.stalled).toBe(false);
  const dropped = car(1);
  run(dropped, .6, { clutch: 0, analogClutch: true });
  expect(dropped.manual!.stalled).toBe(true);
});

it('does not pull away in sixth when the clutch is released at rest', () => {
  const c = car(6);
  run(c, 1.5, { throttle: .5 });
  expect(c.manual!.stalled).toBe(true);
  expect(c.speed).toBeLessThan(1);
});

it('keeps a button-backed clutch independent of the shifter and emits one shift per press', () => {
  const events: number[] = [];
  const wheel = new Wheel(n => events.push(n));
  const buttons = Array.from({ length: 19 }, (_, i) => ({ pressed: i === 16 || i === 17, value: i === 16 || i === 17 ? 1 : 0 }));
  const device = { id: 'pedals', axes: [0, 0, 0], buttons } as unknown as Gamepad;
  const devices = vi.spyOn(Wheel, 'devices').mockReturnValue([device]);
  try {
    const axis = (axis: number) => ({ axis, from: 0, to: 1 });
    wheel.setup = { id: device.id, steer: axis(0), throttle: axis(1), brake: axis(2), clutch: axis(19) };
    expect(wheel.pedals?.clutch).toBe(1);
    wheel.poll();
    wheel.poll();
    expect(events).toEqual([17]);
    expect(readSetup({ ...wheel.setup, clutch: axis(2) })).toBeNull();
  } finally {
    devices.mockRestore();
  }
});
