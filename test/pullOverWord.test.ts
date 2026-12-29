import { describe, expect, it } from 'vitest';
import type { CarState } from '../src/core/car';
import { CAR } from '../src/core/car';
import { PullOverCheck } from '../src/core/exam/checks/pullOver';
import { PRACTICE_TOWN } from '../src/core/town';
import { DT, QUIET } from './helpers/robot';

const { link } = PRACTICE_TOWN.start;
const at = (along: number, right: number): CarState => ({ ...link.path.beside(along, right), speed: 0, steer: 0, reverse: false });
const middle = link.path.length / 2;
const kerb = link.road.half - CAR.width / 2 - 0.35;

/** Stands for some seconds and counts how often the examiner has to say something */
function stand(car: CarState, seconds: number, mustWait = false) {
  const check = new PullOverCheck(() => {}, PRACTICE_TOWN);
  let words = 0;
  for (let t = 0; t < seconds; t += DT) {
    if (check.update(DT, car, { ...QUIET, signal: 1, mirror: true }, mustWait)) return { words, done: true };
    if (check.needsWord) words++;
  }
  return { words, done: false };
}

describe('stopping at the end of the test', () => {
  it('ends the test at a good place without a word', () => expect(stand(at(middle, kerb), 10)).toEqual({ words: 0, done: true }));
  it('says once that another place is needed, and not while the car only waits', () => {
    expect(stand(at(middle, link.lanes[0] - 0.4), 60)).toEqual({ words: 1, done: false });
    expect(stand(at(middle, link.lanes[0] - 0.4), 5)).toEqual({ words: 0, done: false });
    expect(stand(at(middle, link.lanes[0] - 0.4), 60, true)).toEqual({ words: 0, done: false });
  });
});
