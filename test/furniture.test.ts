import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Roadside, type RoadObject } from '../src/core/car/roadside';
import { Exam } from '../src/core/exam';
import { Hazards } from '../src/core/hazards';
import { busPlacesOn, busStopsOn } from '../src/core/hazards/tram';
import { seeded } from '../src/core/random';
import { createCity, PRACTICE_TOWN, ZEBRA, type Point, type Square, type Town } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { entranceName, hasSuburban, hasUnderground, planFurniture, type FurniturePlan, type ThingKind } from '../src/render/town/furniture/plan';
import { inSquare, middleOf, MOST } from '../src/render/town/furniture/room';
import type { Part } from '../src/render/town/part';
import { addSolids } from '../src/render/town/roadside';
import { addStreetLamps, isLit, mappedLamps } from '../src/render/town/streetLamps';

const read = (file: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${file}.json`, 'utf8'));
const files = { streets: read('streets'), land: read('land'), places: read('places'), details: read('details'), life: read('life'), square: async (key: string) => read(key) };
const DISTRICTS = ['Innenstadt', 'Bornheim', 'Höchst'];

/** One square, as CityView gives it to the parts of the picture */
function partOf(town: Town, square: Square): Part {
  const { size } = town.squares!;
  const middle = { x: square.x + size / 2, z: square.z + size / 2 };
  const objects: RoadObject[] = [];
  return {
    town, square, objects, seed: 1, nodes: [], crossings: [], buildings: [], blocks: square.blocks, trees: [], barriers: [], land: [],
    roads: [...town.network.roadsNear(middle, size / 2)],
    owns: ({ path }, metres) => town.squareAt(path.pose(Math.min(path.length, Math.max(0, metres)))).join('_') === square.key,
  };
}
/** The squares whose neighbours are all loaded */
async function around(district: string, radius = 720) {
  const town = createCity(files, district);
  await town.loadAround(town.start, radius);
  const near = [...town.loaded.values()].filter((s) => Math.max(Math.abs(s.x + 200 - town.start.x), Math.abs(s.z + 200 - town.start.z)) < radius - 200);
  return { town, parts: near.map((square) => partOf(town, square)) };
}
function planOf(part: Part): FurniturePlan {
  const steps = planFurniture(part);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

describe('real street furniture', () => {
  for (const district of DISTRICTS) it(`stands beside the roads of ${district}, near its mapped place`, async () => {
    const { town, parts } = await around(district);
    const { life, network } = town;
    const drawn: Partial<Record<ThingKind, number>> = {};
    let mapped = 0;
    for (const part of parts) {
      const lamps = mappedLamps(part);
      const plan = planOf(part);
      const all = [...Object.entries(plan), ['lamps', lamps] as const].flatMap(([kind, things]) => things.map((p) => ({ x: p.x, z: p.z, kind })));
      for (const p of all) {
        const place = `${p.kind} ${p.x.toFixed(1)} ${p.z.toFixed(1)}`;
        expect(network.onRoad(p), place).toBe(false);
        expect(!!network.junctionAt(p), place).toBe(false);
        expect(town.hitsBuilding(p), place).toBe(false);
        for (const c of town.crossingsNear(p, 12)) {
          const [x, z] = [p.x - c.x, p.z - c.z];
          expect(Math.abs(x * c.along.x + z * c.along.z) < ZEBRA / 2 && Math.abs(x * c.across.x + z * c.across.z) < c.road.half + 1, place).toBe(false);
        }
      }
      const [middle, half] = [middleOf(part), town.squares!.size / 2];
      for (const kind of ['bins', 'post', 'columns'] as const) {
        const real = inSquare(part, life!.near(kind, middle, half));
        mapped += real.length;
        for (const p of plan[kind]) expect(Math.min(...real.map((r) => far(r, p)))).toBeLessThanOrEqual(MOST + 0.01);
      }
      for (const [kind, things] of Object.entries(plan)) drawn[kind as ThingKind] = (drawn[kind as ThingKind] ?? 0) + things.length;
    }
    // Most things find their place.
    expect(drawn.bins! + drawn.post! + drawn.columns!).toBeGreaterThan(mapped * 0.7);
    expect(drawn.stops).toBeGreaterThan(5);
    expect(drawn.shelters).toBeGreaterThan(0);
  });

  it('has entrances to the underground at Hauptwache and Konstablerwache, with the names of their streets', async () => {
    const { parts } = await around('Innenstadt');
    const signs = parts.flatMap((part) => planOf(part).metroSigns);
    expect(signs.some((s) => s.name === 'An der Hauptwache')).toBe(true);
    expect(entranceName('Zeil, Konrad-Adenauer-Straße, Just')).toBe('Zeil');
    expect(entranceName('U-Bahn-Eingang Kettelerallee 13, 6')).toBe('Kettelerallee');
    expect([hasSuburban('Hauptwache, Steinweg'), hasUnderground('Hauptwache, Steinweg')]).toEqual([true, true]);
    expect([hasSuburban('Mühlberg'), hasUnderground('Mühlberg')]).toEqual([true, false]);
    expect(hasSuburban('Zoo')).toBe(false);
  });
});

describe('street lamps', () => {
  it('stand at their mapped places, and no invented ones between them', async () => {
    const { town, parts } = await around('Innenstadt');
    const { life } = town;
    let [real, invented] = [0, 0];
    for (const part of parts) {
      const lamps = mappedLamps({ ...part });
      const own = inSquare(part, lamps);
      const heads = addStreetLamps(new THREE.Group(), part);
      town.life = undefined;
      const before = addStreetLamps(new THREE.Group(), { ...part });
      town.life = life;
      real += own.length;
      invented += heads.length - own.length;
      expect(heads.length - own.length).toBeLessThanOrEqual(before.length);
      // The mapped lamps come first.
      for (const head of heads.slice(own.length)) expect(isLit(lamps, town.network.locate(head).road, { x: head.x, z: head.z }) && lamps.some((l) => l.isAtRoad && far(l, head) < 40)).toBe(false);
    }
    expect(real).toBeGreaterThan(50);
    expect(invented).toBeGreaterThan(50);
  });
});

describe('buses', () => {
  it('stop only at mapped stops on their side of the road, and the same seed repeats them', () => {
    const town = createCity(files, 'Innenstadt');
    const drive = (seed: number) => {
      const traffic = new Traffic(seeded(seed), undefined, 1, 26, town, new Hazards(town, seed, { density: 'normal', hazards: true }));
      const places = new Set<string>();
      for (let time = 0; time < 200; time += 1 / 30) {
        traffic.update(1 / 30, time, null);
        for (const bus of traffic.cars) {
          if (bus.model !== 'bus' || !bus.hasHazardLights) continue;
          const { link } = bus.here;
          const { along } = link.path.project(bus);
          expect(Math.min(...busPlacesOn(town, link, bus.size.length)!.map((s) => Math.abs(s + link.from.reach - along)))).toBeLessThan(1);
          // The pole stands beside the bus or close to it.
          expect(Math.min(...busStopsOn(town, link)!.map((stop) => Math.abs(stop - along)))).toBeLessThan(bus.size.length / 2 + 10);
          places.add(`${link.id} ${Math.round(along)}`);
        }
      }
      return [...places];
    };
    const runs = [1, 2].map(drive);
    expect(runs.flat().length).toBeGreaterThan(0);
    expect(drive(1)).toEqual(runs[0]);
  });
});

it('leaves the practice town as it is', () => {
  const { network, crossings, buildings, barriers, land } = PRACTICE_TOWN;
  const part: Part = { town: PRACTICE_TOWN, objects: [], seed: 0, nodes: network.nodes, roads: network.roads, crossings, buildings, blocks: [], trees: [], barriers, land };
  expect(Object.values(planOf(part)).flat()).toEqual([]);
  expect(mappedLamps(part)).toEqual([]);
  expect(busStopsOn(PRACTICE_TOWN, network.links[0])).toBeNull();
});

describe('what stands beside the road', () => {
  it('stops the car, but not in the bay of an exercise, and has its own fault', () => {
    const side = new Roadside();
    const objects: RoadObject[] = [];
    addSolids(objects, [{ x: 0, z: 0 }], 0.2);
    side.add(objects);
    const at = (z: number) => ({ x: 0, z, heading: 0, speed: 5, steer: 0, reverse: false });
    expect(side.contact(at(2.4), at(2.2), 1 / 120)?.surface).toBe('post');
    expect(side.contact(at(2.4), at(2.2), 1 / 120, { x: 1, z: 1, radius: 9 })).toBeUndefined();
    expect(side.contact(at(6.4), at(6.2), 1 / 120)).toBeUndefined();
    const exam = new Exam('exam', seeded(1));
    exam.crash('post');
    expect(exam.faults.map((f) => f.id)).toEqual(['crashPost']);
  });
});
