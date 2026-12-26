import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { CAR, type CarState } from '../src/core/car';
import { Exam } from '../src/core/exam';
import { PullOverCheck } from '../src/core/exam/checks/pullOver';
import { cycleBand, cyclePassage, mayStopAtKerb, Network, Town, type CycleDefinition, type Link } from '../src/core/town';
import { addCycleways } from '../src/render/town/cycleways';
import type { Part } from '../src/render/town/part';
import { cycleSides, cyclewaysOn } from '../tools/cycleways';
import { QUIET } from './helpers/robot';

// No browser canvas in the test runner
vi.mock('../src/render/materials', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/render/materials')>(), canvasTexture: () => new THREE.Texture(),
}));

const DT = 1 / 60;

/** A priority road from the west to the east through node 0, with a side road to the south, on the right side when driving east */
function town(cycle: CycleDefinition, more: { lanes?: 1 | 2; oneway?: boolean; control?: 'signs' | 'right'; cars?: boolean } = {}) {
  const network = new Network(
    [
      { x: 0, z: 0, control: more.control ?? 'signs', priority: [1, 2], minor: 'yield' },
      { x: -200, z: 0, control: 'right' }, { x: 200, z: 0, control: 'right' }, { x: 0, z: 200, control: 'right' },
    ],
    [
      { from: 1, to: 0, limit: 50, cycle, lanes: more.lanes, oneway: more.oneway },
      { from: 0, to: 2, limit: 50, cycle, lanes: more.lanes, oneway: more.oneway },
      { from: 0, to: 3, limit: 50 },
    ],
  );
  return new Town({ name: 'Cycle town', network, buildings: [], crossings: [{ road: 0, along: 100 }], start: { from: 1, to: 0, along: 20 }, hasParkedCars: more.cars });
}
const [EAST, WEST] = [0, 1];
const link = (t: Town, n: number): Link => t.network.links[n];

describe('the place of a cycle lane', () => {
  it('changes nothing on roads without one', () => {
    const lanes = (more: Parameters<typeof town>[1]) => link(town({}, more), EAST).lanes;
    expect(lanes({})).toEqual([2]);
    expect(lanes({ lanes: 2 })).toEqual([5.25, 1.75]);
    expect(lanes({ oneway: true })).toEqual([0]);
    expect(lanes({ oneway: true, lanes: 2 })).toEqual([2, -2]);
    expect(cycleBand(link(town({}), EAST))).toBeNull();
  });

  it('leaves room for a car on every kind of road', () => {
    for (const lanes of [1, 2] as const)
      for (const oneway of [false, true])
        for (const cycle of [{ right: 'lane' }, { left: 'lane' }, { right: 'lane', left: 'advisory' }, { right: 'advisory', left: 'unclear' }] as CycleDefinition[]) {
          const t = town(cycle, { lanes, oneway });
          for (const l of [link(t, EAST), link(t, WEST)]) {
            const band = cycleBand(l);
            expect(!!band).toBe(!!(l === link(t, EAST) ? cycle.right : cycle.left));
            if (band) expect(l.lanes[0] + CAR.width / 2 + 0.4).toBeLessThan(band.from);
            const edge = oneway ? -l.road.half : 0;
            expect(Math.min(...l.lanes) - CAR.width / 2 - 0.4).toBeGreaterThan(edge);
          }
        }
  });

  it('has a solid line only where there is room for a Radfahrstreifen', () => {
    expect(cycleBand(link(town({ right: 'lane' }), EAST))).toMatchObject({ isSolid: false, from: 2.75, to: 4 });
    expect(cycleBand(link(town({ right: 'lane' }, { lanes: 2 }), EAST))).toMatchObject({ isSolid: true, from: 5.5, to: 7 });
    expect(cycleBand(link(town({ right: 'lane' }, { oneway: true }), EAST))).toMatchObject({ isSolid: true, from: 2.5, to: 4 });
    expect(cycleBand(link(town({ right: 'advisory' }, { lanes: 2 }), EAST))).toMatchObject({ isSolid: false });
  });

  it('lies behind the kerb for a track, ends before junctions, and says what is only estimated', () => {
    const t = town({ right: 'track', left: 'separate' });
    const [right, left] = [cycleBand(link(t, EAST))!, cycleBand(link(t, WEST))!];
    expect(right).toMatchObject({ isTrack: true, isEstimated: false });
    expect(left).toMatchObject({ isTrack: true, isEstimated: true });
    expect(right.from).toBeGreaterThan(4);
    expect(right.to).toBeLessThan(4 + 3.5);
    expect(right.end).toBeLessThan(200 - t.network.nodes[0].reach);
    expect(link(t, EAST).lanes).toEqual([2]);
    expect([EAST, WEST].map((n) => mayStopAtKerb(link(t, n)))).toEqual([true, true]);
  });

  it('knows in which direction bicycles ride on the left of a one-way street', () => {
    expect(cycleBand(link(town({ left: 'lane' }, { oneway: true }), WEST))!.isReversed).toBe(true);
    expect(cycleBand(link(town({ left: 'lane', against: true }, { oneway: true }), WEST))!.isReversed).toBe(false);
  });

  it('takes the place of parked cars', () => {
    const t = town({ right: 'lane' }, { oneway: true, cars: true });
    const { road } = link(t, EAST);
    const sides = t.parkedOn(road).map((car) => Math.sign(road.path.project(car).right));
    expect(sides.length).toBeGreaterThan(3);
    expect(sides.every((s) => s < 0)).toBe(true);
  });
});

describe('a cycle lane at a junction', () => {
  it('crosses the side road only on a priority road or at traffic lights', () => {
    const t = town({ right: 'advisory', left: 'advisory' });
    expect(cyclePassage(link(t, EAST))).toMatchObject({ crosses: true });
    // Nothing meets the other side.
    expect(cyclePassage(t.network.roads[1].links[1])).toMatchObject({ crosses: false });
    expect(cyclePassage(link(town({ right: 'advisory' }, { control: 'right' }), EAST))).toBeNull();
  });

  /** Middle, width and length of everything painted */
  const marksOf = (t: Town, owns?: Part['owns']) => {
    const scene = new THREE.Group();
    const { network, crossings } = t;
    const part: Part = { town: t, seed: 0, nodes: network.nodes, roads: network.roads, crossings, buildings: [], blocks: [], trees: [], barriers: [], land: [] };
    if (owns) Object.assign(part, { owns, nodes: [], crossings: [], roads: [network.roads[0]] });
    for (const _ of addCycleways(scene, part));
    const [lines] = scene.children as THREE.InstancedMesh[];
    const m = new THREE.Matrix4();
    const [p, q, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    const marks = Array.from({ length: lines.count }, (_, k) => {
      lines.getMatrixAt(k, m);
      m.decompose(p, q, size);
      return { x: p.x, y: p.y, z: p.z, wide: size.x, long: size.z };
    });
    return { marks, scene };
  };

  it('paints broken lines over the side road, never over kerbs, zebra crossings and stop lines', () => {
    for (const kind of ['advisory', 'track'] as const) {
      const t = town({ right: kind });
      const { reach } = t.network.nodes[0];
      const { marks } = marksOf(t);
      const across = marks.filter((m) => m.y < 0.1 && Math.abs(m.x) < reach);
      expect(across.length).toBeGreaterThan(10);
      for (const m of marks.filter((m) => m.y < 0.1)) {
        for (const x of [-m.long / 2, m.long / 2]) expect(t.network.onRoad({ x: m.x + x * 0.99, z: m.z })).toBe(true);
        expect(Math.abs(m.x + 100)).toBeGreaterThan(2 + m.long / 2);
        const before = -m.x - reach;
        expect(before + m.long / 2 < 0.1 || before - m.long / 2 > 0.7).toBe(true);
      }
      for (const m of marks.filter((m) => m.y > 0.1)) expect(t.network.onRoad(m)).toBe(false);
    }
  });

  it('draws each side only once when two squares share a road with a crossing', () => {
    const t = town({ right: 'lane', left: 'track', red: ['right'] });
    const first = marksOf(t, (_, s) => s < 80).marks;
    const second = marksOf(t, (_, s) => s >= 80).marks;
    const whole = marksOf(t, () => true).marks;
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(first.every(m => m.x < -120)).toBe(true);
    expect(second.every(m => m.x >= -120)).toBe(true);
    expect(whole.filter(m => m.y < 0.1).every(m => Math.abs(m.x + 100) > 2 + m.long / 2)).toBe(true);
    const order = (a: typeof whole[number], b: typeof whole[number]) => a.x - b.x || a.z - b.z;
    expect([...first, ...second].sort(order)).toEqual(whole.sort(order));
  });

  it('is red only where the map says so', () => {
    expect(marksOf(town({ right: 'advisory' })).scene.children).toHaveLength(2);
    expect(marksOf(town({ right: 'advisory', red: ['right'] })).scene.children).toHaveLength(3);
  });
});

describe('cycle lanes in the exam', () => {
  const drive = (t: Town, right: number, seconds: number, driver = QUIET) => {
    const exam = new Exam('free', () => 0.5, undefined, t);
    const car: CarState = { ...link(t, EAST).path.beside(30, right), speed: 8, steer: 0, reverse: false };
    for (let s = 0; s < seconds; s += DT) {
      car.x += car.speed * DT;
      exam.update(DT, car, driver);
    }
    return exam.faults.map((f) => f.id).filter((id) => id === 'cycleLane');
  };
  it('does not allow driving along behind a solid line', () => {
    const wide = town({ right: 'lane' }, { lanes: 2 });
    expect(drive(wide, 5.6, 6)).toEqual(['cycleLane']);
    expect(drive(wide, 5.6, 2)).toEqual([]);
    expect(drive(wide, link(wide, EAST).lanes[0], 10)).toEqual([]);
    expect(drive(wide, 5.6, 6, { ...QUIET, signal: 1 })).toEqual([]);
    expect(drive(town({ right: 'advisory' }, { lanes: 2 }), 5.6, 6)).toEqual([]);
  });

  it('notes a final stop on a cycle lane, but not beside a track', () => {
    const stop = (t: Town) => {
      const l = link(t, EAST);
      const car: CarState = { ...l.path.beside(60, 4 - CAR.width / 2 - 0.3), speed: 0, steer: 0, reverse: false };
      const reports: string[] = [];
      const check = new PullOverCheck((id) => reports.push(id), t);
      let done = false;
      // He looks and signals while he still drives.
      check.update(DT, { ...car, speed: 3 }, { ...QUIET, signal: 1, mirror: true }, false);
      for (let s = 0; s < 2; s += DT) done ||= check.update(DT, car, { ...QUIET, signal: 1, mirror: true }, false);
      expect(done).toBe(true);
      return reports;
    };
    expect(stop(town({ right: 'advisory' }))).toEqual(['pullOverCycle']);
    expect(stop(town({ right: 'separate' }))).toEqual([]);
    expect(stop(town({ left: 'advisory' }))).toEqual([]);
  });
});

describe('cycle lanes from OpenStreetMap', () => {
  it('reads the sides in the direction of travel', () => {
    expect(cycleSides({ 'cycleway:right': 'lane', 'cycleway:right:lane': 'exclusive', 'cycleway:left': 'no' })).toMatchObject({ right: { kind: 'lane' }, left: null });
    expect(cycleSides({ 'cycleway:both': 'lane', 'cycleway:both:lane': 'advisory' })).toMatchObject({ right: { kind: 'advisory' }, left: { kind: 'advisory' } });
    expect(cycleSides({ 'cycleway:right': 'track', oneway: '-1' })).toMatchObject({ right: null, left: { kind: 'track' } });
    expect(cycleSides({ cycleway: 'track', oneway: 'yes' })).toMatchObject({ right: { kind: 'track' }, left: null });
    expect(cycleSides({ cycleway: 'opposite_lane', oneway: 'yes' })).toMatchObject({ right: null, left: { kind: 'unclear', against: true } });
    expect(cycleSides({ 'cycleway:right': 'lane' }).right!.kind).toBe('unclear');
  });
  it('invents nothing', () => {
    for (const value of ['no', 'none', 'opposite', 'share_busway', 'yes', 'sidepath']) expect(cycleSides({ cycleway: value })).toMatchObject({ right: null, left: null });
    expect(cycleSides({})).toMatchObject({ right: null, left: null });
  });

  const place = ({ lat, lon }: { lat: number; lon: number }) => ({ x: lon, z: lat });
  const way = (tags: Record<string, string>, ...points: [number, number][]) => ({ tags: { name: 'A', ...tags }, geometry: points.map(([lon, lat]) => ({ lat, lon })) });
  const road = (points: [number, number][], oneway = false, name = 'A') => ({ line: points.map(([x, z]) => ({ x, z })), name, oneway });
  it('gives each direction of a joined avenue the lane of its own side', () => {
    const ways = [way({ oneway: 'yes', 'cycleway:right': 'track', 'cycleway:left': 'lane' }, [0, 10], [200, 10]), way({ oneway: 'yes', 'cycleway:right': 'separate' }, [200, -10], [0, -10])];
    expect(cyclewaysOn(ways, place, [road([[0, 0], [200, 0]]), road([[200, 0], [0, 0]])])).toEqual([{ right: 'track', left: 'separate' }, { right: 'separate', left: 'track' }]);
  });
  it('lets the longer piece decide, also against having nothing', () => {
    const ways = [way({ 'cycleway:both': 'track' }, [0, 0], [120, 0]), way({ 'cycleway:right': 'no' }, [120, 0], [200, 0])];
    expect(cyclewaysOn(ways, place, [road([[0, 0], [200, 0]]), road([[90, 0], [200, 0]])])).toEqual([{ right: 'track', left: 'track' }, null]);
  });
  it('does not take the lane of another street', () => {
    const ways = [way({ 'cycleway:both': 'track', name: 'B' }, [0, 15], [200, 15]), way({ 'cycleway:both': 'track' }, [100, -100], [100, 100])];
    expect(cyclewaysOn(ways, place, [road([[0, 0], [200, 0]])])).toEqual([null]);
  });
});
