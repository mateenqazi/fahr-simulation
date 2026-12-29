import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { Drive } from '../src/app/Drive';
import { Terrain, type Point } from '../src/core/town';
import { buildMirrors } from '../src/render/car/mirrors';
import { EYE } from '../src/render/car';
import { viewOnto } from '../src/render/bend';
import { groundPlates, layOnHills } from '../src/render/town/hills';
import { utm } from '../tools/utm.mjs';
import { frankfurt } from './helpers/city';

vi.mock('../src/audio', () => ({ tick: vi.fn() }));
const town = frankfurt();
const terrain = town.terrain!;
const { x, z, cell, count, inner, outer, heights } = terrain.file;
const middle = { x: x + terrain.size / 2, z: z + terrain.size / 2 };
const away = (p: Point) => Math.hypot(p.x - middle.x, p.z - middle.z);

describe('the hills around the Nibelungenplatz', () => {
  it('use the official grid', () => {
    // On the central meridian, the way north from the equator is known: 5,540,847.04 m on the GRS80 ellipsoid at 50 degrees
    const p = utm({ lat: 50, lon: 9 });
    expect(p.east).toBeCloseTo(500000, 3);
    expect(p.north / 0.9996).toBeCloseTo(5540847.04, 1);
  });

  it('end without a step, and leave the rest of the city flat', () => {
    expect(heights).toHaveLength(count ** 2);
    heights.forEach((h, n) => {
      if (away({ x: x + (n % count) * cell, z: z + Math.floor(n / count) * cell }) >= outer) expect(h).toBe(0);
    });
    expect(terrain.heightAt({ x: x - 1, z: middle.z })).toBe(0);
    expect(terrain.heightAt({ x: 0, z: 0 })).toBe(0);
    expect(Math.max(...terrain.heights) - Math.min(...terrain.heights)).toBeGreaterThan(15);
  });

  it('are no steeper on the roads than streets are', () => {
    let steepest = 0;
    for (const road of town.network.roadsNear(middle, outer)) for (let s = 5; s < road.path.length - 5; s += 10) {
      const p = road.path.pose(s);
      if (away(p) < outer) steepest = Math.max(steepest, Math.abs(terrain.slopeFor(p).ahead));
    }
    expect(steepest).toBeGreaterThan(0.03);
    expect(steepest).toBeLessThan(0.09);
  });

  it('tell the slope for each direction', () => {
    const plane = new Terrain({ ...terrain.file, x: -50, z: -50, count: 11, heights: Array.from({ length: 121 }, (_, n) => (n % 11) * 50 - Math.floor(n / 11) * 20) });
    // To the east it goes up by 5 %, to the north by 2 %.
    expect(plane.slopeFor({ x: 0, z: 0, heading: Math.PI / 2 }).ahead).toBeCloseTo(0.05, 5);
    expect(plane.slopeFor({ x: 0, z: 0, heading: 0 })).toMatchObject({ ahead: expect.closeTo(0.02, 5), right: expect.closeTo(0.05, 5) });
    expect(plane.heightAt({ x: 3, z: 4 })).toBeCloseTo(plane.heightAt({ x: 0, z: 0 }) + 0.15 - 0.08, 5);
  });
});

/** Metres between a surface and the ground, at the worst point inside of all its triangles */
function error(shape: THREE.BufferGeometry, isMeant: (p: Point) => boolean = () => true) {
  const g = shape.index ? shape.toNonIndexed() : shape;
  const { position } = g.attributes;
  let worst = 0;
  for (let k = 0; k < position.count; k += 3) {
    const c = [0, 1, 2].map((n) => ({ x: position.getX(k + n), z: position.getZ(k + n) }));
    if (!c.every(isMeant)) continue;
    for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.8, 0.1, 0.1]]) {
      const p = { x: c.reduce((s, q, n) => s + q.x * w[n], 0), z: c.reduce((s, q, n) => s + q.z * w[n], 0) };
      worst = Math.max(worst, Math.abs(terrain.heightAt(p) - c.reduce((s, q, n) => s + terrain.heightAt(q) * w[n], 0)));
    }
  }
  return worst;
}
const areaOf = (shape: THREE.BufferGeometry) => {
  const { position } = (shape.index ? shape.toNonIndexed() : shape).attributes;
  let sum = 0;
  for (let k = 0; k < position.count; k += 3) sum += Math.abs((position.getX(k + 1) - position.getX(k)) * (position.getZ(k + 2) - position.getZ(k)) - (position.getX(k + 2) - position.getX(k)) * (position.getZ(k + 1) - position.getZ(k))) / 2;
  return sum;
};

describe('the ground', () => {
  it('has the triangles of the terrain, and no hole around them', () => {
    const plates = groundPlates(terrain, x - 500, x + terrain.size + 700, z - 300, z + terrain.size + 900);
    expect(error(plates)).toBeLessThan(1e-4);
    expect(areaOf(plates)).toBeCloseTo((terrain.size + 1200) ** 2, -1);
    const { array } = plates.index!;
    const { position } = plates.attributes;
    for (let k = 0; k < array.length; k += 3) {
      const [a, b, c] = [array[k], array[k + 1], array[k + 2]];
      expect((position.getZ(b) - position.getZ(a)) * (position.getX(c) - position.getX(a)) - (position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a))).toBeGreaterThan(0);
    }
  });

  it('is followed exactly by what is only millimetres above it, and closely by kerbs, without holes', () => {
    const lay = (y: number) => {
      const root = new THREE.Group();
      // Long and thin, as many pieces of land are
      const shape = new THREE.PlaneGeometry(190, 40, 1, 1).rotateX(-Math.PI / 2).rotateY(0.4).translate(middle.x + 100, y, middle.z - 60);
      const mesh = new THREE.Mesh(shape);
      root.add(mesh);
      let steps = 0;
      for (const _ of layOnHills(root, terrain)) steps++;
      expect(steps).toBeLessThan(200);
      expect(areaOf(mesh.geometry)).toBeCloseTo(7600, 0);
      return [error(mesh.geometry), mesh.geometry.attributes.position.count] as const;
    };
    const [track, kerb, lawn] = [lay(0.003), lay(0.12), lay(0.14)];
    expect(track[0]).toBeLessThan(0.0005);
    expect(kerb[0]).toBeLessThan(0.05);
    expect(lawn[0]).toBeLessThan(0.12);
    expect(lawn[1]).toBeLessThan(track[1]);
  });

  it('ends also for triangles without width, and leaves the flat city alone', () => {
    const root = new THREE.Group();
    const line = new THREE.BufferGeometry();
    line.setAttribute('position', new THREE.Float32BufferAttribute([middle.x - 60, 0.12, middle.z, middle.x, 0.12, middle.z + 0.001, middle.x + 60, 0.12, middle.z], 3));
    const flat = new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2).translate(-3000, 0.12, 0);
    root.add(new THREE.Mesh(line), new THREE.Mesh(flat));
    let steps = 0;
    for (const _ of layOnHills(root, terrain)) if (++steps > 100) throw new Error('No end');
    expect((root.children[1] as THREE.Mesh).geometry).toBe(flat);
  });
});

describe('driving on a hill', () => {
  const road = [...town.network.roadsNear(middle, inner)].filter((r) => r.path.points.length === 2 && r.path.length > 90 && away(r.path.pose(r.path.length / 2)) < inner)
    .sort((a, b) => Math.abs(terrain.slopeFor(b.path.pose(b.path.length / 2)).ahead) - Math.abs(terrain.slopeFor(a.path.pose(a.path.length / 2)).ahead))[0];
  const level = Object.assign(Object.create(Object.getPrototypeOf(town)), town, { terrain: undefined }) as typeof town;
  const coast = (isUp: boolean, speed: number, seconds: number, on = town) => {
    const drive = new Drive('free', undefined, on);
    drive.traffic.cars.length = 0;
    const p = road.path.pose(road.path.length / 2);
    const isAhead = terrain.slopeFor(p).ahead > 0;
    const heading = isAhead === isUp ? p.heading : p.heading + Math.PI;
    Object.assign(drive.car, { x: p.x, z: p.z, heading, speed, steer: 0, handbrake: false, reverse: false, motion: undefined });
    const move = drive as unknown as { slope(pedals: object): number };
    if (on === town) expect(move.slope({ throttle: 0.2 }) > 0).toBe(isUp);
    for (let t = 0; t < seconds; t += 1 / 60) drive.update(1 / 60, { throttle: 0, brake: 0, steer: 0, simulation: true }, { look: 0, mirror: false });
    return drive.car.speed;
  };

  it('is slower uphill than downhill, and nobody rolls away at a light', () => {
    expect(coast(false, 8, 2)).toBeGreaterThan(coast(true, 8, 2) + 0.5);
    // An automatic gearbox creeps forwards on level ground, and also uphill: never backwards.
    const creep = coast(true, 0, 3, level);
    expect(creep).toBeGreaterThan(0.1);
    const [up, down] = [coast(true, 0, 3), coast(false, 0, 3)];
    expect(up).toBeGreaterThanOrEqual(0);
    expect(up).toBeLessThan(creep + 0.05);
    expect(down).toBeLessThan(creep + 1.2);
  });

  it('leans the mirrors with the car: uphill, they look down behind it', () => {
    const { cameras, lean } = buildMirrors(EYE, new THREE.MeshBasicMaterial());
    const rear = cameras.children[0] as THREE.PerspectiveCamera;
    const looksUp = () => rear.getWorldDirection(new THREE.Vector3()).y;
    const before = looksUp();
    lean(0.05, 0);
    expect(looksUp() - before).toBeCloseTo(-0.05, 2);
    lean(0, 0);
    expect(looksUp()).toBeCloseTo(before, 6);
  });

  it('keeps in sight what the hill lifts into the picture', () => {
    const camera = new THREE.PerspectiveCamera(7, 3.5, 0.1, 400);
    const p = road.path.pose(road.path.length / 2);
    camera.position.set(p.x, 1.3, p.z);
    camera.rotation.set(0, -p.heading, 0, 'YXZ');
    camera.updateMatrixWorld();
    const { ahead } = terrain.slopeFor(p);
    const far = new THREE.Vector3(p.x + Math.sin(p.heading) * 60, 1.3, p.z - Math.cos(p.heading) * 60);
    const flat = far.clone().applyMatrix4(viewOnto(camera, undefined, new THREE.Matrix4())).y;
    const hill = far.clone().applyMatrix4(viewOnto(camera, terrain, new THREE.Matrix4())).y;
    expect(Math.sign(hill - flat)).toBe(Math.sign(ahead));
  });
});
