import { expect, it } from 'vitest';
import { collision, Damage } from '../src/core/car/damage';

const player = { x: 0, z: 0, speed: 10, heading: 0 };
const ahead = { ...player, z: -4.18, speed: 2 };

it('matches the front to the rear and accounts for relative speed', () => {
  const hit = collision(player, ahead)!;
  expect(hit.closing).toBe(8);
  expect(hit.first.z).toBeCloseTo(-2.09);
  expect(hit.second.z).toBeCloseTo(2.09);
  expect(collision(player, { ...ahead, speed: 12 })).toBeUndefined();
  expect(collision(player, { ...ahead, heading: Math.PI })!.first.depth).toBeGreaterThan(hit.first.depth);
});

it('places a crossing impact on the side and accumulates damage only for this drive', () => {
  const other = { ...ahead, z: -2.99, heading: Math.PI / 2 };
  const hit = collision(player, other)!;
  expect(hit.second.x).toBeCloseTo(0.895);
  const damage = new Damage();
  damage.add(other, hit.second);
  damage.add(other, hit.second);
  expect(damage.get(other)![0].depth).toBeGreaterThan(hit.second.depth);
  expect(damage.get(player)).toBeUndefined();
  expect(new Damage().get(other)).toBeUndefined();
});

it('damages both cars in free drive and makes the struck driver brake', async () => {
  const { Drive } = await import('../src/app/Drive');
  const { carPoint } = await import('../src/core/car');
  const drive = new Drive('free');
  const target = drive.traffic.cars.find(c => c.model === 'hatchback')!;
  Object.assign(drive.car, { speed: 10, handbrake: false });
  Object.assign(target, carPoint(drive.car, 4.18), { heading: drive.car.heading, speed: 0 });
  drive.traffic.cars.splice(0, drive.traffic.cars.length, target);
  drive.update(1 / 120, { throttle: 0, brake: 0, steer: 0 }, { look: 0, mirror: false });
  expect(drive.damage.get(drive.car)?.[0].z).toBeLessThan(-2);
  expect(drive.damage.get(target)?.[0].z).toBeGreaterThan(2);
  expect(target.braking).toBe(true);
  expect(target.hasHazardLights).toBe(true);
  expect(target.speed).toBeGreaterThan(0);
});

it('deforms only the impacted end and restores shared meshes on reuse', async () => {
  const THREE = await import('three/webgpu');
  const { panelDamage } = await import('../src/render/car/dents');
  const original = new THREE.BoxGeometry(1.8, 1.2, 4.2, 10, 10, 10).translate(0, 0.6, 0);
  const a = new THREE.Mesh(original), b = new THREE.Mesh(original);
  const show = panelDamage([a]);
  const dents = [collision(player, ahead)!.first];
  show(dents);
  const bent = a.geometry;
  expect(b.geometry).toBe(original);
  expect(bent).not.toBe(original);
  const z = original.attributes.position;
  let deepest = 0;
  for (let i = 0; i < z.count; i++) {
    const shift = bent.attributes.position.getZ(i) - z.getZ(i);
    if (z.getZ(i) > 0) expect(shift).toBe(0);
    deepest = Math.max(deepest, shift);
  }
  expect(deepest).toBeGreaterThan(0.1);
  show(dents);
  expect(a.geometry).toBe(bent);
  show();
  expect(a.geometry).toBe(original);
});

it('replaces only the damaged parked instance and clears it on a fresh drive', async () => {
  const THREE = await import('three/webgpu');
  const { addParkedCars } = await import('../src/render/town/parkedCars');
  const scene = new THREE.Scene();
  const parked = { ...ahead, speed: 0, model: 'hatchback' };
  const town = { squares: {}, parkedNear: () => [parked, { ...parked, x: 8 }] };
  const shape = new THREE.BoxGeometry(1.8, 1.2, 4.2, 8, 8, 8).translate(0, 0.6, 0);
  const level = { parts: { paint: shape, glass: shape, details: shape }, wheels: [], shade: null };
  const show = addParkedCars(scene, town as unknown as import('../src/core/town').Town,
    { hatchback: [level] } as unknown as import('../src/render/models/carModel').CarLevels);
  const damage = new Damage();
  show(0, 0, damage);
  const pool = scene.children[0] as import('three/webgpu').InstancedMesh;
  expect(pool.count).toBe(2);
  damage.add(parked, collision(player, parked)!.second);
  show(0, 0, damage);
  expect(pool.count).toBe(1);
  expect(scene.children.filter(o => o instanceof THREE.Group)).toHaveLength(1);
  show(0, 0, new Damage());
  expect(pool.count).toBe(2);
  expect(scene.children.filter(o => o instanceof THREE.Group)).toHaveLength(0);
});
