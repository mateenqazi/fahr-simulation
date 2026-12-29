import { beforeAll, describe, expect, it } from 'vitest';
import { area, type Vehicle } from '../src/core/car';
import { tramLinks, tramStop } from '../src/core/hazards/tram';
import { Strollers } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import type { Conditions } from '../src/core/conditions';
import type { Link, Town } from '../src/core/town';
import { TrafficCar } from '../src/core/traffic';
import { besideDoor, DOORS } from '../src/core/transit/doors';
import { Passenger, Passengers, stopsOn, type StopPlace } from '../src/core/transit/Passengers';
import { fullFrankfurt } from './helpers/city';

const DT = 1 / 30;
const RUSH: Conditions = { daytime: 'noon', weather: 'clear' };
let town: Town;
beforeAll(() => void (town = fullFrankfurt()));

const trams = (boarding: string) => [...tramLinks(town)].filter((l) => tramStop(l)?.side?.boarding === boarding && tramStop(l)!.along - l.from.reach > 46);
const buses = () => town.network.links.filter((l) => !l.closed).flatMap((l) => stopsOn(town, l)).filter((s) => s.kind === 'bus' && s.along - s.link.from.reach > 45);

/** One vehicle comes to a stop, seen by a driver who stands on the other side of the road. */
async function visit(place: StopPlace, seed: number, watch?: (scene: { car: TrafficCar; people: Passengers; strollers: Strollers; time: number }) => void, others: (time: number, car: TrafficCar) => Vehicle[] = () => []) {
  const { link, along, kind } = place;
  await town.loadAround(link.path.pose(along), 720);
  const driver = { ...link.path.beside(along, -6), speed: 0 };
  const strollers = new Strollers(town, seed, RUSH);
  const people = new Passengers(town, seed, strollers);
  const lane = kind === 'tram' ? link.lanes.length - 1 : 0;
  const car = new TrafficCar(kind, town.network, link, along - link.from.reach - 34, 0.9, seeded(seed), 1, lane);
  if (kind === 'bus') car.serve(() => [along - link.from.reach]);
  car.onBoard = 40;
  car.welcome = people.welcome;
  let hadVisit = false;
  let time = 0;
  for (; time < 120 && !(hadVisit && !car.visit); time += DT) {
    const all = others(time, car);
    car.update(DT, all, () => 'go', people.distanceToStop(car), false);
    strollers.update(DT, driver);
    people.update(DT, [car, ...all, driver], driver);
    hadVisit ||= !!car.visit;
    watch?.({ car, people, strollers, time });
  }
  return { car, people, strollers, time, driver, hadVisit };
}

describe('passengers at the stops of Frankfurt', () => {
  it('get off, then on, through open doors, and nobody appears or vanishes anywhere else', async () => {
    const places = [...trams('pavement').slice(0, 14).map((l) => stopsOn(town, l).find((s) => s.kind === 'tram')!), ...buses().filter((_, k) => k % 60 === 0)];
    let [off, on, seen] = [0, 0, 0];
    for (const [n, place] of places.entries()) {
      const label = `${place.kind} ${place.link.road.name} ${place.link.id}`;
      let before = new Map<Passenger, { x: number; z: number; mission: string | null }>();
      let isFirst = true;
      const result = await visit(place, n + 1, ({ car, people }) => {
        const doors = DOORS[place.kind].map((d) => besideDoor(car, d));
        const atDoor = (p: { x: number; z: number }) => Math.min(...doors.map((d) => Math.hypot(d.x - p.x, d.z - p.z)));
        const now = new Map(people.people.map((p) => [p, { x: p.x, z: p.z, mission: p.mission }]));
        const inBody = area(car, -0.1);
        for (const [p, at] of now) {
          const last = before.get(p);
          if (last) expect(Math.hypot(at.x - last.x, at.z - last.z), label).toBeLessThan(2 * DT + 1e-6);
          else if (at.mission === 'alight') {
            off++;
            expect(atDoor(at), label).toBeLessThan(0.7);
            expect(car.visit!.open, label).toBe(1);
          }
          // Inside of the walls, there is only the way through a door.
          if (inBody(at)) expect(atDoor(at), label).toBeLessThan(0.75);
          if (at.mission === 'board' && last?.mission === 'wait') expect(car.visit!.phase, label).toBe('boarding');
          if (p.isOnRoad) {
            expect(car.speed, label).toBe(0);
            expect(car.visit!.open, label).toBeGreaterThan(0);
          }
        }
        for (const [p, last] of before) if (!now.has(p) && last.mission === 'board') {
          on++;
          expect(atDoor(last), label).toBeLessThan(0.7);
        }
        before = now;
        isFirst = false;
      });
      expect(isFirst).toBe(false);
      expect(result.hadVisit, label).toBe(true);
      expect(result.car.visit, `${label} never left`).toBeNull();
      if (result.car.onBoard !== 40) seen++;
    }
    expect(off).toBeGreaterThan(15);
    expect(on).toBeGreaterThan(8);
    expect(seen).toBeGreaterThan(places.length / 3);
  });

  it('walk on along the pavement after they got off', async () => {
    const place = stopsOn(town, trams('pavement')[0]).find((s) => s.kind === 'tram')!;
    const got = new Set<Passenger>();
    const { strollers, people, driver, car } = await visit(place, 5, ({ people }) => people.people.forEach((p) => p.mission === 'alight' && got.add(p)));
    expect(got.size).toBeGreaterThan(0);
    for (let t = 0; t < 12; t += DT) {
      strollers.update(DT, driver);
      people.update(DT, [car], driver);
    }
    for (const p of got) {
      expect(p.mission).toBeNull();
      expect(p.isOnRoad).toBe(false);
      expect(town.network.onRoad(p)).toBe(false);
      expect(town.hitsBuilding(p)).toBe(false);
    }
  });

  it('are not sent over a lane to an island that the simplified road does not have', async () => {
    const link = trams('island')[0];
    const place = stopsOn(town, link).find((s) => s.kind === 'tram')!;
    let most = 0;
    const { car, hadVisit } = await visit(place, 3, ({ people }) => (most = Math.max(most, people.onRoad.length)));
    expect(hadVisit).toBe(true);
    expect(car.visit).toBeNull();
    expect(most).toBe(0);
  });

  it('do not step in front of somebody who comes past between the bus and the pavement, and that one stops for them', async () => {
    // A cyclist beside the bus, as on a cycle lane
    const straight = buses().filter((s) => s.link.path.bends.every((b) => b.radius > 100) && s.along > 90 && s.link.lanes.length === 1);
    let [waited, nearest, met] = [0, Infinity, 0];
    for (const [n, place] of straight.filter((_, k) => k % 12 === 0).slice(0, 10).entries()) {
      let rider: { along: number; speed: number } | null = null;
      const at = () => ({ ...place.link.path.beside(rider!.along, place.link.lanes[0] + 1.9), speed: rider!.speed, size: { length: 1.8, width: 0.6 } });
      const { car } = await visit(place, n + 20, ({ car, people }) => {
        if (!rider) return;
        const free = people.distanceToStop(at());
        const wanted = Math.min(5, Math.sqrt(2 * 2.5 * Math.max(0, free - 0.3)));
        rider.speed = Math.max(0, rider.speed + Math.max(-4 * DT, Math.min(1.5 * DT, wanted - rider.speed)));
        rider.along += rider.speed * DT;
        if (car.visit?.open && rider.speed < 0.2) waited += DT;
        const p = at();
        for (const q of people.onRoad) if (rider.along < place.along + 8) {
          met++;
          nearest = Math.min(nearest, Math.hypot(q.x - p.x, q.z - p.z));
        }
      }, (_time, car) => {
        if (car.visit && !rider) rider = { along: place.along - 24, speed: 5 };
        return rider ? [at()] : [];
      });
      expect(car.visit).toBeNull();
    }
    expect(met).toBeGreaterThan(30);
    expect(waited).toBeGreaterThan(5);
    expect(nearest).toBeGreaterThan(0.6);
  });

  it('are the same for the same seed', async () => {
    const place = buses()[40];
    const log = async (seed: number) => {
      const list: string[] = [];
      await visit(place, seed, ({ people, time }) => void (Math.round(time / DT) % 30 || list.push(people.people.map((p) => `${p.mission} ${p.x.toFixed(2)}`).join())));
      return list;
    };
    expect(await log(4)).toEqual(await log(4));
  });

  it('knows no stop on the closed side of a road', () => {
    for (const link of town.network.links.slice(0, 3000) as Link[]) for (const s of stopsOn(town, link)) expect(s.link).toBe(link);
  });
});
