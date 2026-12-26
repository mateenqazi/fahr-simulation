import { describe, expect, it } from 'vitest';
import { overlap, type CarState } from '../src/core/car';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { lightState, PRACTICE_TOWN, type Turn } from '../src/core/town';
import { approachOf, mayEnter, mustGiveWay, Traffic, waysMeet, wayThrough, type Approach } from '../src/core/traffic';
import { mayClear } from '../src/core/traffic/enter';
import { exitOf, linkTo, nodeAt, type Quarter } from './helpers/places';

const DT = 1 / 60;
/** The painted stop line, in metres before the junction */
const LINE = 0.4;
function at(i: number, j: number, quarter: Quarter, turn: Turn): Approach {
  const link = linkTo(i, j, quarter);
  const exit = exitOf(link, turn);
  return { arrival: link.arrival, exit, turn, lane: 0, into: 0, way: wayThrough(link, exit), distance: 10, speed: 8, length: 4.2, entered: false };
}

describe('priority', () => {
  it('right before left in the 30 zone', () => {
    // Junction (1, 3): from the west to the east, another car comes from the north or the east.
    const me = at(0, 1, 0, 'straight');
    const fromRight = at(0, 1, 3, 'left');
    expect(mustGiveWay(me, fromRight)).toBe(true);
    expect(mustGiveWay(fromRight, me)).toBe(false);
  });
  it('the stop sign waits for the main road', () => {
    expect(mustGiveWay(at(1, 2, 1, 'straight'), at(1, 2, 0, 'straight'))).toBe(true);
    expect(mustGiveWay(at(1, 2, 0, 'straight'), at(1, 2, 1, 'straight'))).toBe(false);
  });
  it('left turns wait for oncoming cars', () => {
    expect(mustGiveWay(at(1, 1, 0, 'left'), at(1, 1, 2, 'straight'))).toBe(true);
    expect(mustGiveWay(at(1, 1, 2, 'straight'), at(1, 1, 0, 'left'))).toBe(false);
  });
  it('turns left at yellow after waiting, when the oncoming cars stop', () => {
    const light = PRACTICE_TOWN.network.links.find((l) => l.arrival.control === 'light' && l.to.arms.length === 4)!;
    const across = light.to.arms.map((arm) => arm.in).find((l) => l !== light && Math.cos(l.arrival.heading - light.arrival.heading) < -0.9)!;
    const come = (link: typeof light, turn: Turn, more: Partial<Approach>): Approach => {
      const exit = exitOf(link, turn);
      return { arrival: link.arrival, exit, turn, lane: 0, into: 0, way: wayThrough(link, exit), distance: 1.2, speed: 0, length: 4.2, entered: false, ...more };
    };
    const when = (state: string) => Array.from({ length: 48 }, (_, k) => k / 2).find((t) => lightState(light.arrival, t) === state)!;
    const ask = (state: string, other: Partial<Approach>, stood = 5, turn: Turn = 'left') => mayEnter(come(light, turn, {}), [come(across, 'straight', other)], [], when(state), 0, stood);
    const stops = { distance: 20, speed: 6 };
    expect(ask('yellow', stops)).toBe('clear');
    expect(ask('green', stops)).toBe('hold');
    const inside = come(light, 'left', { entered: true });
    const resume = (state: string, other: Partial<Approach>) => mayClear(inside, [come(across, 'straight', other)], when(state), 0);
    expect(resume('green', stops)).toBe('wait');
    expect(resume('yellow', stops)).toBe('go');
    expect(resume('yellow', { distance: 5, speed: 10 })).toBe('wait');
    expect(ask('red', stops)).toBe('closed');
    // Too fast to stop, already inside, only just arrived, or not turning left
    expect(ask('yellow', { distance: 5, speed: 10 })).toBe('closed');
    expect(ask('yellow', { entered: true })).toBe('closed');
    expect(ask('yellow', stops, 1)).toBe('closed');
    expect(ask('yellow', stops, 5, 'straight')).toBe('closed');
  });
  it('knows which ways meet', () => {
    expect(waysMeet(at(1, 1, 0, 'straight'), at(1, 1, 2, 'straight'))).toBe(false);
    expect(waysMeet(at(1, 1, 0, 'straight'), at(1, 1, 1, 'straight'))).toBe(true);
    expect(waysMeet(at(1, 1, 0, 'left'), at(1, 1, 2, 'straight'))).toBe(true);
    expect(waysMeet(at(1, 1, 0, 'right'), at(1, 1, 2, 'right'))).toBe(false);
  });
  it('reads the way of the player from the signal', () => {
    const car: CarState = { x: 102, z: 280, heading: 0, speed: 5, steer: 0, reverse: false };
    const before = approachOf(car, 1, PRACTICE_TOWN.network)!;
    expect(before.arrival).toBe(linkTo(1, 2, 0).arrival);
    expect(before).toMatchObject({ turn: 'right', entered: false });
    const inside = approachOf({ ...car, z: 200 }, 0, PRACTICE_TOWN.network)!;
    expect(inside.arrival.node).toBe(nodeAt(1, 2));
    expect(inside.entered).toBe(true);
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
          if (!PRACTICE_TOWN.network.onRoad(car)) throw new Error(`seed ${seed}: car ${n} left the road at ${t}`);
          if (traffic.cars.some((o, m) => m > n && overlap(car, o))) throw new Error(`seed ${seed}: crash of car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()},${car.z.toFixed()}`);
        });
      }
      expect(longest, `seed ${seed}`).toBeLessThan(60);
      expect(way / traffic.cars.length).toBeGreaterThan(2500);
    }
  });
  it('never enters a junction on red', () => {
    let entered = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const traffic = new Traffic(seeded(seed));
      const people = new Pedestrians(seeded(seed + 9));
      for (let t = 0; t < 600; t += DT) {
        const before = traffic.cars.map((c) => c.approach);
        traffic.update(DT, t, null, (c) => people.distanceToStop(c));
        people.update(DT, traffic.cars);
        traffic.cars.forEach((c, n) => {
          const { arrival } = before[n];
          // The front bumper passes the painted stop line.
          if (before[n].distance > LINE && c.approach.distance <= LINE && arrival.control === 'light') {
            entered++;
            expect(['green', 'yellow'], `seed ${seed}, car ${n} at ${t.toFixed(1)}`).toContain(lightState(arrival, t));
          }
        });
      }
    }
    expect(entered).toBeGreaterThan(200);
  });
});
