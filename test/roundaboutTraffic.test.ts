import { describe, expect, it } from 'vitest';
import { overlap } from '../src/core/car';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { isInRing, type Node } from '../src/core/town';
import { Traffic, type TrafficCar } from '../src/core/traffic';
import { ROUND_TOWN } from './helpers/roundTown';

const DT = 1 / 60;
const town = ROUND_TOWN;

describe('the traffic at roundabouts', () => {
  it('drives for minutes without a crash or a jam, with several cars in a ring', () => {
    let most = 0;
    let through = 0;
    for (const [count, seeds] of [[14, 6], [24, 4]] as const)
      for (let seed = 1; seed <= seeds; seed++) {
        const traffic = new Traffic(seeded(seed), undefined, 1, count, town);
        const people = new Pedestrians(seeded(seed + 30), town);
        const still = traffic.cars.map(() => 0);
        const inside = traffic.cars.map((): Node | null => null);
        let way = 0;
        for (let t = 0; t < 400; t += DT) {
          traffic.update(DT, t, null, (c) => people.distanceToStop(c));
          people.update(DT, traffic.cars);
          const rings = new Map<Node, number>();
          traffic.cars.forEach((car, n) => {
            const where = `${count} cars, seed ${seed}, car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()}, ${car.z.toFixed()}`;
            still[n] = car.speed < 0.1 ? still[n] + DT : 0;
            way += car.speed * DT;
            if (still[n] > 60) throw new Error(`jam: ${where}`);
            if (!town.network.onRoad(car)) throw new Error(`off the road: ${where}`);
            if (people.hit(car)) throw new Error(`person hit: ${where}`);
            if (traffic.cars.some((o, m) => m > n && overlap(car, o))) throw new Error(`crash: ${where}`);
            const node = town.network.roundNear(car);
            if (node && isInRing(car, node)) rings.set(node, (rings.get(node) ?? 0) + 1);
            if (node && !inside[n]) through++;
            inside[n] = node ?? null;
          });
          most = Math.max(most, ...rings.values());
        }
        expect(way / traffic.cars.length, `${count} cars, seed ${seed}`).toBeGreaterThan(count > 20 ? 1000 : 1500);
      }
    expect(through).toBeGreaterThan(500);
    expect(most).toBeGreaterThanOrEqual(3);
  });

  it('signals to the right before it leaves the ring, and never on the way in', () => {
    const traffic = new Traffic(seeded(3), undefined, 1, 14, town);
    const before = new Map<TrafficCar, { inside: boolean; signal: number }>();
    let [entries, exits] = [0, 0];
    for (let t = 0; t < 300; t += DT) {
      traffic.update(DT, t, null);
      for (const car of traffic.cars) {
        const inside = !!town.network.roundNear(car);
        const last = before.get(car);
        if (last && inside && !last.inside) entries++;
        if (last?.inside && !inside) {
          exits++;
          expect(last.signal).toBe(1);
        }
        if (!car.isInJunction && car.approach.arrival.node.round) expect(car.signal).toBe(0);
        before.set(car, { inside, signal: car.signal });
      }
    }
    expect(entries).toBeGreaterThan(20);
    expect(exits).toBeGreaterThan(20);
  });
});
