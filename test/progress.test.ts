import { describe, expect, it, vi } from 'vitest';
import { Drive } from '../src/app/Drive';
import { sessionFor } from '../src/app/training/ProgressPanel';
import { axesOf, movedAxis, pedalsFrom, readSetup, type WheelSetup } from '../src/app/wheel';
import { Exam } from '../src/core/exam';
import { isRecord, mistakesOf, progressOf, recommend, recordOf, reportPage, type DriveRecord } from '../src/core/progress';
import { seeded } from '../src/core/random';
import { assistanceFor, type Session } from '../src/core/session';
import { PRACTICE_TOWN } from '../src/core/town';
import { DT, driveExam, SHORT, type Habits } from './helpers/robot';

vi.mock('../src/audio', () => ({ tick: () => {} }));

const DAY = { daytime: 'day', weather: 'clear' } as const;
const session: Session = { kind: 'exam', seed: 7, map: 'practice', minutes: 3 };
const record = (seed: number, habits: Partial<Habits> = {}, date = new Date(2026, 0, seed + 1)): DriveRecord =>
  recordOf(driveExam(new Exam('exam', seeded(seed), undefined, PRACTICE_TOWN, SHORT), habits), { ...session, seed }, DAY, date);

describe('the history', () => {
  const careless = [1, 2, 3].map((n) => record(n, { signal: false }));
  const good = [4, 5, 6].map((n) => record(n));

  it('keeps a drive as plain data and refuses broken entries', () => {
    const saved = JSON.parse(JSON.stringify(careless[0])) as DriveRecord;
    expect(saved).toEqual(careless[0]);
    expect(isRecord(saved)).toBe(true);
    expect(saved.metres).toBeGreaterThan(200);
    for (const bad of [null, {}, { ...saved, areas: {} }, { ...saved, result: 'x' }, { ...saved, faults: [{ id: 'nothing' }] }, { ...saved, date: 'soon' }]) expect(isRecord(bad)).toBe(false);
  });

  it('counts tests and gives points for each area', () => {
    const p = progressOf([...careless, ...good]);
    expect(p).toMatchObject({ drives: 6, tests: 6, change: null });
    expect(p.passed).toBeGreaterThanOrEqual(3);
    expect(p.course.at(-1)!.average).toBe(4);
    expect(p.course.map((c) => c.date)).toEqual([...p.course.map((c) => c.date)].sort());
  });

  it('recommends what fits to the mistakes, and a longer test after good drives', () => {
    expect(recommend([]).length).toBeGreaterThan(0);
    expect(recommend(careless)).toContainEqual(expect.objectContaining({ kind: 'route', requirements: ['left', 'right', 'light'] }));
    expect(recommend([...careless, ...good])[0]).toMatchObject({ kind: 'test' });
  });

  it('puts the same mistake at the same place together and can drive there again', () => {
    const twice = mistakesOf([careless[0], { ...careless[0], id: 'b' }]);
    expect(twice.every((m) => m.count >= 2)).toBe(true);
    const { fault } = twice[0];
    const again = sessionFor(PRACTICE_TOWN, fault)!;
    expect(again).toMatchObject({ kind: 'junction', repeat: 3 });
    const drive = new Drive('training', undefined, PRACTICE_TOWN, again);
    expect(Math.hypot(drive.car.x - fault.x, drive.car.z - fault.z)).toBeLessThan(130);
  });

  it('writes a report without letting names become code', () => {
    const page = reportPage({ ...careless[0], place: '<script>alert(1)</script>' });
    expect(page).not.toContain('<script>');
    expect(page).toContain('Verkehrsbeobachtung');
    for (const f of careless[0].faults) expect(page).toContain(f.en);
  });
});

describe('a drive with a session', () => {
  it('is the same again with the same seed, and another one with another seed', () => {
    const course = (seed: number) => {
      const drive = new Drive('exam', DAY, PRACTICE_TOWN, { ...session, seed, hazards: { density: 'normal', hazards: true } });
      for (let t = 0; t < 25; t += DT) drive.update(DT, { throttle: 0, brake: 0, steer: 0 }, { look: 0, mirror: false });
      return [...drive.traffic.cars, ...drive.pedestrians.people].map((c) => [c.x, c.z]);
    };
    expect(course(5)).toEqual(course(5));
    expect(course(5)).not.toEqual(course(6));
  });

  it('gives no help in the real test, whatever the setting says', () => {
    expect(assistanceFor('exam', true)).toEqual({ coach: false, liveFaults: false, navigation: false, map: false });
    // A test has no map, also when somebody helps.
    expect(assistanceFor('practice', false)).toEqual({ coach: false, liveFaults: true, navigation: true, map: false });
    expect(assistanceFor('route', true)).toEqual({ coach: true, liveFaults: true, navigation: true, map: true });
  });
});

describe('a steering wheel', () => {
  // As many wheels do: pedals rest at 1 and go to -1.
  const setup: WheelSetup = { id: 'wheel', steer: { axis: 0, from: 0, to: 1 }, throttle: { axis: 2, from: 1, to: -1 }, brake: { axis: 5, from: 1, to: -1 } };
  it('turns its axes into pedals, soft around the middle', () => {
    expect(pedalsFrom([0, 0, 1, 0, 0, 1], setup)).toEqual({ steer: 0, throttle: 0, brake: 0, isWheel: true });
    expect(pedalsFrom([-1, 0, -1, 0, 0, -1], setup)).toEqual({ steer: -1, throttle: 1, brake: 1, isWheel: true });
    expect(pedalsFrom([0.5, 0, 1, 0, 0, 1], setup).steer).toBeCloseTo(0.42, 1);
    expect(pedalsFrom([], setup)).toMatchObject({ throttle: 0, brake: 0 });
  });
  it('finds the axis that moves, also behind the buttons of a gamepad', () => {
    expect(movedAxis([0, 1, 1], [0.1, 1, -1])).toEqual({ axis: 2, from: 1, to: -1 });
    expect(movedAxis([0, 1], [0.1, 0.9])).toBeNull();
    expect(axesOf({ axes: [0.2], buttons: [{ value: 0.7 }] } as unknown as Gamepad)).toEqual([0.2, 0.7]);
    expect(readSetup({ id: 'x' })).toBeNull();
    expect(readSetup(JSON.parse(JSON.stringify(setup)))).toEqual(setup);
  });
});
