import { describe, expect, it } from 'vitest';
import { overlap, type CarState } from '../src/core/car';
import { Exam, exitsOf } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { crossingAhead } from '../src/core/town';
import { FRANKFURT as town } from '../src/core/town/frankfurt';
import { Traffic } from '../src/core/traffic';
import { QUIET } from './helpers/robot';

const DT = 1 / 60;
const { network } = town;

describe('Frankfurt Westend', () => {
  it('has the real streets, and nobody gets stuck in them', () => {
    const names = new Set(network.roads.map((r) => r.name));
    for (const name of ['Bockenheimer Landstraße', 'Mendelssohnstraße', 'Siesmayerstraße', 'Liebigstraße', 'Eppsteiner Straße']) expect(names).toContain(name);
    const open = network.links.filter((l) => !l.closed);
    for (const link of open) expect(exitsOf(link).length, link.road.name).toBeGreaterThan(0);
    // Bockenheimer Landstraße and Siesmayerstraße / Mendelssohnstraße meet about 200 m west of the middle.
    const junction = network.nearestNode({ x: -222, z: -84 });
    expect(new Set(junction.arms.map((a) => a.out.road.name))).toContain('Bockenheimer Landstraße');
    expect(junction.arms[0].in.arrival.control).toBe('light');
  });

  it('knows one-way streets', () => {
    const exam = new Exam('free', seeded(1), undefined, town);
    const { path } = network.links.find((l) => l.road.oneway && l.closed && !l.road.closed && l.path.length > 80 && l.path.points.length === 2)!;
    const place = path.pose(path.length / 2);
    const drive = (heading: number) => {
      const car: CarState = { ...place, heading, speed: 6, steer: 0, reverse: false };
      for (let t = 0; t < 2; t += DT) exam.update(DT, car, QUIET);
      return exam.faults.map((f) => f.id);
    };
    expect(drive(place.heading + Math.PI)).toEqual([]);
    expect(drive(place.heading)).toEqual(['noEntry']);
  });

  it('sees the nearer one of two zebra crossings', () => {
    for (const crossing of town.crossings)
      for (const link of crossing.road.links) {
        if (link.closed) continue;
        const along = link === crossing.road.links[0] ? crossing.metres : link.path.length - crossing.metres;
        const car = { ...link.path.beside(along - 8, link.lane), speed: 5 };
        expect(crossingAhead(car, town)?.crossing, link.road.name).toBe(crossing);
      }
  });

  it('has room for the parked cars', () => {
    expect(town.parked.length).toBeGreaterThan(500);
    town.parked.forEach((p, n) => {
      expect(town.hitsBuilding(p), `car ${n}`).toBe(false);
      expect(network.junctionAt(p)).toBeNull();
      const { oneway } = network.locate(p).road;
      expect(oneway).toBe(true);
    });
  });

  for (const seed of [1, 2, 3, 4, 5, 6])
    it(`has traffic without crashes or jams (${seed})`, () => {
      const traffic = new Traffic(seeded(seed), undefined, 1, undefined, town);
      const people = new Pedestrians(seeded(seed + 30), town);
      expect(traffic.cars).toHaveLength(town.carCount);
      const still = traffic.cars.map(() => 0);
      let way = 0;
      let frame = 0;
      for (let t = 0; t < 400; t += DT) {
        traffic.update(DT, t, null, (c) => people.distanceToStop(c));
        people.update(DT, traffic.cars);
        frame++;
        traffic.cars.forEach((car, n) => {
          const where = `car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()}, ${car.z.toFixed()}`;
          still[n] = car.speed < 0.1 ? still[n] + DT : 0;
          way += car.speed * DT;
          if (still[n] > 75) throw new Error(`jam: ${where}`);
          if (!network.onRoad(car)) throw new Error(`off the road: ${where}`);
          if (people.hit(car)) throw new Error(`person hit: ${where}`);
          // Parked cars do not move: every tenth picture is enough.
          if (frame % 10 === 0 && town.parked.some((p) => Math.abs(p.x - car.x) < 6 && Math.abs(p.z - car.z) < 6 && overlap(p, car))) throw new Error(`parked car hit: ${where}`);
          if (traffic.cars.some((o, m) => m > n && Math.abs(o.x - car.x) < 8 && overlap(car, o))) throw new Error(`crash: ${where}`);
        });
      }
      expect(way / traffic.cars.length).toBeGreaterThan(1200);
    }, 180000);
});
