import { describe, expect, it } from 'vitest';
import { Drive } from '../src/app/Drive';
import { covers, sizeOf } from '../src/core/car';
import type { Conditions } from '../src/core/conditions';
import { densityAt, type Density } from '../src/core/hazards';
import { tramLinks, tramStop } from '../src/core/hazards/tram';
import type { Session } from '../src/core/session';
import type { Link, Town } from '../src/core/town';
import type { TrafficCar } from '../src/core/traffic';
import { Passenger, stopsOn } from '../src/core/transit/Passengers';
import { fullFrankfurt } from './helpers/city';

const DT = 1 / 30;
const town: Town = fullFrankfurt();
/** Streets with a stop, in the centre and outside of it */
const PLACES: Record<string, { street: string; kind: 'bus' | 'tram'; name?: RegExp }> = {
  'Hauptbahnhof, Münchener Straße': { street: 'Münchener Straße', kind: 'tram' },
  Hauptbahnhof: { street: 'Am Hauptbahnhof', kind: 'tram' },
  Konstablerwache: { street: 'Kurt-Schumacher-Straße', kind: 'tram' },
  'Schweizer Straße': { street: 'Schweizer Straße', kind: 'tram' },
  Niederrad: { street: 'Bruchfeldstraße', kind: 'tram' },
  Bornheim: { street: 'Saalburgstraße', kind: 'tram' },
  'Eschersheimer Landstraße, bus': { street: 'Eschersheimer Landstraße', kind: 'bus' },
};
const linkAt = ({ street, kind }: (typeof PLACES)[string]) => {
  const all = town.network.links.filter((l) => !l.closed && l.road.name === street && stopsOn(town, l).some((s) => s.kind === kind && s.along - l.from.reach > 35));
  return all.sort((a, b) => b.path.length - a.path.length)[0];
};

async function begin(link: Link, kind: 'bus' | 'tram', conditions: Conditions, seed: number, density: Density = densityAt(conditions.daytime, conditions.week)) {
  const stop = stopsOn(town, link).find((s) => s.kind === kind && s.along - link.from.reach > 35)!;
  await town.loadAround(link.path.pose(stop.along), 720);
  // The learner stands on the other side of the road, or where it begins.
  const start = link.path.beside(Math.max(link.from.reach + 5, stop.along - 70), link.lanes[0]);
  const session: Session = { kind: 'free', seed, map: 'frankfurt', start, conditions, hazards: { density, hazards: true }, meets: kind };
  return { drive: new Drive('free', conditions, town, session), stop };
}

/** Looks at everything that must never happen. */
function watch(drive: Drive, seconds: number, move?: (time: number) => void) {
  const seen = { visits: 0, off: 0, on: 0, longest: 0, faults: [] as string[], most: 0, stops: new Set<string>() };
  const begun = new Map<TrafficCar, number>();
  const missions = new Map<Passenger, string | null>();
  for (let time = 0; time < seconds; time += DT) {
    move?.(time);
    drive.moveOthers(DT, time, { car: drive.car, signal: 0 });
    const riders = drive.passengers.people;
    // At an island, which the simplified road does not have, nobody may walk to or from the doors. Other stops may lie around the corner.
    for (const { car } of drive.passengers.visits) {
      const { link } = car.here;
      const at = stopsOn(town, link).find((s) => s.kind === car.model && Math.abs(s.along - link.path.project(car).along) < 3);
      seen.stops.add(`${link.road.name} ${at?.boarding}`);
      if (at?.boarding === 'island') seen.faults.push(`people at the island ${link.road.name}`);
    }
    seen.most = Math.max(seen.most, drive.strollers.people.length);
    for (const car of drive.traffic.cars) {
      if (car.visit && !begun.has(car)) begun.set(car, time);
      if (!car.visit && begun.has(car)) {
        begun.delete(car);
        seen.visits++;
      }
      if (car.visit) seen.longest = Math.max(seen.longest, car.visit.standing);
      if (car.visit && car.visit.open > 0 && car.speed > 0) seen.faults.push(`moves with open doors: ${car.here.link.road.name}`);
      // Nobody is run over, and nobody walks through a car that drives.
      if (car.speed > 0.3) for (const p of riders) if (Math.abs(p.x - car.x) < 20 && Math.abs(p.z - car.z) < 20 && covers(car, p)) seen.faults.push(`${car.model} drives through a passenger (${p.mission}) at ${time.toFixed(1)}`);
    }
    for (const p of riders) {
      const before = missions.get(p);
      if (before !== p.mission) {
        if (p.mission === 'alight') seen.off++;
        if (p.mission === 'board') seen.on++;
        missions.set(p, p.mission);
      }
      if (!p.isOnRoad && p.mission === 'wait' && town.hitsBuilding(p)) seen.faults.push('waits inside a house');
    }
  }
  return seen;
}

/** What happened at all places together */
const total = { visits: 0, off: 0, on: 0 };

describe('stops of Frankfurt with everything around them', () => {
  const CASES: [string, Conditions, number][] = [
    ['Hauptbahnhof, Münchener Straße', { daytime: 'morning', weather: 'clear' }, 1],
    ['Hauptbahnhof', { daytime: 'evening', weather: 'rain' }, 2],
    ['Konstablerwache', { daytime: 'noon', weather: 'clear' }, 3],
    ['Schweizer Straße', { daytime: 'night', weather: 'clear' }, 4],
    ['Niederrad', { daytime: 'day', weather: 'rain' }, 5],
    ['Bornheim', { daytime: 'noon', weather: 'clear', week: 'free' }, 6],
    ['Eschersheimer Landstraße, bus', { daytime: 'morning', weather: 'fog' }, 7],
  ];
  it.each(CASES)('%s works without an accident or a jam', async (name, conditions, seed) => {
    const place = PLACES[name];
    const link = linkAt(place);
    expect(link, name).toBeDefined();
    const { drive } = await begin(link, place.kind, conditions, seed);
    // Two and a half minutes
    const seen = watch(drive, 150);
    expect(seen.faults.slice(0, 5)).toEqual([]);
    expect(seen.visits).toBeGreaterThan(0);
    // The longest wait: 35 seconds of boarding, the doors, and one red light
    expect(seen.longest).toBeLessThan(170);
    for (const key of ['visits', 'off', 'on'] as const) total[key] += seen[key];
  }, 120_000);

  it('shows enough people who get off and on for these checks to mean something', () => {
    console.log('Seen at the stops:', JSON.stringify(total));
    expect(total.visits).toBeGreaterThan(10);
    expect(total.off).toBeGreaterThan(10);
    expect(total.on).toBeGreaterThan(8);
  });

  it('lets a tram leave after somebody stood in its door for a long time', async () => {
    const link = linkAt(PLACES['Hauptbahnhof, Münchener Straße']);
    const { drive } = await begin(link, 'tram', { daytime: 'day', weather: 'clear' }, 9);
    const tram = drive.traffic.cars.find((c) => c.model === 'tram' && c.here.link === link)!;
    let time = 0;
    const step = () => drive.moveOthers(DT, (time += DT), { car: drive.car, signal: 0 });
    while (time < 60 && tram.visit?.phase !== 'clearing') step();
    const { visit } = tram;
    const host = visit!.host!;
    expect(host).not.toBeNull();
    const isClear = host.isClear.bind(host);
    host.isClear = () => false;
    const at = { x: tram.x, z: tram.z };
    for (let t = 0; t < 40; t += DT) step();
    expect({ x: tram.x, z: tram.z }).toEqual(at);
    expect(visit!.open).toBeGreaterThan(0);
    host.isClear = isClear;
    for (let t = 0; t < 160 && tram.visit; t += DT) step();
    expect(tram.visit).toBeNull();
  }, 60_000);

  it('keeps a passenger whom the learner hits down, and nobody else walks into the car', async () => {
    const link = linkAt(PLACES.Niederrad);
    const { drive } = await begin(link, 'tram', { daytime: 'noon', weather: 'clear' }, 10);
    let time = 0;
    const step = () => drive.moveOthers(DT, (time += DT), { car: drive.car, signal: 0 });
    while (time < 90 && !drive.passengers.people.some((p) => p.mission === 'wait')) step();
    const person = drive.passengers.people.find((p) => p.mission === 'wait')!;
    person.struckBy({ ...drive.car, x: person.x - 1, z: person.z, speed: 6 });
    expect(person.fall).toBeDefined();
    for (let t = 0; t < 45; t += DT) step();
    expect(person.fall!.angle).toBeGreaterThan(1.5);
    expect(person.walking).toBe(false);
    // Trams still come and go.
    const seen = watch(drive, 60);
    expect(seen.longest).toBeLessThan(170);
  }, 60_000);

  it('stands still in a pause and goes on afterwards as if nothing had happened', async () => {
    const link = linkAt(PLACES['Schweizer Straße']);
    const run = async (pause: boolean) => {
      const { drive } = await begin(link, 'tram', { daytime: 'day', weather: 'clear' }, 11);
      const pedals = { throttle: 0, brake: 1, steer: 0 };
      const eyes = { look: 0 as const, mirror: false };
      for (let k = 0; k < 60 * 20; k++) {
        // In a pause, the game does not call the drive at all; a long step afterwards is cut up.
        if (pause && k === 700) drive.update(0, pedals, eyes);
        drive.update(1 / 60, pedals, eyes);
      }
      return drive.traffic.cars.filter((c) => c.isOnRails).map((c) => `${c.x.toFixed(3)} ${c.visit?.phase}`).concat(drive.passengers.people.map((p) => `${p.mission} ${p.x.toFixed(3)}`));
    };
    expect(await run(true)).toEqual(await run(false));
  }, 60_000);

  it('follows the learner through the city without leaving anybody behind', async () => {
    const links = [...tramLinks(town)].filter((l) => tramStop(l)?.side?.boarding === 'pavement' && l.path.length > 100);
    const { drive } = await begin(linkAt(PLACES['Schweizer Straße']), 'tram', { daytime: 'noon', weather: 'clear' }, 12);
    // Jumps from stop to stop, much faster than anybody drives
    for (let n = 0; n < 12; n++) {
      const link = links[(n * 17) % links.length];
      const p = link.path.beside(link.path.length / 2, link.lanes[0]);
      await town.loadAround(p, 720);
      Object.assign(drive.car, p, { speed: 0 });
      const seen = watch(drive, 6);
      expect(seen.faults).toEqual([]);
      expect(seen.most).toBeLessThan(60);
      for (const q of drive.passengers.people) expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThan(260);
    }
    expect(sizeOf(drive.car).length).toBeGreaterThan(0);
  }, 60_000);
});
