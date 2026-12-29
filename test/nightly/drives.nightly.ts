import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Conditions } from '../../src/core/conditions';
import { gripOf } from '../../src/core/conditions';
import { Exam, startIn } from '../../src/core/exam';
import { Pedestrians } from '../../src/core/pedestrians';
import { seeded } from '../../src/core/random';
import { lightState } from '../../src/core/town';
import { Traffic, type Player } from '../../src/core/traffic';
import { DISTRICTS, frankfurt } from '../helpers/city';
import { driveExam } from '../helpers/robot';

/** One careful drive in each district. The conditions change from one district to the next, and with SEED each night. */
const SEED = Number(process.env.SEED ?? 1);
const MINUTES = Number(process.env.MINUTES ?? 4);
/** One of several machines: PART=2/4 drives each fourth district, beginning with the second. */
const [PART, PARTS] = (process.env.PART ?? '1/1').split('/').map(Number);
const TIMES = ['morning', 'noon', 'evening', 'night'] as const;
const SKIES = ['clear', 'rain', 'fog'] as const;
const CARS = [6, 14, 26];
/** Seconds without moving, away from a red light, after which something is wrong */
const STALLED = 100;
/** What a careful driver must never get. The rest depends on the way and is only written down. */
const NEVER = ['red', 'stop', 'giveWay', 'zebra', 'turnPerson', 'crash', 'crashCar', 'crashPerson', 'crashCyclist', 'crashTree', 'crashPost', 'crashSignal', 'offRoad', 'wrongSide', 'noEntry', 'forbiddenTurn'];

export const fingerprint = () => createHash('sha256').update(readFileSync('public/maps/frankfurt/streets.json')).digest('hex').slice(0, 12);

describe(`drives in all districts, seed ${SEED}, map ${fingerprint()}`, () => {
  it('covers every district', () => expect(DISTRICTS.length).toBe(46));

  it.each(DISTRICTS.map((name, n) => [name, n] as const).filter(([, n]) => n % PARTS === (PART - 1)))('%s', async (name, n) => {
    const seed = SEED * 1000 + n;
    const conditions: Conditions = { daytime: TIMES[(n + SEED) % 4], weather: SKIES[(n + (SEED >> 2)) % 3], week: (n + SEED) % 2 ? 'workday' : 'free' };
    const town = frankfurt(name);
    await town.loadAround(town.start, 900);
    const exam = new Exam('exam', seeded(seed), conditions, town, { minutes: MINUTES });
    const traffic = new Traffic(seeded(seed + 1), startIn(town), gripOf(conditions), CARS[n % 3], town);
    const people = new Pedestrians(seeded(seed + 2), town);

    let [still, longest, metres] = [0, 0, 0];
    let last = { x: town.start.x, z: town.start.z };
    let where = '';
    const usual = traffic.update.bind(traffic);
    traffic.update = (dt: number, time: number, player: Player | null, stop) => {
      if (player) {
        const { car } = player;
        metres += Math.hypot(car.x - last.x, car.z - last.z);
        last = { x: car.x, z: car.z };
        const { link } = town.network.linkOf(car, car.heading);
        // Waiting for green is right, however long it takes.
        const waits = link.arrival.control === 'light' && lightState(link.arrival, time) !== 'green';
        still = car.speed < 0.1 && !waits ? still + dt : waits ? still : 0;
        if (still > longest) [longest, where] = [still, `${link.road.name} ${Math.round(car.x)}/${Math.round(car.z)}`];
      }
      usual(dt, time, player, stop);
    };
    driveExam(exam, {}, traffic, people, conditions, MINUTES * 60 + 240, town);

    const result = { district: name, seed, map: fingerprint(), minutes: MINUTES, conditions, cars: CARS[n % 3], result: exam.result, metres: Math.round(metres), longestStop: Math.round(longest), where, faults: exam.faults.map((f) => ({ id: f.id, time: Math.round(f.time), x: Math.round(f.place.x), z: Math.round(f.place.z), street: f.place.link.road.name })) };
    mkdirSync('nightly', { recursive: true });
    writeFileSync(`nightly/${name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${seed}.json`, JSON.stringify(result, null, 2));
    expect(result.faults.filter((f) => NEVER.includes(f.id))).toEqual([]);
    expect(longest, `stands at ${where}`).toBeLessThan(STALLED);
    expect(metres).toBeGreaterThan(300);
  });
});
