import { describe, expect, it } from 'vitest';
import { Drive } from '../src/app/Drive';
import { Handling, stepCar, type CarState, type Pedals } from '../src/core/car';
import { COMPETENCIES, judge, siteNear, TASK_IDS, type TaskId } from '../src/core/exam';
import { assess } from '../src/core/exam/assess';
import { AREA_OF } from '../src/core/exam/competencies';
import type { FaultId } from '../src/core/exam/faults';
import { seeded } from '../src/core/random';
import type { Session } from '../src/core/session';
import { angleBetween, PRACTICE_TOWN, type Point } from '../src/core/town';
import { Preparation } from '../src/core/vehicle/preparation';
import { vi } from 'vitest';
import { frankfurt } from './helpers/city';

vi.mock('../src/audio', () => ({ tick: () => {} }));

/** Where to steer, how far to turn, and where to steer back */
// Countersteer earlier as the rear axle now follows the parking arc.
const PARK = [5.1, 0.7, 1.16];
const DT = 1 / 60;
const EYES = { look: 0 as const, mirror: true };
const session = (task: TaskId, more: Partial<Session> = {}): Session => ({ kind: 'task', task, seed: 3, map: 'practice', repeat: 1, ...more });
const start = (task: TaskId, more: Partial<Session> = {}) => {
  const drive = new Drive('training', undefined, PRACTICE_TOWN, session(task, more));
  // Alone on the road, so that only the exercise matters
  drive.traffic.cars.length = 0;
  drive.toggleHandbrake();
  return drive;
};
const run = (drive: Drive, seconds: number, pedals: (car: CarState) => Partial<Pedals>, until = () => false) => {
  for (let t = 0; t < seconds && !drive.exam.finished && !until(); t += DT) drive.update(DT, { throttle: 0, brake: 0, steer: 0, ...pedals(drive.car) }, EYES);
};
/** Keeps a speed; negative is backwards. */
const hold = (car: CarState, speed: number) => {
  const more = Math.abs(speed) - Math.abs(car.speed);
  return { throttle: Math.max(0, Math.min(0.6, more)), brake: Math.max(0, Math.min(1, -more)) };
};
/** Steers along a line, forwards or backwards */
const along = (car: CarState, aim: Point) => {
  const back = car.reverse ? Math.PI : 0;
  const angle = angleBetween(car.heading + back, Math.atan2(aim.x - car.x, car.z - aim.z));
  return Math.max(-1, Math.min(1, angle * 3)) * (back ? -1 : 1);
};

describe('driving exercises', () => {
  it('finds a place for each one near every start', () => {
    for (const town of [PRACTICE_TOWN, frankfurt('Bornheim'), frankfurt('Höchst')]) for (const id of TASK_IDS) expect(siteNear(town, id, town.start), `${town.name} ${id}`).not.toBeNull();
  });

  it('accepts a hard brake after the call and refuses a soft one', () => {
    for (const [brake, passed] of [[1, true], [0.12, false]] as const) {
      const drive = start('emergency');
      const { exam } = drive;
      run(drive, 60, (car) => (exam.lastSpeech.de.startsWith('Stopp') ? { brake } : hold(car, 30 / 3.6)));
      expect(exam.taskResults.map((r) => r.passed), exam.taskResults[0]?.notes.join()).toEqual([passed]);
      expect(exam.result).toBe('trained');
    }
  });

  /** The usual way: beside the front car, back to the right, then to the left */
  const park = (from: number, angle: number, counter: number) => {
    const drive = start('parallel');
    const { exam, car } = drive;
    const { link, along: at } = exam.task!.site;
    const s = () => link.path.project(car);
    run(drive, 40, () => ({ ...hold(car, s().along > at + 1 ? 1.2 : 4), steer: along(car, link.path.beside(s().along + 6, 0.8)) }), () => s().along > at + 5.6);
    run(drive, 5, () => ({ brake: 0.6 }), () => car.speed === 0);
    drive.toggleReverse();
    const heading = link.path.pose(at).heading;
    const turned = () => angleBetween(heading, car.heading);
    run(drive, 10, () => hold(car, 0.8), () => s().along < at + from);
    run(drive, 20, () => ({ ...hold(car, 0.6), steer: Math.max(-1, Math.min(1, (angle + turned()) * 6)) }), () => s().right > counter);
    run(drive, 20, () => ({ ...hold(car, 0.6), steer: -1 }), () => turned() > -0.03);
    run(drive, 6, () => ({ brake: 1 }));
    return { exam, right: s().right, along: s().along - at, turned: turned() };
  };

  it('parks backwards beside the kerb with the steering of a real car', () => {
    const { exam, ...end } = park(PARK[0], PARK[1], PARK[2]);
    expect(exam.taskResults, JSON.stringify(end)).toMatchObject([{ id: 'parallel', passed: true }]);
  });
  it('turns around on the road in three moves', () => {
    const drive = start('turnAround');
    const { exam, car } = drive;
    const { link, along: at } = exam.task!.site;
    const s = () => link.path.project(car);
    run(drive, 30, () => ({ ...hold(car, 3), steer: along(car, link.path.beside(s().along + 6, 2.6)) }), () => s().along > at - 6);
    run(drive, 20, () => ({ ...hold(car, 1), steer: -1 }), () => s().right < -1.3);
    run(drive, 3, () => ({ brake: 1, steer: 1 }), () => car.speed === 0);
    drive.toggleReverse();
    run(drive, 20, () => ({ ...hold(car, 1), steer: 1 }), () => s().right > 1.2);
    run(drive, 3, () => ({ brake: 1, steer: -1 }), () => car.speed === 0);
    drive.toggleReverse();
    run(drive, 20, () => ({ ...hold(car, 2), steer: along(car, link.path.beside(s().along - 6, -2)) }));
    expect(exam.taskResults, JSON.stringify(s())).toMatchObject([{ id: 'turnAround', passed: true }]);
  });

  it('notices rolling back on a hill, and is repeated from the start', () => {
    const climb = (holdBrake: boolean) => {
      const drive = start('hill', { repeat: 2 });
      const { exam, car } = drive;
      run(drive, 30, () => hold(car, 4), () => exam.task?.state === 'active');
      run(drive, 6, () => ({ brake: 0.7 }), () => car.speed === 0);
      drive.toggleHandbrake();
      run(drive, 3, () => ({}));
      expect(car.speed).toBe(0);
      if (holdBrake) run(drive, 0.4, () => ({ throttle: 0.9 }));
      drive.toggleHandbrake();
      if (!holdBrake) run(drive, 2.5, () => ({}));
      run(drive, 15, () => ({ throttle: 0.9 }), () => exam.rounds === 1);
      return drive;
    };
    const good = climb(true);
    expect(good.exam.taskResults).toMatchObject([{ passed: true }]);
    expect(good.exam.faults).toEqual([]);
    expect(good.exam.finished).toBe(false);
    expect(good.car.speed).toBeLessThan(0.1);
    expect(climb(false).exam.faults.map((f) => f.id)).toEqual(['rollBack']);
  });
});

describe('the car', () => {
  const car = (more: Partial<CarState> = {}): CarState => ({ x: 102, z: 270, heading: 0, speed: 0, steer: 0, reverse: false, ...more });
  it('is the same as before on a flat road, and rolls on a hill', () => {
    const rolling = car();
    for (let t = 0; t < 1; t += DT) stepCar(rolling, { throttle: 0, brake: 0, steer: 0 }, DT, 1, PRACTICE_TOWN, 0.09);
    expect(rolling.speed).toBeLessThan(-0.4);
    const held = car({ handbrake: true });
    for (let t = 0; t < 1; t += DT) stepCar(held, { throttle: 0, brake: 0, steer: 0 }, DT, 1, PRACTICE_TOWN, 0.09);
    expect(held.speed).toBe(0);
  });
  it('creeps and needs time for the pedals with realistic handling only', () => {
    const none = { throttle: 0, brake: 0, steer: 0 };
    expect(new Handling('easy').update(DT, { ...none, throttle: 1 }, car()).throttle).toBe(1);
    const real = new Handling('realistic');
    expect(real.update(DT, { ...none, throttle: 1 }, car()).throttle).toBeLessThan(0.3);
    const auto = car();
    const coast = new Handling('realistic').update(DT, none, auto);
    expect(coast.throttle).toBe(0);
    stepCar(auto, coast, DT);
    expect(auto.speed).toBeGreaterThan(0);
    expect(new Handling('realistic').update(DT, { ...none, steer: 0.4, isWheel: true }, car()).steer).toBe(0.4);
  });
  it('has to be prepared: nothing fits at first', () => {
    for (let seed = 0; seed < 30; seed++) {
      const p = new Preparation(seeded(seed));
      expect(p.missing).toEqual(['seat', 'mirrors', 'belt']);
      expect(p.faults).toEqual(['seat', 'mirrorsSet', 'belt', 'vehicleCheck']);
      p.setAll();
      expect(p.faults).toEqual([]);
    }
  });
});

describe('judging', () => {
  const situation = { car: { x: 0, z: 0, heading: 0, speed: 8, steer: 0, reverse: false }, cars: [], people: [], conditions: { daytime: 'day', weather: 'clear' }, limit: 50, before: 0 } as const;
  const near = { x: 1.6, z: 3, heading: 0, speed: 5, model: 'cyclist' };
  it('weighs the same fault by its situation', () => {
    expect(assess('signal', false, situation).weight).toBe(0.5);
    expect(assess('signal', false, { ...situation, cars: [{ ...near, z: -20, model: 'suv' }] }).weight).toBe(1);
    expect(assess('shoulder', false, situation)).toMatchObject({ serious: false });
    expect(assess('shoulder', false, { ...situation, cars: [near] })).toMatchObject({ serious: true });
    expect(assess('speed', false, { ...situation, limit: 30 }).weight).toBe(2);
    expect(assess('kerb', false, situation).weight).toBe(2);
    expect(assess('mirror', false, { ...situation, before: 2 }).weight).toBe(1.5);
  });
  it('sorts every fault into one of five areas and grades them', () => {
    const fault = (id: FaultId, weight: number, serious = false) => ({ id, weight, serious }) as never;
    const grades = (...faults: never[]) => Object.fromEntries(judge(faults).map((j) => [j.area, j.grade]));
    expect(Object.keys(grades())).toEqual(Object.keys(COMPETENCIES));
    expect(new Set(Object.values(grades()))).toEqual(new Set(['veryGood']));
    expect(grades(fault('speed', 2), fault('speed', 2), fault('distance', 1)).speed).toBe('insufficient');
    expect(grades(fault('kerb', 1))).toMatchObject({ positioning: 'good', speed: 'veryGood' });
    expect(grades(fault('red', 5, true)).observation).toBe('insufficient');
    expect(Object.keys(AREA_OF).length).toBeGreaterThan(45);
  });
});

it('never asks for emergency braking on a 20 km/h approach in Weckmarkt', async () => {
  const town = frankfurt();
  const link = town.network.links.find(l => l.road.name === 'Weckmarkt' && !l.closed && l.limits.every(s => s[1] === 20) && l.path.length > 120)!;
  const { siteOn } = await import('../src/core/exam/tasks');
  expect(siteOn(town, 'emergency', link)?.link.id).toBeUndefined();
  const alternative = siteNear(town, 'emergency', link.path.pose(30))!;
  expect(alternative.link.limits.every(([, limit]) => limit >= 30 && limit <= 50)).toBe(true);
});

it('allows leaving a completed exam bay once and then grades kerbs normally', async () => {
  const { Exam, startIn } = await import('../src/core/exam');
  const { QUIET } = await import('./helpers/robot');
  const town = PRACTICE_TOWN;
  const exam = new Exam('exam', () => 0.3, undefined, town, { minutes: 0.01, withTask: true });
  const car = startIn(town);
  const tick = () => exam.update(DT, car, { ...QUIET, mirror: true });
  for (let n = 0; n < 1800 && !exam.task; n++) {
    car.speed = 4;
    car.z -= car.speed * DT;
    tick();
  }
  expect(exam.task?.id).toBe('bay');
  const { link, along } = exam.task!.site;
  const at = (depth: number) => {
    Object.assign(car, link.path.beside(along, link.road.half + depth));
    car.heading += Math.PI / 2;
    tick();
  };
  Object.assign(car, link.path.beside(along - 15, link.lanes[0]));
  tick();
  car.speed = 0;
  for (let i = 0; i < 130; i++) at(2.45);
  expect(exam.taskResults[0]?.passed).toBe(true);
  car.speed = -1;
  for (let d = 2.45; d > -3; d -= DT) at(d);
  expect(exam.faults.map(f => f.id)).toEqual([]);
  at(-1);
  expect(exam.faults.map(f => f.id)).toEqual(['kerb']);
});
