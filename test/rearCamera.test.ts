import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { Drive } from '../src/app/Drive';
import { ParkingSensors, roomFor } from '../src/app/parkingSensors';
import { CAR, corners, onPicture, reversed, stepCar } from '../src/core/car';
import type { Session } from '../src/core/session';
import { PRACTICE_TOWN } from '../src/core/town';
import { EYE } from '../src/render/car';
import { drawGuides } from '../src/render/car/cockpit/ReverseScreen';
import { buildMirrors } from '../src/render/car/mirrors';

vi.mock('../src/audio', () => ({ tick: () => {} }));

const mirrors = buildMirrors(EYE, new THREE.MeshBasicMaterial());
mirrors.behind.updateMatrixWorld(true);
const lens = mirrors.behind.children[0] as THREE.PerspectiveCamera;

const session = (more: Partial<Session>): Session => ({ kind: 'task', seed: 3, map: 'practice', repeat: 1, ...more });

describe('the rear camera', () => {
  it('looks back from the tailgate, over the bumper, with the ground in most of its picture', () => {
    const way = lens.getWorldDirection(new THREE.Vector3());
    expect(way.z).toBeGreaterThan(0.7);
    expect(way.y).toBeLessThan(-0.4);
    expect(lens.position.z).toBeCloseTo(CAR.length / 2, 1);
    // The bumper is at the lower edge and 3.5 metres of the way are in the picture.
    expect(onPicture({ right: 0, back: CAR.length / 2 + 0.25 })!.y).toBeLessThan(1);
    expect(onPicture({ right: 0, back: CAR.length / 2 + 3.5 })!.y).toBeGreaterThan(0.1);
  });

  it('draws each line exactly where its lens shows the ground, turned round like a mirror', () => {
    for (const steer of [-0.6, -0.2, 0, 0.3, 0.6]) for (const metres of [0.4, 1, 2, 3.5]) for (const side of [-1, 1]) {
      const spot = reversed({ right: (side * CAR.width) / 2, back: CAR.length / 2 }, metres, steer);
      const drawn = onPicture(spot);
      if (!drawn) continue;
      const real = new THREE.Vector3(spot.right, 0, spot.back).project(lens);
      expect(drawn.x).toBeCloseTo((1 - real.x) / 2, 5);
      expect(drawn.y).toBeCloseTo((1 - real.y) / 2, 5);
    }
    // The right side of the car is on the right.
    expect(onPicture({ right: 1, back: 4 })!.x).toBeGreaterThan(0.5);
    expect(onPicture({ right: 0, back: 0 })).toBeNull();
  });

  it('says its zones with words and with different lines, not only with colours', () => {
    const texts: string[] = [], dashes = new Set<string>(), numbers: number[] = [];
    const c = new Proxy({}, { get: (_, key) => (...args: unknown[]) => {
      if (key === 'fillText') texts.push(String(args[0]));
      if (key === 'setLineDash') dashes.add(String(args[0]));
      if (key === 'lineTo' || key === 'moveTo') numbers.push(...(args as number[]));
    }, set: () => true }) as unknown as CanvasRenderingContext2D;
    for (const steer of [-0.6, 0, 0.6]) drawGuides(c, { steer, pivot: 1.3, room: 1.2 });
    expect(texts).toEqual(expect.arrayContaining(['STOP', '1.5 m', '3.5 m', 'Something is 1.2 m away']));
    expect(dashes.size).toBeGreaterThanOrEqual(3);
    expect(numbers.every(Number.isFinite)).toBe(true);
    texts.length = 0;
    drawGuides(c, { steer: 0, pivot: 1.3, room: Infinity });
    expect(texts).toContain('Look around: the camera does not see everything');
  });
});

describe('the parking sensors in a drive', () => {
  it('are quiet when one drives forwards, and find a parked car behind the bumper', () => {
    const drive = new Drive('training', undefined, PRACTICE_TOWN, session({ task: 'parallel' }));
    drive.traffic.cars.length = 0;
    const { task } = drive.exam;
    const { link, along } = task!.site;
    // Straight in the gap, one metre before the rear car
    const rear = task!.parked[1];
    const at = link.path.beside(along, link.path.project(rear).right);
    Object.assign(drive.car, at, { speed: 0, steer: 0 });
    drive.update(1 / 60, { throttle: 0, brake: 1, steer: 0 }, { look: 0, mirror: false });
    // The cars of the exercise stand on the road from the moment on when it is explained.
    const sensors = new ParkingSensors();
    sensors.update(1, drive);
    expect(sensors.room).toBe(Infinity);
    drive.car.reverse = true;
    sensors.update(1, drive);
    const gap = Math.abs(link.path.project(rear).along - link.path.project(drive.car).along) - (CAR.length + rear.size!.length) / 2;
    expect(sensors.room).toBeGreaterThan(gap - 0.25);
    expect(sensors.room).toBeLessThan(gap + 0.15);
    drive.car.reverse = false;
    sensors.update(0, drive);
    expect(sensors.room).toBe(Infinity);
  });

  it('see a house and a person behind the car before it touches them', () => {
    const drive = new Drive('free', undefined, PRACTICE_TOWN, session({ kind: 'free' }));
    drive.traffic.cars.length = 0;
    // Back against the nearest house
    let found = false;
    search: for (const link of PRACTICE_TOWN.network.links) for (let s = 10; s < link.path.length - 10; s += 6) {
      const p = link.path.beside(s, link.road.half + 1.5);
      const car = { ...p, heading: p.heading - Math.PI / 2, speed: 0, steer: 0, reverse: true, handbrake: false };
      Object.assign(drive.car, car);
      if (corners(drive.car).some((q) => PRACTICE_TOWN.hitsBuilding(q))) continue;
      const room = roomFor(drive);
      if (room === Infinity || room < 0.4) continue;
      const before = { ...drive.car };
      let driven = 0;
      for (let k = 0; k < 120 * 20 && driven < 3 && !stepCar(drive.car, { throttle: 0.4, brake: 0, steer: 0 }, 1 / 120, 1, PRACTICE_TOWN); k++) driven = Math.hypot(drive.car.x - before.x, drive.car.z - before.z);
      expect(driven).toBeGreaterThan(room - 0.25);
      expect(driven).toBeLessThan(room + 0.45);
      found = true;
      break search;
    }
    expect(found).toBe(true);
    const [person] = drive.pedestrians.people;
    Object.assign(drive.car, { x: person.x, z: person.z + -(CAR.length / 2 + 1), heading: 0 });
    expect(roomFor(drive)).toBeLessThan(1.2);
  });
});

describe('looking around while reversing', () => {
  it('cannot be replaced by the camera: an exercise without any look keeps its fault', () => {
    const park = (look: boolean) => {
      const drive = new Drive('training', undefined, PRACTICE_TOWN, session({ task: 'parallel' }));
      drive.traffic.cars.length = 0;
      const { site } = drive.exam.task!;
      const eyes = { look: (look ? 1 : 0) as 0 | 1, mirror: false };
      Object.assign(drive.car, site.link.path.beside(site.along, site.link.road.half - CAR.width / 2 - 0.25), { reverse: true, speed: 0 });
      for (let t = 0; t < 4 && !drive.exam.finished; t += 1 / 60) drive.update(1 / 60, { throttle: 0, brake: 1, steer: 0 }, eyes);
      expect(drive.exam.taskResults[0]?.passed).toBe(true);
      return drive.exam.faults.map((f) => f.id);
    };
    expect(park(false)).toContain('taskLook');
    expect(park(true)).not.toContain('taskLook');
  });

  it('is not judged while a chosen camera gives no picture, but keys still count', () => {
    const park = (mode: 'keyboard' | 'webcam') => {
      const drive = new Drive('training', undefined, PRACTICE_TOWN, session({ task: 'parallel' }));
      drive.observer.mode = mode;
      drive.traffic.cars.length = 0;
      const { site } = drive.exam.task!;
      Object.assign(drive.car, site.link.path.beside(site.along, site.link.road.half - CAR.width / 2 - 0.25), { reverse: true, speed: 0 });
      for (let t = 0; t < 4 && !drive.exam.finished; t += 1 / 60) drive.update(1 / 60, { throttle: 0, brake: 1, steer: 0 }, { look: 0, mirror: false });
      return { faults: drive.exam.faults.map((f) => f.id), unproven: drive.exam.unproven };
    };
    expect(park('keyboard')).toEqual({ faults: ['taskLook'], unproven: {} });
    expect(park('webcam')).toEqual({ faults: [], unproven: { taskLook: 1 } });
  });
});
