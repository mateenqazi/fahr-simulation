import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Drive } from '../src/app/Drive';
import { lookOf, overlap } from '../src/core/car';
import type { Conditions } from '../src/core/conditions';
import { startIn } from '../src/core/exam';
import { carsFor, densityAt, Hazards } from '../src/core/hazards';
import { seeded } from '../src/core/random';
import { createCity, PRACTICE_TOWN, type Town } from '../src/core/town';
import { hasRed, mayEnter, Traffic, TrafficCar } from '../src/core/traffic';
import { busyness, countAt, Demand, kindAt, placeAt, sharesAt } from '../src/core/traffic/demand';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const files = { streets: read('streets'), land: read('land'), life: read('life'), places: read('places'), square: async (key: string) => read(key) };
const city = (district: string) => createCity(files, district);
const RUSH: Conditions = { daytime: 'morning', weather: 'clear', week: 'workday' };
const NIGHT: Conditions = { daytime: 'night', weather: 'clear', week: 'workday' };
const NOON: Conditions = { daytime: 'noon', weather: 'clear', week: 'free' };

/** The middle of the busiest or the quietest road within 700 m of the start of a district */
function spotIn(town: Town, kind: 'main' | 'homes') {
  const middles = [...town.network.roadsNear(town.start, 700)].filter((r) => !r.closed && r.path.length > 60).map((r) => r.path.pose(r.path.length / 2));
  const score = (p: { x: number; z: number }) => { const place = placeAt(town, p); return kind === 'main' ? place.main : place.homes - place.main; };
  return middles.map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s)[0].p;
}

describe('traffic by place', () => {
  const [centre, ...homes] = ['Innenstadt', 'Nordend-West', 'Eschersheim', 'Schwanheim'].map(city);
  const main = placeAt(centre, spotIn(centre, 'main'));

  it('has much more traffic on a main road of the centre in the rush hour than in residential streets at night', () => {
    const busy = countAt(main, RUSH, carsFor(centre.carCount, densityAt('morning')));
    expect(busyness(main, RUSH)).toBeGreaterThan(1.2);
    for (const town of homes) {
      const place = placeAt(town, spotIn(town, 'homes'));
      expect(place.homes, town.name).toBeGreaterThan(0.7);
      expect(busyness(place, NIGHT), town.name).toBeLessThan(busyness(main, RUSH) / 2);
      expect(countAt(place, NIGHT, carsFor(town.carCount, densityAt('night'))), town.name).toBeLessThan(busy / 8);
    }
  });

  it('sends taxis to the station and vans to the shops, by day', () => {
    const station = placeAt(centre, { x: 100, z: 1350 });
    const street = placeAt(homes[2], spotIn(homes[2], 'homes'));
    expect(station.station).toBeGreaterThan(0.8);
    expect(sharesAt(station, NIGHT).taxi).toBeGreaterThan(sharesAt(station, RUSH).taxi);
    expect(sharesAt(station, RUSH).taxi).toBeGreaterThan(sharesAt(street, RUSH).taxi * 2);
    expect(sharesAt(main, RUSH).van).toBeGreaterThan(sharesAt(main, NIGHT).van * 4);
    expect(kindAt(station, NIGHT, 0, 0.9)).toEqual({ model: 'sedan', isTaxi: true });
  });

  it('drives into the centre in the morning, out of it in the evening, and to the shops on free days', () => {
    const town = homes[1];
    const links = [...town.network.roadsNear(town.start, 500)].flatMap((r) => r.links).filter((l) => !l.closed);
    const d = (p: { x: number; z: number }) => Math.hypot(p.x - 1140, p.z - 490);
    const inwards = links.find((l) => d(l.to) < d(l.from) - 60)!, back = inwards.road.links.find((l) => l !== inwards)!;
    const [morning, evening] = [RUSH, { ...RUSH, daytime: 'evening' as const }].map((c) => new Demand(town, c, 26, town.start));
    expect(morning.pull(inwards)).toBeGreaterThan(morning.pull(back));
    expect(evening.pull(inwards)).toBeLessThan(evening.pull(back));
    expect(busyness({ ...main, shops: 1 }, NOON)).toBeGreaterThan(busyness({ ...main, shops: 0 }, NOON) * 1.2);
  });

  it('leaves the practice town as it was', () => {
    const cars = (conditions?: Conditions) => new Traffic(seeded(3), startIn(PRACTICE_TOWN), 1, 10, PRACTICE_TOWN, null, conditions).cars.map(({ x, z, model }) => [x, z, model]);
    expect(cars(RUSH)).toEqual(cars());
  });

  it('gives the same cars again for the same seed', () => {
    const cars = () => {
      const drive = new Drive('free', NOON, homes[0], { kind: 'free', seed: 12, map: 'frankfurt', conditions: NOON, hazards: { density: 'normal', hazards: true } });
      for (let t = 0; t < 10; t += 1 / 60) drive.moveOthers(1 / 60, t, { car: drive.car, signal: 0 });
      return drive.traffic.cars.map((c) => [c.x, c.z, c.model, lookOf(c)]);
    };
    expect(cars()).toEqual(cars());
  });
});

/** Another driver takes the place of the learner. */
function driveThrough(town: Town, conditions: Conditions, seconds: number, seed: number, jump?: { x: number; z: number }) {
  const density = densityAt(conditions.daytime, conditions.week);
  const hazards = new Hazards(town, seed, { density, hazards: true });
  const traffic = new Traffic(seeded(seed), startIn(town), 1, carsFor(town.carCount, density), town, hazards, conditions);
  const { link } = town.start;
  const me = new TrafficCar('hatchback', town.network, link, Math.max(5, link.path.project(town.start).along - link.from.reach), 0.93, seeded(seed + 2));
  me.obstructionsOf = hazards.obstructions.of;
  const known = new Set(traffic.cars), still = new Map<TrafficCar, number>();
  const seen = { first: traffic.cars.length, last: 0, longest: 0, inView: [] as string[], crashes: [] as string[], moves: 0, near: [] as string[] };
  let count = traffic.cars.length;
  for (let step = 0; step < seconds * 60; step++) {
    const t = step / 60;
    me.update(1 / 60, traffic.cars, () => mayEnter(me.approach, traffic.cars.map((c) => c.approach), traffic.cars, t, me.waited), Infinity, hasRed(me.approach, t));
    const car = { ...(jump ?? { x: me.x, z: me.z }), heading: me.heading, speed: me.speed, steer: 0, reverse: false };
    traffic.update(1 / 60, t, { car, signal: me.signal });
    seen.moves = Math.max(seen.moves, Math.abs(traffic.cars.length - count));
    count = traffic.cars.length;
    for (const c of traffic.cars) {
      still.set(c, c.speed < 0.1 ? (still.get(c) ?? 0) + 1 / 60 : 0);
      seen.longest = Math.max(seen.longest, still.get(c)!);
      if (known.has(c)) continue;
      known.add(c);
      if (c.hasSiren) continue;
      const [dx, dz] = [c.x - car.x, c.z - car.z], far = Math.hypot(dx, dz);
      if (far < 190) seen.near.push(`${c.model} at ${t.toFixed(1)}, ${far.toFixed()} m`);
      if (far < 520 && dx * Math.sin(car.heading) - dz * Math.cos(car.heading) > far * Math.cos(0.4)) seen.inView.push(`${c.model} at ${t.toFixed(1)}, ${far.toFixed()} m`);
    }
    if (step % 30 === 0) traffic.cars.forEach((a, n) => traffic.cars.slice(n + 1).forEach((b) => { if (overlap(a, b)) seen.crashes.push(`${a.model} and ${b.model} at ${t}`); }));
  }
  seen.last = traffic.cars.length;
  return seen;
}

describe('the traffic that follows the place', () => {
  for (const [name, conditions] of [['Innenstadt', RUSH], ['Bornheim', NOON], ['Schwanheim', NIGHT], ['Gutleutviertel', { ...RUSH, daytime: 'evening' }]] as const)
    it(`drives without crashes or jams in ${name} (${conditions.daytime})`, () => {
      const seen = driveThrough(city(name), conditions, 90, 3);
      expect(seen.crashes).toEqual([]);
      // At a busy light, somebody who turns left may miss one green, whatever the seed is: then two other drives have to be better. Nobody misses two.
      const waits = seen.longest < 75 ? [seen.longest] : [seen.longest, ...[1, 2].map((seed) => driveThrough(city(name), conditions, 90, seed).longest)];
      expect(waits.sort((a, b) => a - b)[Math.floor(waits.length / 2)]).toBeLessThan(75);
      expect(Math.max(...waits)).toBeLessThan(88);
      expect(seen.near).toEqual([]);
      expect(seen.inView).toEqual([]);
    });

  it('changes one by one on the way from a quiet street into the centre', () => {
    const town = city('Schwanheim');
    const seen = driveThrough(town, RUSH, 60, 5, spotIn(city('Innenstadt'), 'main'));
    expect(seen.last).toBeGreaterThan(seen.first);
    // The traffic promises 190 m, see NEAR.
    expect(seen.near).toEqual([]);
    expect(seen.inView).toEqual([]);
    expect(seen.moves).toBe(1);
  });
});
