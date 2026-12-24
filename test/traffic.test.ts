import { describe, expect, it } from 'vitest';
import { overlap, type CarState } from '../src/core/car';
import { seeded } from '../src/core/random';
import { lightState, onRoad } from '../src/core/town';
import { approachOf, mustGiveWay, Traffic, waysMeet, type Approach } from '../src/core/traffic';

const DT = 1 / 60;
const at = (i: number, j: number, heading: Approach['heading'], turn: Approach['turn']): Approach =>
  ({ i, j, heading, turn, distance: 10, speed: 8, length: 4.2, entered: false });

describe('priority', () => {
  it('right before left in the 30 zone', () => {
    // Junction (1, 3): from the west to the east, another car comes from the north or the east.
    const me = at(0, 1, 0, 0);
    const fromRight = at(0, 1, 3, 3);
    expect(mustGiveWay(me, fromRight)).toBe(true);
    expect(mustGiveWay(fromRight, me)).toBe(false);
  });
  it('the stop sign waits for the main road', () => {
    expect(mustGiveWay(at(1, 2, 1, 0), at(1, 2, 0, 0))).toBe(true);
    expect(mustGiveWay(at(1, 2, 0, 0), at(1, 2, 1, 0))).toBe(false);
  });
  it('left turns wait for oncoming cars', () => {
    expect(mustGiveWay(at(1, 1, 0, 3), at(1, 1, 2, 0))).toBe(true);
    expect(mustGiveWay(at(1, 1, 2, 0), at(1, 1, 0, 3))).toBe(false);
  });
  it('knows which ways meet', () => {
    expect(waysMeet(at(1, 1, 0, 0), at(1, 1, 2, 0))).toBe(false);
    expect(waysMeet(at(1, 1, 0, 0), at(1, 1, 1, 0))).toBe(true);
    expect(waysMeet(at(1, 1, 0, 3), at(1, 1, 2, 0))).toBe(true);
    expect(waysMeet(at(1, 1, 0, 1), at(1, 1, 2, 1))).toBe(false);
  });
  it('reads the way of the player from the signal', () => {
    const car: CarState = { x: 102, z: 280, heading: 0, speed: 5, steer: 0, reverse: false };
    expect(approachOf(car, 1)).toMatchObject({ i: 1, j: 2, heading: 0, turn: 1, entered: false });
    expect(approachOf({ ...car, z: 200 }, 0)).toMatchObject({ i: 1, j: 2, entered: true });
  });
});

describe('traffic', () => {
  it('drives for ten minutes without a crash or a jam', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const traffic = new Traffic(seeded(seed));
      const still = traffic.cars.map(() => 0);
      let longest = 0;
      let way = 0;
      for (let t = 0; t < 600; t += DT) {
        traffic.update(DT, t, null);
        traffic.cars.forEach((car, n) => {
          still[n] = car.speed < 0.1 ? still[n] + DT : 0;
          longest = Math.max(longest, still[n]);
          way += car.speed * DT;
          if (!onRoad(car.x, car.z)) throw new Error(`seed ${seed}: car ${n} left the road at ${t}`);
          if (traffic.cars.some((o, m) => m > n && overlap(car, o))) throw new Error(`seed ${seed}: crash of car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()},${car.z.toFixed()}`);
        });
      }
      expect(longest, `seed ${seed}`).toBeLessThan(60);
      expect(way / traffic.cars.length).toBeGreaterThan(2500);
    }
  }, 60000);
  it('stops at red lights', () => {
    const traffic = new Traffic(seeded(5));
    let entered = 0;
    const was = traffic.cars.map((c) => c.approach.entered);
    for (let t = 0; t < 400; t += DT) {
      traffic.update(DT, t, null);
      traffic.cars.forEach((c, n) => {
        const a = c.approach;
        if (a.entered && !was[n] && a.i === a.j && (a.i === 1 || a.i === 2)) {
          entered++;
          expect(lightState(a.i, a.j, a.heading, t)).toBe('green');
        }
        was[n] = a.entered;
      });
    }
    expect(entered).toBeGreaterThan(5);
  });
});
