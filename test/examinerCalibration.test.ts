import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { START } from '../src/core/exam';
import { assess } from '../src/core/exam/assess';
import { SpeedCheck } from '../src/core/exam/checks/speed';
import { canStopAtYellow } from '../src/core/exam/checks/junction';
import { PRACTICE_TOWN } from '../src/core/town';

type Case = { question: string; expected: boolean; evaluate: () => boolean };
const cases: Case[] = [];
for (const [kmh, seconds, expected] of [
  [50, 5, false], [54, 4, false], [56, 2.5, false], [56, 3, true],
  [70, 1.5, false], [72, 1, false], [72, 1.2, true],
] as const) {
  cases.push({
    question: `50 km/h limit. Constant ${kmh} km/h for ${seconds} s. Would you record a speeding fault by this point?`,
    expected, evaluate: () => speeding(kmh, seconds, 60),
  });
}

function speeding(kmh: number, seconds: number, hz: number) {
  const faults: string[] = [];
  const check = new SpeedCheck(id => faults.push(id), PRACTICE_TOWN.network);
  const car = { ...START, z: 250, speed: kmh / 3.6 };
  for (let i = 0; i < Math.round(seconds * hz); i++) check.update(1 / hz, car);
  return faults.length > 0;
}

for (const [distance, expected] of [[5, false], [15, false], [35, true], [55, true]] as const) {
  cases.push({
    question: `At 30 km/h the light turns yellow with the front bumper ${distance} m before the line. No following traffic. Would you expect a safe normal stop?`,
    expected, evaluate: () => canStopAtYellow(30 / 3.6, distance),
  });
}

for (const side of [-1, 1] as const) {
  for (const [offset, behind, speed, expected] of [
    [2, 0, 5, true], [-2, 0, 5, false], [2, 8, 2, false], [2, 7, 9, true], [0, 8, 1, false],
  ] as const) {
    const x = side * offset;
    const position = x ? `2 m to the ${x > 0 ? 'right' : 'left'}` : 'in line';
    cases.push({
      question: `Driver at 18 km/h starts moving ${side > 0 ? 'right' : 'left'} without a shoulder check. Cyclist travelling parallel at ${speed * 3.6} km/h, ${position}, ${behind} m behind (centre to centre). Does cyclist risk make this a serious fault?`,
      expected, evaluate: () => {
        const car = { ...START, x: 0, z: 0, heading: 0, speed: 5 };
        return assess('shoulder', false, { car, side, people: [], limit: 50, before: 0,
          conditions: { daytime: 'day', weather: 'clear' },
          cars: [{ ...car, model: 'cyclist', x, z: behind, speed }],
        }).serious;
      },
    });
  }
}

for (const scenario of cases) it(scenario.question, () => expect(scenario.evaluate()).toBe(scenario.expected));

for (const hz of [10, 30, 60, 120]) {
  it(`respects strict duration boundaries at ${hz} Hz`, () => {
    for (const [speed, seconds] of [[56, 2.5], [72, 1]]) {
      expect(speeding(speed, seconds, hz)).toBe(false);
      expect(speeding(speed, seconds + 1 / hz, hz)).toBe(true);
    }
  });
}

const questions = cases.map(c => c.question);
const version = createHash('sha256').update(new TextEncoder().encode(JSON.stringify(questions))).digest('hex');
const choices = ['yes', 'no', 'uncertain'];

function compare(input: unknown) {
  if (!input || typeof input !== 'object' || !('version' in input) || input.version !== version
    || !('answers' in input) || !Array.isArray(input.answers) || input.answers.length !== cases.length
    || !('reviewer' in input) || typeof input.reviewer !== 'string' || !input.reviewer.trim()) {
    throw new Error('Invalid or incompatible review');
  }
  const counts = { truePositive: 0, trueNegative: 0, falsePositive: 0, falseNegative: 0, uncertain: 0 };
  const disagreements: number[] = [];
  const answers: unknown[] = input.answers;
  cases.forEach((scenario, i) => {
    const answer = answers[i];
    if (typeof answer !== 'string' || !choices.includes(answer)) throw new Error('Invalid answer');
    if (answer === 'uncertain') return counts.uncertain++;
    const actual = scenario.evaluate();
    const reference = answer === 'yes';
    if (actual !== reference) disagreements.push(i + 1);
    if (actual) counts[reference ? 'truePositive' : 'falsePositive']++;
    else counts[reference ? 'falseNegative' : 'trueNegative']++;
  });
  return { counts, disagreements };
}

it('separates abstentions, false alarms and missed decisions and rejects incompatible reviews', () => {
  const answers: string[] = cases.map(c => c.expected ? 'yes' : 'no');
  const review = { reviewer: 'fixture', version, answers };
  expect(compare(review).disagreements).toEqual([]);
  answers[0] = 'yes';
  answers[1] = 'uncertain';
  answers[3] = 'no';
  expect(compare(review)).toMatchObject({ disagreements: [1, 4], counts: { falsePositive: 1, falseNegative: 1, uncertain: 1 } });
  expect(() => compare({ ...review, version: 'old' })).toThrow();
  expect(() => compare({ ...review, answers: [] })).toThrow();
  expect(() => compare({ ...review, answers: answers.map(() => 'maybe') })).toThrow();
});

if (process.env.EXAM_REVIEW) it('prepares or compares an independent instructor review', () => {
  const path = process.env.EXAM_REVIEW!;
  if (path === 'prepare') {
    const form = readFileSync('tools/instructorReview.html', 'utf8');
    writeFileSync('instructor-review.local.html', form.replace('/*PACKET*/', JSON.stringify({ questions, version, choices })));
    return;
  }
  const result = compare(JSON.parse(readFileSync(path, 'utf8')));
  console.log(result);
  expect(result.counts.uncertain).toBeLessThan(cases.length);
  expect(result.disagreements).toEqual([]);
});
