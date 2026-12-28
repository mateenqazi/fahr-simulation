import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { rumbleOf } from '../src/audio/tyres';
import { atRest } from '../src/core/car/dynamics';
import { corners, covers, overlap, stepCar, type CarState } from '../src/core/car';
import { createTask, siteNear, siteOn } from '../src/core/exam/tasks';
import { Doors } from '../src/core/hazards/Doors';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { createCity, cycleBands, PRACTICE_TOWN, standsOnRoad, type ParkedCar, type Road, type Town } from '../src/core/town';
import { BAYS, isAllowedToPark, paceOn, PARKING_FLAGS } from '../src/core/town/roadTags';
import { gripOn, surfaceUnder } from '../src/core/town/roadSurface';
import { planFurniture } from '../src/render/town/furniture/plan';
import type { Part } from '../src/render/town/part';
import { mappedLamps } from '../src/render/town/streetLamps';
import { parkingOf, runsOf, surfaceOf } from '../tools/roadTags';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const files = { streets: read('streets'), land: read('land'), places: read('places'), details: read('details'), life: read('life'), roads: read('roads'), square: async (key: string) => read(key) };
const city = (district: string, more = {}) => createCity({ ...files, ...more }, district);
const town = city('Sachsenhausen-Nord');
const named = (name: string) => town.network.roads.filter((r) => r.name === name);
const cornersOf = (car: ParkedCar) => {
  const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
  return [-1, 0, 1].flatMap((a) => [-1, 1].map((b) => ({ x: car.x + (sin * a * car.size!.length + cos * b * car.size!.width) / 2, z: car.z + (-cos * a * car.size!.length + sin * b * car.size!.width) / 2 })));
};

describe('the tags of OpenStreetMap', () => {
  it('are read as they are written, and nothing is guessed', () => {
    expect(surfaceOf({ surface: 'sett', smoothness: 'bad' })).toEqual({ surface: 'sett', rough: 1 });
    expect(surfaceOf({ surface: 'paved' })).toBeUndefined();
    expect(surfaceOf({})).toBeUndefined();
    expect(parkingOf({}, 'right')).toBeUndefined();
    expect(parkingOf({ 'parking:both': 'no', 'parking:both:restriction': 'no_stopping' }, 'left')).toEqual({ kind: 'no', orientation: 'parallel', flags: PARKING_FLAGS.NO_STOPPING });
    expect(parkingOf({ 'parking:right': 'street_side', 'parking:right:orientation': 'diagonal', 'parking:both:fee': 'yes' }, 'right')).toEqual({ kind: 'street_side', orientation: 'diagonal', flags: PARKING_FLAGS.FEE });
    // Only at some times
    expect(parkingOf({ 'parking:both': 'lane', 'parking:both:orientation': 'parallel', 'parking:both:restriction': 'no_stopping @ (Mo-Fr 07:00-19:00)' }, 'right')!.flags).toBe(0);
  });

  it('give short stretches to their neighbours', () => {
    expect(runsOf(['a', 'a', 'a', 'a', 'b', 'a', 'a', 'c', 'c', 'c', 'c'], 55, 15)).toEqual([{ from: 0, to: 35, value: 'a' }, { from: 35, to: 55, value: 'c' }]);
  });

  it('belong to the roads of this map', () => {
    expect(files.roads.roads).toBe(town.network.roads.length);
    expect(city('Bornheim', { roads: { ...files.roads, roads: 5 } }).tags).toBeUndefined();
  });
});

describe('the surface of real streets', () => {
  it('has the stones of known streets', () => {
    for (const [name, surface] of [['Höchster Markt', 'sett'], ['Antoniterstraße', 'sett'], ['Günthersburgallee', 'sett'], ['Rotlintstraße', 'sett'], ['Abtsgäßchen', 'sett'], ['Alt-Rödelheim', 'paving']])
      expect(named(name).some((r) => town.tags!.surfacesOf(r).some((s) => s.surface === surface)), name).toBe(true);
    for (const name of ['Mainzer Landstraße', 'Friedberger Landstraße', 'Hanauer Landstraße']) for (const r of named(name)) expect(town.tags!.surfacesOf(r).filter((s) => s.surface !== 'asphalt'), name).toEqual([]);
  });

  const roll = (where: Town, road: Road, along: number, more: { brake?: number; grip?: number; simulation?: boolean } = {}) => {
    const car: CarState = { ...road.path.beside(along, 0), speed: 8, steer: 0, reverse: false, motion: atRest() };
    for (let t = 0; t < 0.5; t += 1 / 120) stepCar(car, { throttle: 0, brake: more.brake ?? 0, steer: 0, simulation: more.simulation ?? true }, 1 / 120, more.grip ?? 1, where);
    return car;
  };

  it('is felt on stones, and asphalt stays exactly as it was', () => {
    const plain = city('Sachsenhausen-Nord', { roads: undefined });
    const long = (r: Road) => r.path.length > 90 && r.path.points.length === 2;
    const middle = (r: Road) => r.path.length / 2;
    const smooth = town.network.roads.filter((r) => long(r) && !town.tags!.surfacesOf(r).length).slice(0, 60);
    for (const r of smooth) for (const more of [{}, { brake: 1 }, { brake: 1, grip: 0.62 }, { brake: 1, simulation: false }])
      expect(roll(town, r, middle(r), more)).toEqual(roll(plain, plain.network.roads[r.id], middle(r), more));

    const sett = town.network.roads.find((r) => long(r) && town.tags!.surfacesOf(r).length === 1 && town.tags!.surfacesOf(r)[0].surface === 'sett')!;
    const other = plain.network.roads[sett.id];
    const [stones, tar] = [roll(town, sett, middle(sett)), roll(plain, other, middle(sett))];
    expect(stones.motion!.paving).toBe('sett');
    expect(stones.motion!.jolt).toBeGreaterThan(tar.motion!.jolt);
    // The body trembles; it does not jump.
    expect(stones.motion!.jolt).toBeLessThan(0.03);
    expect(stones.speed).toBeGreaterThan(tar.speed - 0.2);
    const lost = (grip: number) => roll(town, sett, middle(sett), { brake: 1, grip }).speed - roll(plain, other, middle(sett), { brake: 1, grip }).speed;
    expect(lost(1)).toBeGreaterThan(0);
    expect(lost(0.62)).toBeGreaterThan(lost(1));
    expect(paceOn(sett)).toBeLessThan(1);
    expect(paceOn(smooth[0])).toBe(1);
  });

  it('does not exist in the practice town', () => {
    expect(surfaceUnder(PRACTICE_TOWN.start, PRACTICE_TOWN)).toBeUndefined();
    expect(gripOn(undefined, 0.62)).toBe(0.62);
  });

  it('is heard only on stones, louder with the speed', () => {
    expect(rumbleOf(undefined, 0, 10)).toBeNull();
    expect(rumbleOf('sett', 0.45, 0)).toBeNull();
    expect(rumbleOf('sett', 0.45, 12)!.volume).toBeGreaterThan(rumbleOf('sett', 0.45, 5)!.volume);
    expect(rumbleOf('cobble', 0.85, 8)!.volume).toBeGreaterThan(rumbleOf('paving', 0.18, 8)!.volume);
  });

  it('is asphalt where the car brakes for the exercise', () => {
    for (const link of town.network.links) {
      const site = !link.closed && siteOn(town, 'emergency', link);
      if (site) expect(surfaceUnder(link.path.pose(site.along), town), link.road.name).toBeUndefined();
    }
  });
});

for (const district of ['Bornheim', 'Sachsenhausen-Nord', 'Höchst']) describe(`parked cars in ${district}`, () => {
  let here: Town, roads: Road[];
  beforeAll(async () => {
    here = city(district);
    await here.loadAround(here.start, 800);
    roads = [...here.network.roadsNear(here.start, 600)];
  });

  it('stand where the map allows it, and never on a lane, a zebra, in a junction or a house', () => {
    const count = { behind: 0, kerb: 0 };
    for (const road of roads) for (const car of here.parkedOn(road)) {
      const { along, right, far } = road.path.project(car);
      const where = `${road.name} ${along.toFixed(1)}`;
      const section = here.tags!.parkingAt(road, right, along);
      if (section) expect(isAllowedToPark(section), where).toBe(true);
      if (!car.up) {
        expect(road.oneway && far > 2.8, where).toBe(true);
        if (section) expect(standsOnRoad(road, section), where).toBe(true);
        count.kerb++;
        continue;
      }
      count.behind++;
      expect(section, where).toBeDefined();
      for (const p of cornersOf(car)) {
        expect(here.network.onRoad(p), where).toBe(false);
        expect(here.network.junctionAt(p), where).toBeNull();
        expect(here.hitsBuilding(p), where).toBe(false);
        expect(here.network.locate(p).road, where).toBe(road);
        const back = road.path.project(p).far - road.half;
        expect(back, where).toBeLessThan(BAYS[section!.orientation].deep + 0.1);
        for (const band of cycleBands(road)) if (band.isTrack) expect(Math.sign(right), where).not.toBe(band.link === road.links[0] ? 1 : -1);
        for (const tree of here.details!.trees.near(p, 1)) expect(Math.hypot(tree.x - p.x, tree.z - p.z), where).toBeGreaterThan(0.25);
      }
      for (const c of here.crossingsNear(car, 12)) if (c.road === road) expect(Math.abs(c.metres - along) - 2, where).toBeGreaterThan(4);
    }
    console.log(district, count);
    expect(count.behind).toBeGreaterThan(40);
  });

  it('do not touch each other behind the kerb', () => {
    for (const road of roads) for (const car of here.parkedOn(road)) if (car.up) for (const other of here.parkedNear(car, 8)) if (other !== car && overlap(car, other)) throw new Error(`two cars in ${road.name}`);
  });

  it('leave the lamps and the furniture free', () => {
    const { size } = here.squares!;
    let [all, hit] = [0, 0];
    const kinds: Record<string, number> = {};
    for (const square of here.loaded.values()) {
      if (Math.hypot(square.x + 200 - here.start.x, square.z + 200 - here.start.z) > 500) continue;
      const part = { town: here, square, objects: [], seed: 1, nodes: [], crossings: [], buildings: [], blocks: square.blocks, trees: [], barriers: [], land: [],
        roads: [...here.network.roadsNear({ x: square.x + 200, z: square.z + 200 }, size / 2)],
        owns: ({ path }: Road, metres: number) => here.squareAt(path.pose(Math.min(path.length, Math.max(0, metres)))).join('_') === square.key } as Part;
      const lamps = mappedLamps(part);
      const plan = planFurniture(part);
      let step = plan.next();
      while (!step.done) step = plan.next();
      for (const [kind, things] of [...Object.entries(step.value), ['lamps', lamps] as const]) for (const { x, z } of things) {
        all++;
        for (const car of here.parkedNear({ x, z }, 6)) {
          const [dx, dz, sin, cos] = [x - car.x, z - car.z, Math.sin(car.heading), Math.cos(car.heading)];
          if (Math.abs(dx * sin - dz * cos) < car.size!.length / 2 && Math.abs(dx * cos + dz * sin) < car.size!.width / 2) { hit++; kinds[kind] = (kinds[kind] ?? 0) + 1; }
        }
      }
    }
    console.log(district, 'things', all, 'inside a car', hit, kinds);
    expect(hit / all).toBeLessThan(0.01);
  });

  it('are more at night, and the same ones come back by day', () => {
    const list = () => roads.flatMap((road) => here.parkedOn(road)).map((c) => `${c.x} ${c.z}`);
    const day = list();
    here.isNight = true;
    const night = new Set(list());
    here.isNight = false;
    expect(night.size).toBeGreaterThan(day.length);
    expect(day.every((c) => night.has(c))).toBe(true);
    expect(list()).toEqual(day);
  });

  it('have nobody inside who wants to cross the road', () => {
    const walkers = new Pedestrians(seeded(1), here, 1, 5, here.start);
    const strays = walkers.people.filter((p) => p.isStray);
    expect(strays.length).toBeGreaterThan(20);
    // They also walk on the pavement and over the road for some time.
    for (let t = 0; t < 40; t += 0.5) {
      walkers.update(0.5, []);
      for (const p of walkers.people) for (const car of here.parkedOn(p.crossing.road)) if (car.up) expect(covers(car, p), `${p.crossing.road.name}`).toBe(false);
    }
  });

  it('open their doors only beside the road, and leave room for the exercises', () => {
    for (const road of roads.slice(0, 200)) for (const link of road.links) {
      const site = !link.closed && siteOn(here, 'bay', link);
      if (!site) continue;
      const task = createTask('bay', site, () => {}, () => {}, () => 0.5);
      for (const car of here.parkedNear(link.path.beside(site.along, road.half + 2.5), 12)) for (const p of cornersOf(car)) expect((task as unknown as { inside(q: typeof p): boolean }).inside(p)).toBe(false);
    }
    expect(siteNear(here, 'parallel', here.start)).not.toBeNull();
    const doors = new Doors(here, 1, 1);
    const diagonal = roads.flatMap((r) => here.bayRowsOn(r)).find((row) => row.orientation !== 'parallel' && row.side > 0 && row.count > 8);
    if (diagonal) {
      const { road, from, to } = diagonal;
      for (let s = from - 24; s < to; s += 0.5) doors.update(1 / 60, { ...road.path.beside(s, 2), speed: 8, steer: 0, reverse: false });
      for (const door of doors.doors) for (const p of corners({ ...door, steer: 0, reverse: false })) if (here.network.onRoad(p)) expect(Math.abs(Math.cos(door.heading - road.path.pose(from).heading))).toBeGreaterThan(0.9);
    }
  });
});

it('finds the parked cars around a place quickly', () => {
  const p = town.start;
  for (const _ of town.parkedNear(p, 190));
  const began = performance.now();
  for (let k = 0; k < 2000; k++) for (const _ of town.parkedNear(p, 8));
  expect((performance.now() - began) / 2000).toBeLessThan(0.2);
});
