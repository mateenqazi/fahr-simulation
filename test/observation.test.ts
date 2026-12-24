import { describe, expect, it } from 'vitest';
import type { CarState } from '../src/core/car';
import { EquipmentCheck } from '../src/core/exam/checks/equipment';
import { JunctionCheck } from '../src/core/exam/checks/junction';
import type { Conditions } from '../src/core/conditions';
import type { Driver } from '../src/core/exam';
import { curve, lanePoint, Path, PRACTICE_TOWN } from '../src/core/town';
import { exitOf, linkTo } from './helpers/places';
import { QUIET } from './helpers/robot';

const DT = 1 / 60;
const SPEED = 4;

/**
 * Drives north to junction (1, 2) and turns there. `eyes` gets the metres to the edge of the junction,
 * negative inside and behind it.
 */
function turn(side: -1 | 1, eyes: (metres: number) => Partial<Driver>) {
  const link = linkTo(1, 2, 0);
  const exit = exitOf(link, side > 0 ? 'right' : 'left');
  const way = new Path([lanePoint(link, 10), ...curve(link, exit), lanePoint(exit, 45)]);
  const faults: string[] = [];
  const check = new JunctionCheck((id) => faults.push(id), PRACTICE_TOWN.network);
  for (let s = 0, t = 0; s < way.length; s += SPEED * DT, t += DT) {
    const car: CarState = { ...way.pose(s), speed: SPEED, steer: 0, reverse: false };
    check.update(t, car, { ...QUIET, signal: side, ...eyes(81 - s - 2.1) });
  }
  return faults;
}

const during = (metres: number, from: number, to: number) => metres <= from && metres >= to;
const good = (m: number) => during(m, 20, 18);

describe('shoulder check', () => {
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'left' : 'right';
    const shoulder = (look: (m: number) => -1 | 0 | 1) => turn(side, (m) => ({ look: look(m), mirror: good(m) }));
    it(`${name}: before the turn is right`, () => {
      expect(shoulder((m) => (during(m, 8, 5) ? side : 0))).toEqual([]);
      expect(shoulder((m) => (during(m, 0.5, 0) ? side : 0))).toEqual([]);
    });
    it(`${name}: never`, () => expect(shoulder(() => 0)).toEqual(['shoulder']));
    it(`${name}: to the wrong side`, () => expect(shoulder((m) => (during(m, 8, 5) ? (-side as -1 | 1) : 0))).toEqual(['shoulderWrong']));
    it(`${name}: long before`, () => expect(shoulder((m) => (during(m, 60, 58) ? side : 0))).toEqual(['shoulderEarly']));
    it(`${name}: only while leaving the junction`, () => expect(shoulder((m) => (during(m, -11, -14) ? side : 0))).toEqual(['shoulderLate']));
    it(`${name}: only after the turn`, () => expect(shoulder((m) => (m < -30 ? side : 0))).toEqual(['shoulder']));
    it(`${name}: a look that goes on into the turn counts`, () => expect(shoulder((m) => (during(m, 5, -12) ? side : 0))).toEqual([]));
  }
});

describe('mirror check', () => {
  const mirror = (when: (m: number) => boolean) => turn(1, (m) => ({ mirror: when(m), look: during(m, 8, 5) ? 1 : 0 }));
  it('before the turn is right', () => expect(mirror((m) => during(m, 25, 24))).toEqual([]));
  it('never', () => expect(mirror(() => false)).toEqual(['mirror']));
  it('long before', () => expect(mirror((m) => during(m, 78, 76))).toEqual(['mirrorEarly']));
  it('only while turning', () => expect(mirror((m) => during(m, -11, -14))).toEqual(['mirrorLate']));
  it('is judged apart from the shoulder check', () => {
    expect(turn(1, (m) => ({ mirror: good(m) }))).toEqual(['shoulder']);
    expect(turn(1, (m) => ({ look: during(m, 8, 5) ? 1 : 0 }))).toEqual(['mirror']);
    expect(turn(1, () => ({}))).toEqual(['mirror', 'shoulder']);
  });
});

describe('equipment', () => {
  const drive = (conditions: Conditions, driver: Partial<Driver>, seconds = 20, speed = 10) => {
    const faults: string[] = [];
    // The real list of faults keeps quiet for the given time.
    const check = new EquipmentCheck((id) => !faults.includes(id) && faults.push(id), conditions);
    const car: CarState = { x: 102, z: 250, heading: 0, speed, steer: 0, reverse: false };
    for (let t = 0; t < seconds; t += DT) check.update(DT, car, { ...QUIET, ...driver });
    return faults;
  };
  it('asks for headlights in the dark, rain and fog', () => {
    expect(drive({ daytime: 'night', weather: 'clear' }, {})).toEqual(['lights']);
    expect(drive({ daytime: 'day', weather: 'fog' }, {})).toEqual(['lights']);
    expect(drive({ daytime: 'night', weather: 'clear' }, { lights: true })).toEqual([]);
    expect(drive({ daytime: 'day', weather: 'clear' }, {})).toEqual([]);
    expect(drive({ daytime: 'day', weather: 'clear' }, { lights: true })).toEqual([]);
  });
  it('asks for wipers in rain and only there', () => {
    expect(drive({ daytime: 'day', weather: 'rain' }, { lights: true })).toEqual(['wipers']);
    expect(drive({ daytime: 'day', weather: 'rain' }, { lights: true, wipers: true })).toEqual([]);
    expect(drive({ daytime: 'day', weather: 'clear' }, { wipers: true })).toEqual(['wipersDry']);
  });
  it('gives time to notice and does not count while standing', () => {
    expect(drive({ daytime: 'night', weather: 'rain' }, {}, 6)).toEqual([]);
    expect(drive({ daytime: 'night', weather: 'rain' }, {}, 60, 0)).toEqual([]);
  });
});
