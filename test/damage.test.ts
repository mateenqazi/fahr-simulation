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
