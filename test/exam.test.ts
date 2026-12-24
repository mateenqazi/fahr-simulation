import { describe, expect, it } from 'vitest';
import { stepCar, type CarState } from '../src/car';
import { Exam, START, turnStep, type Driver, type Mode } from '../src/exam';
import {
  arms, BOX, BUILDINGS, control, DIRS, GRID, LANE, lightState, limitAt, onRoad, seeded, SPACING, turnDir, type Dir,
} from '../src/town';

const DT = 1 / 60;
interface Habits { signal?: boolean; look?: boolean; stop?: boolean; lights?: boolean; kmh?: number }

/** A robot driver. It uses the same steering and pedals as a person and follows the examiner. */
function drive(exam: Exam, habits: Habits = {}, seconds = 600) {
  const h = { signal: true, look: true, stop: true, lights: true, kmh: 0, ...habits };
  const car: CarState = { ...START };
  let heading: Dir = 0;
  let node = { i: 1, j: 2 };
  let path: { x: number; z: number }[] = [];
  let halted = false;
  const lane = (i: number, j: number, d: Dir, along: number) => ({
    x: i * SPACING + DIRS[d].x * along - DIRS[d].z * LANE,
    z: j * SPACING + DIRS[d].z * along + DIRS[d].x * LANE,
  });
  const turnOf = () => {
    if (control(node.i, node.j, heading) === 'bend')
      return turnDir(arms(node.i, node.j).find((d) => d !== turnDir(heading, 2))!, -heading);
    return exam.plan ? turnStep(exam.plan.turn) : 0;
  };
  for (let t = 0; t < seconds && !exam.finished; t += DT) {
    const dir = DIRS[heading];
    const toBox = (node.i * SPACING - car.x) * dir.x + (node.j * SPACING - car.z) * dir.z - BOX - 2.1;
    const rule = control(node.i, node.j, heading);
    const turn = turnOf();
    const inTurn = path.length > 0;
    let want = (h.kmh || limitAt(car.x, car.z) - 4) / 3.6;
    const slowTo = (v: number, dist: number) => (want = Math.min(want, Math.sqrt(v * v + 2 * 2.5 * Math.max(0, dist))));
    if (exam.isPullingOver) want = 0;
    if (inTurn || turn) slowTo(4, inTurn ? 0 : toBox);
    if (!inTurn && toBox > 0) {
      const closed = rule === 'light' && h.lights && lightState(node.i, node.j, heading, exam.time) !== 'green';
      if (closed || (rule === 'stop' && h.stop && !halted)) slowTo(0, toBox - 2);
      if (rule === 'stop' && car.speed < 0.1 && toBox < 4.5) halted = true;
    }
    if (!inTurn && toBox <= 0) {
      const out = turnDir(heading, turn);
      const a = lane(node.i, node.j, heading, -BOX);
      const b = lane(node.i, node.j, out, BOX);
      const corner = turn ? { x: heading % 2 ? b.x : a.x, z: heading % 2 ? a.z : b.z } : { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      for (let k = 1; k <= 20; k++) {
        const s = k / 20;
        const mix = (p: number, q: number, r: number) => (1 - s) ** 2 * p + 2 * s * (1 - s) * q + s * s * r;
        path.push({ x: mix(a.x, corner.x, b.x), z: mix(a.z, corner.z, b.z) });
      }
      heading = out;
    }
    let aim;
    const reach = 3 + car.speed * 0.35;
    while (path.length && Math.hypot(path[0].x - car.x, path[0].z - car.z) < reach) path.shift();
    if (path.length) aim = path[0];
    else {
      if (inTurn) {
        node = { i: node.i + DIRS[heading].x, j: node.j + DIRS[heading].z };
        halted = false;
      }
      const d = DIRS[heading];
      const along = (car.x - node.i * SPACING) * d.x + (car.z - node.j * SPACING) * d.z + reach + 2;
      aim = lane(node.i, node.j, heading, along);
    }
    const angle = Math.atan2(aim.x - car.x, -(aim.z - car.z)) - car.heading;
    const off = Math.atan2(Math.sin(angle), Math.cos(angle));
    const steer = Math.max(-1, Math.min(1, off * 3));
    const side = (inTurn ? 0 : turn === 1 ? 1 : turn === 3 ? -1 : 0) as -1 | 0 | 1;
    const driver: Driver = {
      signal: h.signal ? (exam.isPullingOver ? 1 : toBox < 40 ? side : 0) : 0,
      look: h.look && toBox < 15 ? side : 0,
    };
    const diff = want - car.speed;
    const crashed = stepCar(car, { steer, throttle: diff > 0 ? Math.min(1, diff) : 0, brake: diff < 0 ? Math.min(1, -diff) : 0 }, DT);
    if (crashed) exam.crash();
    exam.update(DT, car, driver);
  }
  return exam;
}
const ids = (exam: Exam) => exam.faults.map((f) => f.id);
const make = (seed: number, mode: Mode = 'exam') => new Exam(mode, seeded(seed));

describe('town', () => {
  it('has roads where cars drive and no road through the blocks', () => {
    expect(onRoad(100, 150)).toBe(true);
    expect(onRoad(150, 150)).toBe(false);
    expect(onRoad(-5, 100)).toBe(false);
    expect(onRoad(105, 105)).toBe(true);
    expect(onRoad(108, 108)).toBe(false);
  });
  it('keeps houses off the road and apart', () => {
    for (const b of BUILDINGS)
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) expect(onRoad(b.x + (sx * b.w) / 2, b.z + (sz * b.d) / 2)).toBe(false);
    BUILDINGS.forEach((a, n) =>
      BUILDINGS.slice(n + 1).forEach((b) => {
        const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.01;
        expect(apart, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(true);
      }),
    );
  });
  it('never shows green to crossing roads', () => {
    for (let t = 0; t < 48; t += 0.1)
      for (const n of [1, 2])
        if (lightState(n, n, 0, t) !== 'red') expect(['red', 'redyellow']).toContain(lightState(n, n, 1, t));
  });
  it('gives each junction a rule', () => {
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) for (const d of arms(i, j)) expect(control(i, j, d)).toBeTruthy();
  });
});

describe('exam', () => {
  it('passes a careful driver on many routes', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const exam = drive(make(seed));
      expect({ seed, faults: ids(exam), finished: exam.finished, passed: exam.passed }).toEqual({ seed, faults: [], finished: true, passed: 8 });
    }
  });
  it('sees a missing signal and a missing shoulder check', () => {
    expect(ids(drive(make(3), { signal: false }))).toContain('signal');
    expect(ids(drive(make(3), { look: false }))).toContain('shoulder');
  });
  const seen = (habits: Habits) => new Set([1, 2, 3, 4, 5, 6, 7, 8].flatMap((s) => ids(drive(make(s), habits))));
  it('fails a driver who ignores stop signs or red lights', () => {
    expect(seen({ stop: false })).toEqual(new Set(['stop']));
    expect(seen({ lights: false })).toEqual(new Set(['red']));
  });
  it('sees speeding', () => {
    const at = (kmh: number) => {
      const exam = make(1);
      for (let t = 0; t < 4; t += DT) exam.update(DT, { ...START, z: 250, speed: kmh / 3.6 }, { signal: 0, look: 0 });
      return ids(exam);
    };
    expect(at(52)).toEqual([]);
    expect(at(60)).toEqual(['speed']);
    expect(at(75)).toEqual(['speedHigh']);
  });
  it('sees the wrong side, the kerb and leaving the road', () => {
    const put = (x: number, speed: number, seconds: number) => {
      const exam = make(1);
      const car = { ...START, x, speed };
      for (let t = 0; t < seconds; t += DT) exam.update(DT, car, { signal: 0, look: 0 });
      return ids(exam);
    };
    expect(put(98, 5, 3)).toEqual(['wrongSide']);
    expect(put(103.5, 5, 1)).toEqual(['kerb']);
    expect(put(105, 5, 1)).toEqual(['offRoad']);
  });
  it('does not end a free drive after a serious fault', () => {
    const exam = make(1, 'free');
    exam.crash();
    expect(exam.finished).toBe(false);
    expect(exam.failed).toBe(true);
  });
});
