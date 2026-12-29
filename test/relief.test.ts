import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { atRest } from '../src/core/car/dynamics';
import { stepCar, type CarState } from '../src/core/car';
import { DROP, KERB_TOP, lengthOf, PAVEMENT_TOP, PRACTICE_TOWN, PROFILES, RAISED, Relief, standOn, type Point, type Raised, type ReliefFile } from '../src/core/town';
import { drape, lowerKerbs } from '../src/render/town/drape';
import type { Part } from '../src/render/town/part';
import { frankfurt } from './helpers/city';

const town = frankfurt();
const relief = town.relief!;
const file = JSON.parse(readFileSync('public/maps/frankfurt/objects.json', 'utf8')) as ReliefFile;
const inventory = JSON.parse(readFileSync('docs/inventory/street-objects.json', 'utf8')) as { head: { count: Record<string, Record<string, number>>; sourceDate: string }; objects: Record<string, unknown>[] };
const beside = ({ road, metres }: { road: Raised['road']; metres: number }, s: number, right: number) => road.path.beside(metres + s, right);

describe('raised roads and lowered kerbs of the map', () => {
  it('lie on free road, and have a kerb where one is lowered', () => {
    expect(relief.raised.length).toBe(file.raised.length);
    expect(relief.raised.length).toBeGreaterThan(20);
    expect(relief.kerbs.length).toBeGreaterThan(1500);
    for (const r of relief.raised) {
      const half = lengthOf(r);
      expect(r.metres - half).toBeGreaterThan(r.road.links[0].from.reach);
      expect(r.metres + half).toBeLessThan(r.road.path.length - r.road.links[0].to.reach);
    }
    for (const k of relief.kerbs) {
      expect(town.network.onRoad(beside(k, 0, k.side * (k.road.half - 0.15)))).toBe(true);
      expect(town.network.onRoad(beside(k, 0, k.side * (k.road.half + 0.15)))).toBe(false);
    }
  });

  it('go up and down without a step along the road', () => {
    for (const r of relief.raised) {
      let last = 0;
      for (let s = -5; s <= 5; s += 0.05) {
        const high = relief.roadAt(beside(r, s, 1));
        expect(Math.abs(high - last)).toBeLessThan(0.012);
        last = high;
      }
      expect(relief.roadAt(r)).toBeCloseTo(PROFILES[r.kind][0][1], 5);
      expect(last).toBe(0);
    }
    for (const kind of RAISED) expect(PROFILES[kind].at(-1)![1]).toBe(0);
  });

  it('lower the kerb at the crossing only, and never below a raised road', () => {
    for (const k of relief.kerbs) {
      const at = (s: number, behind: number) => relief.heightAt(beside(k, s, k.side * (k.road.half + behind)), false);
      expect(at(0, 0.1)).toBeLessThanOrEqual((PAVEMENT_TOP * k.left) / KERB_TOP + 1e-6);
      expect(k.left).toBeGreaterThanOrEqual(relief.roadAt(k) - 1e-6);
    }
    const alone = relief.kerbs.find((k) => [...relief.kerbsNear(k, 30)].filter((o) => Math.hypot(o.x - k.x, o.z - k.z) < 30).length === 2 && k.road.path.points.length === 2)!;
    const at = (s: number, behind: number) => relief.heightAt(beside(alone, s, alone.side * (alone.road.half + behind)), false);
    expect(at(0, 3)).toBe(PAVEMENT_TOP);
    expect(at(DROP.half + DROP.flare + 0.1, 0.1)).toBe(PAVEMENT_TOP);
    expect(at(DROP.half + DROP.flare / 2, 0.1)).toBeGreaterThan(at(0, 0.1));
  });

  it('are left out when they belong to another map', () => {
    expect(new Relief({ ...file, roads: 3 }, town.network)).toMatchObject({ raised: [], kerbs: [] });
    expect(PRACTICE_TOWN.relief).toBeUndefined();
  });
});

describe('the inventory', () => {
  it('has every object once, and tells the reason for each one that is missing', () => {
    const ids = inventory.objects.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    const placed = inventory.objects.filter((o) => o.state === 'placed');
    expect(new Set(placed.filter((o) => !o.sharedWith).map((o) => o.id)).size).toBe(file.raised.length + file.kerbs.length);
    for (const o of inventory.objects) {
      if (o.state === 'missing') expect(o.reason, String(o.id)).toBeTruthy();
      if (o.state === 'placed') expect(o).toMatchObject({ road: expect.any(Number), moved: expect.any(Number), size: { height: expect.any(Number) } });
      if (o.sharedWith) expect(ids).toContain(o.sharedWith);
    }
    expect(inventory.head.sourceDate).toBe(file.date);
  });
});

describe('driving over a raised crossing', () => {
  const table = relief.raised.find((r) => r.kind === 'table' && r.road.path.length > 60 && r.metres > 25 && r.road.path.points.length === 2) ?? relief.raised.find((r) => r.metres > 20)!;
  const drive = (speed: number, on: typeof town) => {
    const from = table.road.path.beside(table.metres - 9, 1);
    const car: CarState = { ...from, speed, steer: 0, reverse: false, motion: atRest() };
    let [jolt, up, down] = [0, 0, 0];
    for (let t = 0; t < 22 / speed; t += 1 / 120) {
      stepCar(car, { throttle: 0, brake: 0, steer: 0, simulation: true }, 1 / 120, 1, on);
      jolt = Math.max(jolt, car.motion!.jolt);
      up = Math.max(up, car.motion!.heights[0]);
      down = Math.min(down, car.motion!.longitudinal);
    }
    return { jolt, up, down, speed: car.speed };
  };
  const flat = Object.assign(Object.create(Object.getPrototypeOf(town)), town, { relief: undefined }) as typeof town;

  it('lifts the wheels by its height and is felt more at speed', () => {
    const [slow, fast, without] = [drive(3, town), drive(9, town), drive(9, flat)];
    expect(slow.up).toBeGreaterThan(0.075);
    expect(slow.up).toBeLessThan(0.1);
    expect(fast.jolt).toBeGreaterThan(slow.jolt * 1.5);
    expect(fast.jolt).toBeGreaterThan(without.jolt + 0.02);
    // What the ramp takes, the other one gives back.
    expect(Math.abs(fast.speed - without.speed)).toBeLessThan(0.1);
  });

  it('leans the car with the ramp', () => {
    expect(standOn([0.1, 0.1, 0, 0], 2, 1.5)).toMatchObject({ up: 0.05, roll: 0 });
    expect(standOn([0.1, 0.1, 0, 0], 2, 1.5).pitch).toBeGreaterThan(0);
    expect(standOn([0, 0.1, 0, 0.1], 2, 1.5).roll).toBeGreaterThan(0);
  });
});

describe('drawing', () => {
  const part = (raised: Raised): Part => ({ town, seed: 1, nodes: [], roads: [raised.road], crossings: [], buildings: [], blocks: [], trees: [], barriers: [], land: [] });
  const heights = (mesh: THREE.Mesh, isMeant: (p: Point) => boolean = () => true) => {
    const { position } = mesh.geometry.attributes;
    return Array.from({ length: position.count }, (_, k) => ({ x: position.getX(k), y: position.getY(k), z: position.getZ(k) })).filter(isMeant);
  };
  const areaOf = (shape: THREE.BufferGeometry) => {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const { position } = g.attributes;
    let sum = 0;
    for (let k = 0; k < position.count; k += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => new THREE.Vector2(position.getX(k + n), position.getZ(k + n)));
      sum += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    }
    return sum;
  };

  it('bends paint over the ramps, without holes and always just above the surface', () => {
    const r = relief.raised[0];
    const root = new THREE.Group();
    const line = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial(), 2);
    const paint = (s: number) => new THREE.Matrix4().makeRotationY(-r.road.path.pose(r.metres).heading).scale(new THREE.Vector3(0.14, 1, 3)).setPosition(beside(r, s, 0).x, 0.012, beside(r, s, 0).z);
    line.setMatrixAt(0, paint(-3));
    line.setMatrixAt(1, paint(-40));
    root.add(line);
    for (const _ of drape(root, part(r), r, 50));
    const bent = root.children.find((o) => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.name !== 'raised road') as THREE.Mesh;
    for (const p of heights(bent)) expect(p.y - relief.roadAt(p)).toBeCloseTo(0.012, 3);
    expect(areaOf(bent.geometry)).toBeCloseTo(0.42, 3);
    const left = new THREE.Matrix4();
    line.getMatrixAt(0, left);
    expect(left.determinant()).toBe(0);
    line.getMatrixAt(1, left);
    expect(left.determinant()).not.toBe(0);
    const top = root.children.find((o) => o.name === 'raised road') as THREE.Mesh;
    expect(Math.max(...heights(top).map((p) => p.y))).toBeCloseTo(0.08, 5);
    for (const p of heights(top)) expect(p.y).toBeGreaterThanOrEqual(0);
    // All faces look up.
    const { normal } = top.geometry.attributes;
    for (let k = 0; k < normal.count; k++) expect(normal.getY(k)).toBeGreaterThan(0.95);
  });

  it('lowers kerb stones and pavement, and keeps the land whole', () => {
    const k = relief.kerbs.find((o) => o.kind === 'lowered' && o.left < 0.05)!;
    const middle = beside(k, 0, k.side * (k.road.half + 2));
    const slab = new THREE.BoxGeometry(4, 0.12, 12).translate(0, 0.06, 0).rotateY(-k.road.path.pose(k.metres).heading).translate(middle.x, 0, middle.z).toNonIndexed();
    const area = areaOf(slab);
    const low = lowerKerbs(slab, relief);
    expect(areaOf(low)).toBeCloseTo(area, 2);
    const mesh = new THREE.Mesh(low);
    // The highest points of the stones where people cross, from one end of the low part to the other
    const { path } = k.road;
    const stones = heights(mesh, (p) => {
      const { along, right } = path.project(p);
      return Math.abs(along - k.metres) < DROP.half + 0.01 && right * k.side - k.road.half < 0.201;
    });
    expect(stones.length).toBeGreaterThan(3);
    expect(Math.max(...stones.map((p) => p.y))).toBeCloseTo(DROP.left.lowered, 3);
    expect(Math.max(...heights(mesh).map((p) => p.y))).toBeCloseTo(0.12, 5);
  });
});
