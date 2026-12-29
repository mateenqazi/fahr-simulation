import { describe, expect, it } from 'vitest';
import { beepEvery, CAR, corners, edgeOf, guides, pivotOf, reversed, roomBehind, stepCar, toCar, zoneOf, type CarState, type Obstacle } from '../src/core/car';
import { PRACTICE_TOWN } from '../src/core/town';

const start = (): CarState => {
  const { x, z, heading } = PRACTICE_TOWN.start;
  return { x, z, heading, speed: 0, steer: 0, reverse: true };
};
/** Rolls back with the real driving model until so many metres are driven. The steering stays where it is. */
function roll(model: 'realistic' | 'easy', steer: number, metres: number) {
  const car = start();
  car.steer = steer;
  const from = { ...car };
  let driven = 0;
  for (let k = 0; k < 120 * 60 && driven < metres; k++) {
    const before = { x: car.x, z: car.z };
    // As slow as somebody parks
    const slow = Math.abs(car.speed) > 0.7;
    stepCar(car, { throttle: slow ? 0 : 0.25, brake: slow ? 0.1 : 0, steer: steer / 0.6, isWheel: true, simulation: model === 'realistic' }, 1 / 120, 1, PRACTICE_TOWN);
    car.steer = steer;
    driven += model === 'realistic' ? Math.abs(car.speed) / 120 : Math.hypot(car.x - before.x, car.z - before.z);
  }
  return { from, car, driven };
}

describe('the lines of the rear camera', () => {
  it('end where the bumper of the simulated car really comes, for every steering angle and both driving models', () => {
    for (const model of ['realistic', 'easy'] as const) for (const steer of [0, 1e-6, 0.1, -0.1, 0.35, -0.35, 0.6, -0.6]) for (const metres of [0.5, 1.5, 3]) {
      const { from, car, driven } = roll(model, steer, metres);
      const pivot = model === 'realistic' ? CAR.wheelbase / 2 : 0;
      expect(pivotOf(car)).toBe(pivot);
      // The corners of the rear bumper, seen from where the car began
      const real = corners(car).slice(2).map((p) => toCar(from, p)).sort((a, b) => a.right - b.right);
      const drawn = [-1, 1].map((s) => reversed({ right: (s * CAR.width) / 2, back: CAR.length / 2 }, driven, steer, pivot));
      for (const k of [0, 1]) {
        const off = Math.hypot(real[k].right - drawn[k].right, real[k].back - drawn[k].back);
        expect(off, `${model} ${steer} after ${metres} m`).toBeLessThan(0.06);
      }
    }
  });

  it('bend to the side of the steering, without a jump at straight on', () => {
    const end = (steer: number) => guides(steer, 1.3).right.at(-1)!;
    expect(end(0)).toEqual({ right: CAR.width / 2, back: CAR.length / 2 + 3.5 });
    expect(end(0.4).right).toBeGreaterThan(end(0).right + 0.5);
    expect(end(-0.4).right).toBeLessThan(end(0).right - 0.5);
    let last = end(-0.6);
    for (let s = -0.6; s <= 0.6; s += 0.001) {
      const now = end(s);
      expect(Number.isFinite(now.right + now.back)).toBe(true);
      expect(Math.hypot(now.right - last.right, now.back - last.back)).toBeLessThan(0.02);
      last = now;
    }
    const { left, right } = guides(0.3, 1.3);
    // As wide as the car everywhere
    left.forEach((p, k) => expect(Math.hypot(p.right - right[k].right, p.back - right[k].back)).toBeCloseTo(CAR.width, 5));
  });
});

describe('the parking sensors', () => {
  const car = (steer = 0): CarState => ({ x: 0, z: 0, heading: 0, speed: 0, steer, reverse: true, motion: {} as CarState['motion'] });
  const post = (right: number, back: number, more: Partial<Obstacle> = {}): Obstacle => ({ x: right, z: back, radius: 0.05, ...more });

  it('measure along the way of the car and not only straight behind it', () => {
    const behind = CAR.length / 2;
    expect(roomBehind(car(), [post(0, behind + 1.05)])).toBeCloseTo(1, 0);
    expect(roomBehind(car(), [])).toBe(Infinity);
    // Beside the car, a post is no danger on the straight way, but in a turn towards it.
    const beside = post(1.7, behind + 1.6);
    expect(roomBehind(car(0), [beside])).toBe(Infinity);
    expect(roomBehind(car(0.5), [beside])).toBeLessThan(2.5);
    expect(roomBehind(car(-0.5), [beside])).toBe(Infinity);
  });

  it('see the front that swings out while the back turns in', () => {
    // Beside the left front door: the front corner comes there after about half a metre.
    const wall = post(-CAR.width / 2 - 0.3, -CAR.length / 2 + 0.8);
    expect(roomBehind(car(0), [wall])).toBe(Infinity);
    expect(roomBehind(car(0.6), [wall])).toBeLessThan(2);
  });

  it('leave out what belongs to another level, and never warn of the empty ground', () => {
    expect(roomBehind(car(), [post(0, 3, { up: 5 })])).toBe(Infinity);
    expect(roomBehind(car(), [post(0, 3, { up: -4 })])).toBe(Infinity);
    expect(roomBehind(car(), [post(0, 3, { up: 0.1 })])).toBeLessThan(1.5);
    for (const steer of [-0.6, 0, 0.6]) expect(roomBehind(car(steer), [])).toBe(Infinity);
  });

  it('know the edges of a parked car, also one that stands across', () => {
    const other = { x: 0, z: CAR.length / 2 + 1 + 0.9, heading: Math.PI / 2, speed: 0, size: { length: 4.5, width: 1.8 } };
    expect(roomBehind(car(), edgeOf(other))).toBeCloseTo(1, 0);
    expect(edgeOf(other).length).toBeGreaterThan(30);
  });

  it('agree with a real crash: the car touches nothing before the room is used up', () => {
    for (const steer of [0, 0.3, -0.5]) {
      const { from, car: end, driven } = roll('realistic', steer, 1.4);
      const corner = corners(end)[2];
      const room = roomBehind({ ...from, steer, motion: end.motion }, [{ ...corner, radius: 0.03 }], 0);
      expect(Math.abs(room - driven)).toBeLessThan(0.2);
    }
  });

  it('have zones and a rhythm that gets faster', () => {
    expect([0, 0.5, 0.6, 1.5, 3, 3.6, Infinity].map(zoneOf)).toEqual(['stop', 'stop', 'near', 'near', 'clear', null, null]);
    expect(beepEvery(Infinity)).toBeNull();
    expect(beepEvery(0.2)).toBe(0);
    expect(beepEvery(0.5)!).toBeLessThan(beepEvery(2)!);
  });
});
