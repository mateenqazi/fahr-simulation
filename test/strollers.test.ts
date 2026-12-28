import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { covers, forward, type CarState } from '../src/core/car';
import type { Conditions } from '../src/core/conditions';
import { densityAt, SHARE } from '../src/core/hazards';
import { Pedestrians, Strollers } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { createCity, cycleBand, type CityFiles, type Point, type Town } from '../src/core/town';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const DT = 1 / 30;
const NOON: Conditions = { daytime: 'noon', weather: 'clear', week: 'workday' };
const PLACES = [['Innenstadt', 'Große Friedberger Straße'], ['Bornheim', 'Berger Straße'], ['Bockenheim', 'Leipziger Straße']] as const;
const towns: Town[] = [];

beforeAll(async () => {
  const files: CityFiles = {
    streets: read('streets'), land: read('land'), places: read('places'), details: read('details'), life: read('life'), roads: read('roads'),
    fords: read('fords'), buslanes: read('buslanes'), square: async (key) => read(key),
  };
  for (const [district, street] of PLACES) {
    const town = createCity(files, district, street);
    await town.loadAround(town.start, 560);
    towns.push(town);
  }
}, 600000);

const hasWall = (town: Town, p: Point) => town.hitsBuilding(p);
/** Is this place in sight of the driver: in front, not too far away, and with no house between? */
function sees(town: Town, eye: Point & { heading: number }, p: Point) {
  const [dx, dz] = [p.x - eye.x, p.z - eye.z];
  const far = Math.hypot(dx, dz);
  const f = forward(eye.heading);
  if (far > 150 || dx * f.x + dz * f.z < far * 0.77) return false;
  for (let s = 2; s < far; s += 2) if (hasWall(town, { x: eye.x + (dx * s) / far, z: eye.z + (dz * s) / far })) return false;
  return true;
}
const strollersAt = (town: Town, conditions = NOON, most = 60, seed = 7) => {
  const strollers = new Strollers(town, seed, conditions);
  strollers.most = most;
  strollers.fill(town.start);
  return strollers;
};

describe('people at crossings', () => {
  it('are never inside a house over a whole minute', () => {
    PLACES.forEach(([, street], n) => {
      const town = towns[n];
      const density = densityAt('noon');
      const people = new Pedestrians(seeded(3), town, SHARE[density].stray, 7, town.start, density);
      let [inside, all] = [0, 0];
      const bad = new Set<string>();
      for (let t = 0, k = 0; t < 60; t += DT, k++) {
        people.update(DT, [], t);
        if (k % 5) continue;
        for (const p of people.people) {
          all++;
          if (hasWall(town, p)) { inside++; bad.add(`${p.phase} ${p.crossing.road.name} ${Math.round(p.crossing.metres)} ${p.isStray}`); }
        }
      }
      console.log(street, 'crossing people', people.people.length, 'inside', inside, all, [...bad].slice(0, 8));
      expect(inside, street).toBe(0);
    });
  });
  it('do not all walk at the same speed, and on average at 1.34 m/s', () => {
    const paces = new Pedestrians(seeded(3), towns[0], 1, 7, towns[0].start, 'rush').people.map((p) => p.pace);
    const mean = paces.reduce((a, b) => a + b, 0) / paces.length;
    expect(mean).toBeGreaterThan(1.22);
    expect(mean).toBeLessThan(1.42);
    expect(Math.max(...paces) - Math.min(...paces)).toBeGreaterThan(0.5);
  });
});

describe('strollers', () => {
  it('stay on the pavement: never on a road, in a house, in a car or on a cycle track', () => {
    PLACES.forEach(([, street], n) => {
      const town = towns[n];
      const strollers = strollersAt(town);
      const wrong: Record<string, number> = {};
      const walked = new Set<unknown>();
      const note = (what: string) => (wrong[what] = (wrong[what] ?? 0) + 1);
      let all = 0;
      for (let t = 0, k = 0; t < 60; t += DT, k++) {
        strollers.update(DT, { ...town.start, speed: 0 });
        if (k % 5) continue;
        for (const p of strollers.people) {
          all++;
          if (p.walking) walked.add(p);
          if (hasWall(town, p)) note('house');
          if (town.network.onRoad(p)) note('road');
          for (const car of town.parkedNear(p, 8)) if (covers(car, p)) note('car');
          for (const { a, b, kind, separated } of town.details!.lines.near(p, 3)) {
            if (kind !== 'cycle' || separated || p.corner) continue;
            const [dx, dz] = [b.x - a.x, b.z - a.z];
            const u = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
            if (Math.hypot(a.x + dx * u - p.x, a.z + dz * u - p.z) < 0.9) note('mapped track');
          }
          const band = cycleBand(p.run.link);
          const { along, right } = p.run.link.path.project(p);
          if (band?.isTrack && !p.corner && along > band.start && along < band.end && right > band.from && right < band.to && !hasWall(town, p.run.link.path.beside(along, band.to + 0.3))) note('track');
        }
      }
      console.log(street, strollers.people.length, 'samples', all, 'walked', walked.size, wrong);
      expect(all, street).toBeGreaterThan(0);
      expect(wrong, street).toEqual({});
    });
  });

  it('are many in shopping streets at noon, and few at night and in the rain', () => {
    const table = PLACES.map((_, n) => {
      const town = towns[n];
      const inView = (conditions: Conditions) => {
        const { people } = strollersAt(town, conditions);
        const back = { ...town.start, heading: town.start.heading + Math.PI };
        return { all: people.length, standing: people.filter((p) => p.pause === Infinity).length, seen: (people.filter((p) => sees(town, town.start, p)).length + people.filter((p) => sees(town, back, p)).length) / 2 };
      };
      const row = { noon: inView(NOON), rain: inView({ ...NOON, weather: 'rain' }), morning: inView({ ...NOON, daytime: 'morning' }), night: inView({ ...NOON, daytime: 'night' }) };
      return row;
    });
    for (const { noon, rain, night } of table) {
      expect(night.all).toBeLessThan(noon.all * 0.6);
      expect(rain.all).toBeLessThanOrEqual(noon.all);
    }
    // Before, it was less than one on average.
    expect(table[2].noon.seen).toBeGreaterThanOrEqual(5);
  });

  it('come and go only where the driver does not see it', () => {
    towns.forEach((town, n) => {
      const strollers = strollersAt(town, NOON, 40);
      const { link } = town.start;
      const car: CarState = { ...town.start, speed: 9, steer: 0, reverse: false };
      let before = new Map(strollers.people.map((p) => [p, { x: p.x, z: p.z }]));
      let along = link.path.project(car).along;
      let on = link;
      let [popped, changes] = [0, 0];
      for (let t = 0; t < 40; t += DT) {
        along += car.speed * DT;
        if (along > on.path.length) {
          along -= on.path.length;
          on = on.to.arms.map((a) => a.out).filter((l) => l.road !== on.road).sort((a, b) => Math.abs(Math.sin((a.path.pose(0).heading - on.arrival.heading) / 2)) - Math.abs(Math.sin((b.path.pose(0).heading - on.arrival.heading) / 2)))[0] ?? on;
        }
        const eye = { ...car, ...on.path.beside(along, on.road.oneway ? 0 : 2) };
        strollers.update(DT, eye);
        const now = new Map(strollers.people.map((p) => [p, { x: p.x, z: p.z }]));
        for (const [p, at] of [...before, ...now]) {
          if (before.has(p) && now.has(p)) continue;
          changes++;
          if (sees(town, eye, at)) popped++;
        }
        before = now;
      }
      console.log(PLACES[n][1], 'changes', changes, 'seen', popped, 'left', strollers.people.length);
      expect(changes).toBeGreaterThan(0);
      expect(popped).toBe(0);
    });
  });

  it('are the same ones for the same seed, keep the limit, and are hit only by a car on the pavement', () => {
    const list = (seed: number, most = 60) => strollersAt(towns[2], NOON, most, seed).people;
    expect(list(1).map((p) => [p.x, p.z])).toEqual(list(1).map((p) => [p.x, p.z]));
    expect(list(1)[0].x).not.toBe(list(2)[0].x);
    for (const most of [24, 40, 60]) expect(list(1, most).length).toBeLessThanOrEqual(most);
    const strollers = strollersAt(towns[2]);
    const person = strollers.people[0];
    const car = { x: person.x, z: person.z, heading: 0, speed: 5 };
    expect(strollers.hit(car)).toBeDefined();
    person.struckBy(car);
    expect(person.fall).toBeDefined();
    expect(strollers.hit({ ...car, ...towns[2].start })).toBeUndefined();
  });

  it('cost little time', () => {
    const town = towns[2];
    let t0 = performance.now();
    const strollers = strollersAt(town, NOON, 40);
    const fill = performance.now() - t0;
    for (let k = 0; k < 600; k++) strollers.update(1 / 120, { ...town.start, speed: 0 });
    t0 = performance.now();
    const steps = 2400;
    for (let k = 0; k < steps; k++) strollers.update(1 / 120, { ...town.start, speed: 0 });
    const each = ((performance.now() - t0) / steps) * 2;
    console.log('fill', fill.toFixed(0), 'ms; for a picture of 1/60 s', each.toFixed(3), 'ms', strollers.people.length);
    expect(each).toBeLessThan(1.5);
  });
});
