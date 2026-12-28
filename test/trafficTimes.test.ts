import { describe, expect, it } from 'vitest';
import { Drive } from '../src/app/Drive';
import { overlap } from '../src/core/car';
import { CLEAR_DAY } from '../src/core/conditions';
import { Exam, startIn } from '../src/core/exam';
import { carsFor, Hazards, SHARE, type Density } from '../src/core/hazards';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN, type Town } from '../src/core/town';
import { hasRed, mayEnter, Traffic, TrafficCar } from '../src/core/traffic';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { frankfurt } from './helpers/city';
import { driveExam } from './helpers/robot';

const DT = 1 / 60;

/** Another driver takes the place of the learner, so that the traffic follows somebody through the town. */
function driveAround(town: Town, density: Density, seconds: number, seed = 1) {
  const hazards = new Hazards(town, seed, { density, hazards: true });
  const count = carsFor(town.carCount, density);
  const traffic = new Traffic(seeded(seed), startIn(town), 1, count, town, hazards);
  const people = new Pedestrians(seeded(seed + 1), town, SHARE[density].stray, seed, town.start, density);
  const { link } = town.start;
  const me = new TrafficCar('hatchback', town.network, link, Math.max(5, link.path.project(town.start).along - link.from.reach), 0.93, seeded(seed + 2));
  me.obstructionsOf = hazards.obstructions.of;
  const known = new Set(traffic.cars);
  const still = new Map<TrafficCar, number>();
  const seen = { cars: traffic.cars.length, near: 0, queued: 0, speed: 0, longest: 0, crashes: [] as string[], closest: Infinity };
  let samples = 0;
  for (let step = 0; step * DT < seconds; step++) {
    const t = step * DT;
    me.update(DT, traffic.cars, () => mayEnter(me.approach, traffic.cars.map((c) => c.approach), traffic.cars, t, me.waited), people.distanceToStop(me), hasRed(me.approach, t));
    const car = { x: me.x, z: me.z, heading: me.heading, speed: me.speed, steer: 0, reverse: false };
    traffic.update(DT, t, { car, signal: me.signal }, (c) => people.distanceToStop(c));
    people.follow(car);
    people.update(DT, [...traffic.cars, car]);
    const far = (c: TrafficCar) => Math.hypot(c.x - car.x, c.z - car.z);
    for (const c of traffic.cars) {
      still.set(c, c.speed < 0.1 ? (still.get(c) ?? 0) + DT : 0);
      seen.longest = Math.max(seen.longest, still.get(c)!);
      if (known.has(c)) continue;
      known.add(c);
      if (!c.hasSiren) seen.closest = Math.min(seen.closest, far(c));
    }
    if (step % 30) continue;
    traffic.cars.forEach((a, n) => traffic.cars.slice(n + 1).forEach((b) => {
      if (overlap(a, b)) seen.crashes.push(`${a.model} and ${b.model} at ${t} near ${a.x.toFixed()}, ${a.z.toFixed()}`);
    }));
    samples++;
    const near = traffic.cars.filter((c) => far(c) < 120);
    seen.near += near.length;
    seen.queued += near.filter((c) => c.speed < 1 && !c.isInJunction && c.approach.distance < 60 && c.here.link.arrival.control !== 'bend').length;
    seen.speed += traffic.cars.reduce((sum, c) => sum + c.speed, 0) / traffic.cars.length;
  }
  for (const key of ['near', 'queued', 'speed'] as const) seen[key] /= samples;
  return { ...seen, traffic };
}

describe('the time of the day', () => {
  it('brings many cars to the junctions near the driver, or only a few', () => {
    const town = frankfurt('Westend-Süd');
    const [quiet, normal, rush] = (['quiet', 'normal', 'rush'] as const).map((density) => driveAround(town, density, 70));
    expect(quiet.near).toBeLessThan(normal.near);
    expect(rush.near).toBeGreaterThan(normal.near * 2);
    expect(rush.queued).toBeGreaterThan(2);
    expect(quiet.queued).toBeLessThan(0.5);
    // New cars come where the driver does not see it.
    expect(rush.closest).toBeGreaterThan(150);
    expect(rush.crashes).toEqual([]);
    expect(rush.longest).toBeLessThan(75);
    expect(rush.speed * 3.6).toBeGreaterThan(11);
  });

  it('begins with queues on several arms of a junction, but not where the driver starts', () => {
    const town = frankfurt('Gallus');
    const traffic = new Traffic(seeded(4), startIn(town), 1, carsFor(town.carCount, 'rush'), town, new Hazards(town, 4, { density: 'rush', hazards: false }));
    expect(traffic.cars).toHaveLength(60);
    const waiting = traffic.cars.filter((c) => c.approach.distance < 25 && c.here.link.arrival.control !== 'bend');
    const arms = new Map<number, Set<number>>();
    for (const { here: { link } } of waiting) arms.set(link.to.id, (arms.get(link.to.id) ?? new Set()).add(link.id));
    expect([...arms.values()].filter((links) => links.size > 1).length).toBeGreaterThan(2);
    for (const c of traffic.cars) expect(Math.hypot(c.x - town.start.x, c.z - town.start.z)).toBeGreaterThan(45);
    traffic.cars.forEach((a, n) => traffic.cars.slice(n + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it('spreads the few cars at night', () => {
    const town = frankfurt('Gallus');
    const { cars } = new Traffic(seeded(4), startIn(town), 1, carsFor(town.carCount, 'quiet'), town, new Hazards(town, 4, { density: 'quiet', hazards: false }));
    expect(cars.length).toBeLessThan(8);
    cars.forEach((a, n) => cars.slice(n + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(100)));
  });

  it('never blocks a small town', () => {
    for (const [town, seconds] of [[PRACTICE_TOWN, 150], [AVENUE_TOWN, 90]] as const)
      for (const density of ['dense', 'rush'] as const) {
        const { longest, speed, crashes } = driveAround(town, density, seconds);
        // Lights take 60 to 80 seconds for one round.
        expect(longest, `${town.name} ${density}`).toBeLessThan(110);
        expect(speed * 3.6, `${town.name} ${density}`).toBeGreaterThan(12);
        expect(crashes, `${town.name} ${density}`).toEqual([]);
      }
  });

  it('gives the same traffic again for the same seed', () => {
    const town = frankfurt('Bornheim');
    const places = () => {
      const drive = new Drive('free', CLEAR_DAY, town, { kind: 'free', seed: 77, map: 'frankfurt', hazards: { density: 'rush', hazards: true } });
      const player = { car: drive.car, signal: 0 };
      for (let t = 0; t < 8; t += DT) drive.moveOthers(DT, t, player);
      return JSON.stringify([...drive.traffic.cars, ...drive.pedestrians.people].map(({ x, z }) => [x, z]));
    };
    expect(places()).toBe(places());
  });

  it('asks each car only a few times in one step where it wants to go', () => {
    const town = frankfurt('Gallus');
    const traffic = new Traffic(seeded(2), startIn(town), 1, 60, town, new Hazards(town, 2, { density: 'rush', hazards: false }));
    const { get } = Object.getOwnPropertyDescriptor(TrafficCar.prototype, 'approach')!;
    let asked = 0;
    for (const car of traffic.cars) Object.defineProperty(car, 'approach', { get() { asked++; return get!.call(car); } });
    const steps = 120;
    for (let k = 0; k < steps; k++) traffic.update(DT, k * DT, null);
    // Without a memory, each waiting car would ask all others: more than a thousand times.
    expect(asked / steps).toBeLessThan(60 * 8);
  });
});

describe('people at zebra crossings', () => {
  it('are more in busy times', () => {
    const count = (density?: Density) => new Pedestrians(seeded(3), PRACTICE_TOWN, 0, 0, undefined, density).people.length;
    expect(count('rush')).toBeGreaterThan(count());
    expect(count('quiet')).toBeLessThan(count());
    expect(count('normal')).toBe(count());
  });
});

describe('a careful driver', () => {
  for (const [name, density] of [['Gallus', 'rush'], ['Bornheim', 'quiet']] as const)
    it(`gets no unfair faults in ${name} with ${density} traffic`, () => {
      const town = frankfurt(name);
      const hazards = new Hazards(town, 5, { density, hazards: true });
      // The robot cannot drive around obstacles, and a siren needs a driver who moves aside.
      Object.assign(hazards.obstructions, { share: 0 });
      Object.assign(hazards.doors, { share: 0 });
      const exam = new Exam('training', seeded(5), undefined, town, { hazards });
      const traffic = new Traffic(seeded(6), startIn(town), 1, carsFor(town.carCount, density), town, hazards);
      Object.assign(traffic, { untilEmergency: Infinity });
      driveExam(exam, {}, traffic, new Pedestrians(seeded(7), town, SHARE[density].stray, 5, undefined, density), undefined, 100, town);
      expect(exam.passed).toBeGreaterThan(1);
      expect(exam.faults.map((f) => `${f.id} ${f.place.link.road.name} ${Math.round(f.time)}`)).toEqual([]);
    });
});
