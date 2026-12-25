import { describe, expect, it } from 'vitest';
import { FLEET, overlap, type CarState } from '../src/core/car';
import { Exam } from '../src/core/exam';
import { seeded } from '../src/core/random';
import { laneAt, type Link } from '../src/core/town';
import { laneIsFree, obstacleAhead, Traffic } from '../src/core/traffic';
import { TrafficCar } from '../src/core/traffic/TrafficCar';
import { AVENUE_TOWN as town } from './helpers/avenueTown';
import { QUIET } from './helpers/robot';

const DT = 1 / 60;
const { network } = town;
const link = (from: number, to: number) => network.links.find((l) => l.from.id === from && l.to.id === to)!;
/** An avenue with two lanes that ends at a traffic light, and a street with one lane */
const [WIDE, NARROW] = [link(3, 0), link(1, 5)];

const person = (on: Link, along: number, lane: number, speed: number): CarState => ({ ...on.path.beside(along, on.lanes[lane]), speed, steer: 0, reverse: false });
/** Only these cars: metres after the junction, and the lane */
function trafficOf(seed: number, on: Link, places: [number, number][], grip = 1) {
  const traffic = new Traffic(seeded(seed), undefined, grip, 0, town);
  for (const [s, lane] of places) traffic.cars.push(new TrafficCar(FLEET[traffic.cars.length], network, on, s, 0.95, seeded(seed * 7 + s), grip, lane));
  return traffic;
}
const laneOn = (on: Link, car: TrafficCar) => laneAt(on, on.path.project(car).right);

describe('other cars on large streets', () => {
  for (const seed of [1, 2, 3, 4])
    it(`signal first, and change only where there is room (${seed})`, () => {
      const traffic = new Traffic(seeded(seed), undefined, seed % 2 ? 1 : 0.62, undefined, town);
      const last = traffic.cars.map(() => ({ link: null as Link | null, lane: 0, signalled: 0, signal: 0 }));
      const sides = { left: 0, right: 0 };
      for (let t = 0; t < 900; t += DT) {
        traffic.update(DT, t, null);
        traffic.cars.forEach((car, n) => {
          const before = last[n];
          before.signalled = car.signal && car.signal === before.signal ? before.signalled + DT : 0;
          before.signal = car.signal;
          const { link: on } = network.linkOf(car, car.heading);
          if (network.junctionAt(car) || on.lanes.length < 2) return void (before.link = null);
          const lane = laneOn(on, car);
          if (before.link === on && lane !== before.lane) {
            const side = lane > before.lane ? -1 : 1;
            sides[side < 0 ? 'left' : 'right']++;
            const where = `car ${n} at ${t.toFixed(1)}`;
            expect(car.signal, where).toBe(side);
            expect(before.signalled, where).toBeGreaterThan(2);
            expect(laneIsFree(car, on, lane, traffic.cars.filter((o) => o !== car)), where).toBe(true);
          }
          Object.assign(before, { link: on, lane });
        });
      }
      expect(sides.left).toBeGreaterThan(5);
      expect(sides.right).toBeGreaterThan(5);
    }, 180000);

  it('drive around somebody who stands in the lane', () => {
    for (let seed = 1; seed <= 20; seed++)
      for (const lane of [0, 1]) {
        const car = person(WIDE, 150, lane, 0);
        const traffic = trafficOf(seed, WIDE, [[15, lane], [45, lane]]);
        for (let t = 0; t < 40; t += DT) {
          traffic.update(DT, t, { car, signal: 0 });
          if (traffic.hit(car)) throw new Error(`crash with seed ${seed}`);
        }
        for (const other of traffic.cars) expect(network.linkOf(other, other.heading).link === WIDE && WIDE.path.project(other).along < 150, `seed ${seed}, lane ${lane}`).toBe(false);
      }
  }, 180000);

  it('stay behind somebody in a street with one lane', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const car = person(NARROW, 130, 0, 0);
      const traffic = trafficOf(seed, NARROW, [[20, 0]]);
      for (let t = 0; t < 40; t += DT) {
        traffic.update(DT, t, { car, signal: 0 });
        const { along, right } = NARROW.path.project(traffic.cars[0]);
        expect(right).toBeCloseTo(NARROW.lanes[0], 1);
        expect(along).toBeLessThan(130);
      }
    }
  }, 180000);
});

describe('a person in this traffic', () => {
  /** Drives along the avenue with cars around, and brakes only for somebody who is close. */
  function along(seed: number, lane: number, speed: number, grip: number) {
    const traffic = trafficOf(seed, WIDE, [[8, 1 - lane], [30, 1 - lane], [58, 1 - lane], [75, lane]], grip);
    const exam = new Exam('free', seeded(1), undefined, town);
    for (const car of traffic.cars) car.speed = speed;
    const seen: { gap: number; from: number; speed: number }[] = [];
    let lanes = traffic.cars.map((c) => laneOn(WIDE, c));
    for (let t = 0, s = 62; s < WIDE.path.length - WIDE.to.reach - 25; t += DT) {
      const front = obstacleAhead((m) => WIDE.path.beside(s + m, WIDE.lanes[lane]), traffic.cars);
      const now = front ? Math.min(speed, Math.max(0, front.gap - 2) / 1.2) : speed;
      s += now * DT;
      const car = person(WIDE, s, lane, now);
      traffic.update(DT, t, { car, signal: 0 });
      exam.update(DT, car, QUIET, { cars: traffic.cars });
      const crash = traffic.cars.find((c) => overlap(c, car) && WIDE.path.project(c).along > s);
      if (crash) throw new Error(`cut off, seed ${seed}`);
      lanes = traffic.cars.map((c, n) => {
        if (network.linkOf(c, c.heading).link !== WIDE) return lanes[n];
        const there = laneOn(WIDE, c);
        const gap = WIDE.path.project(c).along - s - (c.size.length + 4.2) / 2;
        if (there !== lanes[n]) seen.push({ gap, from: lanes[n], speed: now });
        return there;
      });
    }
    return { seen, faults: exam.faults.map((f) => f.id) };
  }

  it('is never cut off, on dry and on wet roads', () => {
    let before = 0;
    for (let seed = 1; seed <= 60; seed++)
      for (const lane of [0, 1]) for (const speed of [8, 12]) for (const grip of [1, 0.62]) {
        const { seen, faults } = along(seed, lane, speed, grip);
        expect(faults, `seed ${seed}`).not.toContain('distance');
        for (const { gap, from, speed: mine } of seen) {
          if (from === lane || gap < 0) continue;
          before++;
          expect(gap, `seed ${seed}`).toBeGreaterThan(mine / grip);
        }
      }
    // It does happen that somebody changes into the lane in front.
    expect(before).toBeGreaterThan(10);
  }, 180000);

  it('goes first when both want to go to the same side', () => {
    /** How many of 40 faster cars pass a slow person who drives in front of them? */
    const passing = (signal: -1 | 0) => {
      let count = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const traffic = trafficOf(seed, WIDE, [[12, 0]]);
        const [other] = traffic.cars;
        other.speed = 8;
        for (let t = 0; t < 22; t += DT) {
          const car = person(WIDE, 65 + 5 * t, 0, 5);
          traffic.update(DT, t, { car, signal });
          expect(traffic.hit(car)).toBeUndefined();
        }
        if (network.linkOf(other, other.heading).link !== WIDE || laneOn(WIDE, other) === 1) count++;
      }
      return count;
    };
    expect(passing(0)).toBeGreaterThan(20);
    expect(passing(-1)).toBe(0);
  }, 180000);

  describe('is let in', () => {
    const [CALM, HASTY] = [0.85, 0.95];
    /** A person signals beside another car that is `behind` metres back. What does this car do in the next ten seconds? */
    function ask(scene: { care?: number; lane?: number; signal?: number; behind?: number; speed?: number; own?: number; seconds?: number }) {
      const { care = CALM, lane = 0, behind = 2, speed = 9, seconds = 10 } = scene;
      const { signal = lane ? 1 : -1, own = speed } = scene;
      const traffic = new Traffic(seeded(1), undefined, 1, 0, town);
      const start = 75;
      const car = new TrafficCar('sedan', network, WIDE, start - behind - WIDE.from.reach, care, seeded(3), 1, 1 - lane);
      car.speed = own;
      traffic.cars.push(car);
      const gapNow = (s: number) => s - WIDE.path.project(car).along - (car.size.length + 4.2) / 2;
      let [largest, hardest, free] = [-Infinity, 0, null as number | null];
      for (let t = 0; t < seconds; t += DT) {
        const before = car.speed;
        const me = person(WIDE, start + speed * t, lane, speed);
        traffic.update(DT, t, { car: me, signal });
        largest = Math.max(largest, gapNow(start + speed * t));
        hardest = Math.max(hardest, (before - car.speed) / DT);
        // It counts only while the other car is behind.
        if (free === null && gapNow(start + speed * t) > 0 && laneIsFree(me, WIDE, 1 - lane, traffic.cars, 2)) free = t;
      }
      return { largest, hardest, free };
    }

    for (const lane of [0, 1])
      it(`by a calm driver, who brakes softly (from lane ${lane})`, () => {
        for (const speed of [6, 9, 11]) {
          const { largest, hardest, free } = ask({ lane, speed });
          expect(largest).toBeGreaterThan(7);
          expect(hardest).toBeLessThan(2.1);
          expect(free).toBeLessThan(6);
        }
      });
    it('not by a driver in a hurry', () => expect(ask({ care: HASTY }).free).toBeNull());
    it('not without a signal, and not with the wrong one', () => {
      expect(ask({ signal: 0 }).free).toBeNull();
      expect(ask({ signal: 1 }).free).toBeNull();
    });
    it('not by somebody who would have to brake hard', () => {
      expect(ask({ own: 11, speed: 3, behind: 8, seconds: 2 }).hardest).toBeLessThan(0.1);
    });
    it('only for some seconds: then the others drive on', () => {
      const traffic = new Traffic(seeded(1), undefined, 1, 0, town);
      const car = new TrafficCar('sedan', network, WIDE, 20, CALM, seeded(3), 1, 1);
      car.speed = 8;
      traffic.cars.push(car);
      const me = person(WIDE, 100, 0, 0);
      let stood = 0;
      for (let t = 0; t < 30; t += DT) {
        traffic.update(DT, t, { car: me, signal: -1 });
        if (car.speed < 0.1 && WIDE.path.project(car).along < 100) stood += DT;
      }
      expect(stood).toBeGreaterThan(2);
      expect(network.linkOf(car, car.heading).link !== WIDE || WIDE.path.project(car).along > 110).toBe(true);
    });
    it('by some drivers, not by all', () => {
      const cars = [1, 2, 3, 4, 5, 6].flatMap((seed) => new Traffic(seeded(seed), undefined, 1, undefined, town).cars);
      const calm = cars.filter((car) => (car as unknown as { care: number }).care <= 0.91).length / cars.length;
      expect(calm).toBeGreaterThan(0.4);
      expect(calm).toBeLessThan(0.8);
    });
  });
});
