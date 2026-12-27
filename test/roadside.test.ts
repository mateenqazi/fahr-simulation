import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { Drive } from '../src/app/Drive';
import { carPoint } from '../src/core/car';
import { clearance, Roadside, type RoadObject } from '../src/core/car/roadside';
import { Pedestrian } from '../src/core/pedestrians/Pedestrian';
import { PRACTICE_TOWN } from '../src/core/town';
import { roadsideInstances } from '../src/render/town/roadside';

const eyes = { look: 0 as const, mirror: false };
const pedals = { steer: 0, brake: 0, throttle: 0 };
function start(speed = 12) {
  const drive = new Drive('free');
  drive.traffic.cars.length = 0;
  drive.pedestrians.people = [];
  drive.roadside = new Roadside();
  Object.assign(drive.car, { handbrake: false, speed, reverse: speed < 0 });
  return drive;
}

describe('solid roadside objects', () => {
  for (const kind of ['tree', 'signal'] as const) it('stops at a ' + kind + ' and allows reversing away', () => {
    const drive = start();
    const tilt = vi.fn();
    const body = { kind, radius: kind === 'tree' ? 0.18 : 0.06, ...carPoint(drive.car, 2.55), tilt };
    drive.roadside!.add([body]);
    drive.update(0.1, pedals, eyes);
    expect(drive.car.impact?.surface).toBe(kind);
    expect(drive.damage.get(drive.car)?.[0].depth ?? 0).toBeGreaterThan(0);
    expect(drive.car.glass).toBe(1);
    expect(drive.exam.faults.map(f => f.id)).toContain(kind === 'tree' ? 'crashTree' : 'crashSignal');
    const gap = clearance(drive.car, body);
    expect(gap).toBeGreaterThanOrEqual(0);
    drive.roadside!.update(0.06);
    expect(tilt.mock.calls[0][1]).toBeGreaterThan(0);
    drive.roadside!.update(2);
    expect(tilt.mock.calls.at(-1)![1]).toBe(0);
    drive.car.reverse = true;
    drive.car.speed = -2;
    drive.update(0.1, pedals, eyes);
    expect(clearance(drive.car, body)).toBeGreaterThan(gap);
  });

  it('dents the front corner against a rigid tram shelter without shaking the shelter', () => {
    const drive = start(15);
    const post: RoadObject = { ...carPoint(drive.car, 2.6, 0.7), kind: 'platform', radius: 0.08, tilt: vi.fn() };
    drive.roadside!.add([post]);
    drive.update(0.1, pedals, eyes);
    expect(drive.car.impact?.surface).toBe('platform');
    expect(clearance(drive.car, post)).toBeGreaterThanOrEqual(0);
    expect(Math.abs(drive.car.speed)).toBeLessThan(0.1); // Automatic idle creep after the impact.
    const dent = drive.damage.get(drive.car)![0];
    expect(dent.x).toBeCloseTo(0.7, 1);
    expect(dent.nz).toBeCloseTo(-1);
    drive.roadside!.update(0.1);
    expect(post.tilt).not.toHaveBeenCalled();
  });

  it('clears a round corner and drops the collider when its square unloads', () => {
    const drive = start();
    const pole: RoadObject = { ...carPoint(drive.car, 2.15, 0.95), kind: 'signal', radius: 0.06, tilt: vi.fn() };
    expect(clearance(drive.car, pole)).toBeGreaterThan(0);
    drive.roadside!.add([pole]);
    drive.roadside!.remove([pole]);
    drive.update(0.1, pedals, eyes);
    expect(drive.car.impact).toBeUndefined();
  });

  it('tilts only the hit signal and keeps all three lights on the pole', () => {
    const bases = [4, 9].map(x => new THREE.Matrix4().makeTranslation(x, 0, 3));
    const lamps = bases.flatMap(b => [2, 2.5, 3].map(h => b.clone().multiply(new THREE.Matrix4().makeTranslation(0, h, 0))));
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 6);
    lamps.forEach((m, i) => mesh.setMatrixAt(i, m));
    const objects: RoadObject[] = [];
    roadsideInstances(objects, 'signal', bases, [[mesh, lamps]]);
    objects[1].tilt({ x: 1, z: 0 }, 0.2);
    const m = new THREE.Matrix4();
    lamps.forEach((lamp, i) => {
      mesh.getMatrixAt(i, m);
      const shift = i < 3 ? 0 : lamp.elements[13] * Math.sin(0.2);
      expect(m.elements[12]).toBeCloseTo(lamp.elements[12] + shift, 5);
    });
  });
});

describe('pedestrian impacts', () => {
  for (const speed of [10, -4]) it('falls away from a moving car at ' + speed + ' m/s and stays down', () => {
    const drive = start(speed);
    const person = new Pedestrian(PRACTICE_TOWN.crossings[0], 1, 0, () => 0.5);
    const initial = carPoint(drive.car, Math.sign(speed) * 2.36);
    Object.assign(person, initial, { walking: true, phase: 'wait' });
    drive.pedestrians.people = [person];
    drive.update(1 / 120, pedals, eyes);
    expect(drive.exam.faults.map(f => f.id)).toContain('crashPerson');
    expect(person.walking).toBe(false);
    expect(person.fall!.angle).toBeGreaterThan(0);
    expect(drive.car.glass ?? 0).toBe(0);
    const fall = person.fall!;
    const ahead = carPoint(drive.car, Math.sign(speed));
    expect(fall.direction.x * (ahead.x - drive.car.x) + fall.direction.z * (ahead.z - drive.car.z)).toBeCloseTo(1);
    person.update(2, () => true, () => false);
    expect(fall.angle).toBeCloseTo(Math.PI / 2);
    const rest = { x: person.x, z: person.z };
    expect(rest).not.toEqual(initial);
    person.struckBy(drive.car);
    person.update(5, () => true, () => false);
    expect(person.fall).toBe(fall);
    expect(person).toMatchObject(rest);
  });

  it('does not knock someone down when stationary', () => {
    const person = new Pedestrian(PRACTICE_TOWN.crossings[0], 1, 0, () => 0.5);
    person.struckBy(start(0).car);
    expect(person.fall).toBeUndefined();
  });
});
