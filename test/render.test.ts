import { describe, expect, it } from 'vitest';
import { QualityControl } from '../src/render/quality';
import { Suspension } from '../src/render/Suspension';

/** Lets time pass on a computer whose speed depends on the level. */
const run = (q: QualityControl, fps: number | ((pixels: number) => number), seconds: number) => {
  for (let t = 0; t < seconds; ) {
    const each = 1 / (typeof fps === 'number' ? fps : fps(q.level.pixels));
    q.measure(each);
    t += each;
  }
};

describe('graphics quality', () => {
  it('goes down on a slow computer until it is lowest', () => {
    const q = new QualityControl('auto');
    run(q, (pixels) => 28 / pixels, 20);
    expect(q.level.quality).toBe('low');
    expect(q.level.pixels).toBe(0.7);
  });
  it('goes up on a fast computer', () => {
    const q = new QualityControl('auto');
    run(q, 60, 60);
    expect(q.level.quality).toBe('high');
  });
  it('does not climb again to a level that was too slow', () => {
    const q = new QualityControl('auto');
    run(q, (pixels) => (pixels > 1 ? 30 : 60), 60);
    expect(q.level).toMatchObject({ quality: 'medium', pixels: 1 });
  });
  it('keeps the good picture when the screen allows only 30 per second, and climbs when it allows more', () => {
    const q = new QualityControl('auto');
    run(q, 30, 30);
    expect(q.level).toMatchObject({ quality: 'medium', pixels: 1.4 });
    run(q, 60, 40);
    expect(q.level.quality).toBe('high');
  });
  it('does not climb while the car drives, and not go down after one slow moment', () => {
    const q = new QualityControl('auto');
    const start = q.level;
    for (let t = 0; t < 60; t += 1 / 60) q.measure(1 / 60, true);
    expect(q.level).toBe(start);
    for (let t = 0; t < 1.5; t += 1 / 25) q.measure(1 / 25, true);
    for (let t = 0; t < 10; t += 1 / 60) q.measure(1 / 60, true);
    expect(q.level).toBe(start);
    run(q, 60, 40);
    expect(q.level.quality).toBe('high');
  });
  it('does not mind single stops, and while driving only a really slow picture', () => {
    const q = new QualityControl('auto');
    const start = q.level;
    for (let k = 0; k < 2000; k++) q.measure(k % 40 ? 1 / 60 : 0.4, true);
    for (let k = 0; k < 600; k++) q.measure(1 / 40, true);
    expect(q.level).toBe(start);
    for (let k = 0; k < 100; k++) q.measure(1 / 25, true);
    expect(q.level).not.toBe(start);
  });
  it('keeps a level that the person has chosen, and ignores long breaks', () => {
    const q = new QualityControl('high');
    run(q, 10, 20);
    expect(q.level.quality).toBe('high');
    const auto = new QualityControl('auto');
    const before = auto.level;
    for (let k = 0; k < 20; k++) auto.measure(3);
    expect(auto.level).toBe(before);
  });
});

describe('realistic light', () => {
  it('is only there when the person has chosen it, and never on a slow computer by itself', () => {
    expect(new QualityControl('ultra').level).toMatchObject({ realism: true, pixels: 1.25 });
    for (const choice of ['low', 'medium', 'high'] as const) expect(new QualityControl(choice).level.realism).toBe(false);
    const auto = new QualityControl('auto');
    run(auto, 60, 120);
    expect(auto.level).toMatchObject({ quality: 'high', realism: false });
    const chosen = new QualityControl('ultra');
    run(chosen, 15, 30);
    expect(chosen.level.quality).toBe('ultra');
  });
});

describe('suspension', () => {
  const car = { x: 0, z: 0, heading: 0, speed: 10, steer: 0, reverse: false };
  it('dips when braking and comes back to rest', () => {
    const s = new Suspension();
    const c = { ...car };
    for (let k = 0; k < 60; k++) s.update(1 / 60, c);
    for (let k = 0; k < 20; k++) s.update(1 / 60, { ...c, speed: (c.speed -= 0.12) });
    expect(s.pitch).toBeLessThan(-0.01);
    for (let k = 0; k < 240; k++) s.update(1 / 60, { ...c, speed: 0 });
    expect(Math.abs(s.pitch)).toBeLessThan(0.002);
    expect(Math.abs(s.bounce)).toBeLessThan(0.001);
  });
  it('leans in a curve and stays calm when the picture is slow', () => {
    const s = new Suspension();
    for (let k = 0; k < 60; k++) s.update(0.1, { ...car, steer: 0.1 });
    expect(s.roll).toBeGreaterThan(0.01);
    expect(s.roll).toBeLessThan(0.08);
  });
});

it('retires ordinary and instanced meshes while preserving shared scenery resources', async () => {
  const { Group, Mesh, InstancedMesh, BoxGeometry, MeshBasicMaterial } = await import('three/webgpu');
  const { discard, onceShape } = await import('../src/render/once');
  const shared = onceShape('test street lamp', () => new BoxGeometry());
  const material = new MeshBasicMaterial();
  const scene = new Group();
  let retired = 0, sharedDisposals = 0, geometryDisposals = 0;
  shared.addEventListener('dispose', () => sharedDisposals++);
  material.addEventListener('dispose', () => sharedDisposals++);
  for (let i = 0; i < 100; i++) {
    const tile = new Group();
    const building = new Mesh(new BoxGeometry(), material);
    const lamps = new InstancedMesh(shared, material, 3);
    building.addEventListener('dispose', () => retired++);
    lamps.addEventListener('dispose', () => retired++);
    building.geometry.addEventListener('dispose', () => geometryDisposals++);
    scene.add(tile.add(building, lamps));
    discard(tile);
  }
  expect(scene.children).toHaveLength(0);
  expect(retired).toBe(200);
  expect(geometryDisposals).toBe(100);
  expect(sharedDisposals).toBe(0);
});

it('reduces automatic rendering work for recurring stalls even when most frames are fast', () => {
  const q = new QualityControl('auto');
  for (let i = 0; i < 720; i++) q.measure(q.level.pixels > 1 && i % 10 === 0 ? .08 : 1 / 60, true);
  expect(q.level.pixels).toBe(1);
});

it('restores detail when recurring stalls do not respond to graphics changes', () => {
  const q = new QualityControl('auto');
  for (let i = 0; i < 1200; i++) q.measure(i % 10 === 0 ? .08 : 1 / 60, true);
  expect(q.level.pixels).toBe(1.4);
});
