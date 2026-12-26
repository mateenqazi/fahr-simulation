import { beforeAll, describe, expect, it } from 'vitest';
import { Exam } from '../src/core/exam';
import { directionText } from '../src/core/exam/phrases';
import { seeded } from '../src/core/random';
import { ALL_REQUIREMENTS, changeRoute, checkRoute, coverageOf, findRoute, generateRoute, metresOf, readRoute, resolveRoute, RouteGuide, validateRoute, type SavedRoute } from '../src/core/routing';
import { junctionSession, prepareSession } from '../src/core/session';
import { exitsOf, laneAt, PRACTICE_TOWN, spotAt, type Link, type Town } from '../src/core/town';
import { frankfurt } from './helpers/city';
import { linkTo } from './helpers/places';
import { driveExam } from './helpers/robot';

let city: Town;
beforeAll(() => void (city = frankfurt('Bornheim')));

/** Can one really drive along these roads? */
const isLegal = (links: readonly Link[]) => links.every((l, k) => !k || exitsOf(links[k - 1]).includes(l));

const route = (more: Partial<SavedRoute> = {}): SavedRoute => ({
  id: 'r', name: 'Around the block', map: 'practice', created: '2026-01-01',
  start: { x: 102, z: 270, heading: 0 }, via: [{ x: 250, z: 100, heading: Math.PI / 2 }, { x: 200, z: 250, heading: Math.PI }], ...more,
});

describe('finding a way', () => {
  it('goes only where cars may go, in both towns', () => {
    for (const town of [PRACTICE_TOWN, city]) {
      const random = seeded(4);
      const open = town.network.links.filter((l) => !l.closed);
      let found = 0;
      for (let n = 0; n < 25; n++) {
        const goal = open[Math.floor(random() * open.length)];
        const way = findRoute(town.start.link, (l) => l === goal);
        if (!way) continue;
        found++;
        expect(isLegal(way)).toBe(true);
        expect(way[0]).toBe(town.start.link);
        expect(way.at(-1)).toBe(goal);
      }
      expect(found).toBeGreaterThan(18);
    }
  });

  it('starts at the exact place, in the right lane and direction', () => {
    const spot = spotAt(PRACTICE_TOWN, { x: 103, z: 240 }, 0)!;
    expect(spot).toMatchObject({ x: 102, z: 240 });
    expect(spotAt(PRACTICE_TOWN, { x: 98, z: 240 })!.heading).toBeCloseTo(Math.PI);
    const oneway = city.network.roads.find((r) => r.oneway && !r.closed && r.path.length > 80)!;
    const { x, z, heading } = oneway.path.pose(40);
    expect(spotAt(city, { x, z }, heading)!.link).toBe(oneway.links[0]);
    expect(spotAt(city, { x, z }, heading + Math.PI)).toBeNull();
  });
});

describe('routes for a purpose', () => {
  it('contains everything that was asked for, out-of-town roads too', () => {
    const made = generateRoute(city, city.start.link, ALL_REQUIREMENTS, seeded(2), 3000);
    expect(made.missing).toEqual([]);
    expect(isLegal(made.links)).toBe(true);
    expect(metresOf(made.links)).toBeGreaterThan(3000);
    expect([...coverageOf(city, made.links)].sort()).toEqual([...ALL_REQUIREMENTS].sort());
    expect(made.links.some((l) => l.road.limit >= 70)).toBe(true);
  });

  it('says what the practice town does not have', () => {
    const made = generateRoute(PRACTICE_TOWN, PRACTICE_TOWN.start.link, ['light', 'left', 'fast'], seeded(1));
    expect(made.missing).toEqual(['fast']);
    expect(made.covered.has('light')).toBe(true);
  });
});

describe('saved routes', () => {
  it('survives a file and refuses anything else', () => {
    expect(readRoute(JSON.parse(JSON.stringify(route())))).toEqual(route());
    for (const bad of [null, 5, {}, { ...route(), via: 'x' }, { ...route(), start: { x: 'a' } }, { ...route(), map: 'berlin' }]) expect(readRoute(bad)).toBeNull();
  });

  it('is approved only without problems, and a change takes the approval away', () => {
    const good = validateRoute(PRACTICE_TOWN, route(), 'Ms Example', '2026-01-02');
    expect(good.validation).toEqual({ by: 'Ms Example', date: '2026-01-02' });
    expect(changeRoute(good, { via: [] }).validation).toBeUndefined();
    expect(() => validateRoute(PRACTICE_TOWN, route({ via: [] }), 'A', '')).toThrow(/point/);
    expect(() => validateRoute(PRACTICE_TOWN, route(), ' ', '')).toThrow(/instructor/);
    expect(checkRoute(city, route()).problems.length).toBeGreaterThan(0);
  });
});

describe('driving a route', () => {
  it('leads the driver to every point and ends at the kerb', () => {
    const { links, targets, start } = resolveRoute(PRACTICE_TOWN, route());
    const exam = driveExam(new Exam('training', seeded(1), undefined, PRACTICE_TOWN, { start, guide: () => new RouteGuide(links, targets) }));
    expect({ result: exam.result, faults: exam.faults.map((f) => f.id), again: exam.recalculations }).toEqual({ result: 'trained', faults: [], again: 0 });
    for (const { link, along } of targets) expect(exam.recorder.track.some(p => link.path.project(p).far < 4 && Math.abs(link.path.project(p).along - along) < 5)).toBe(true);
  });

  it('calculates a new way after a wrong turn and still reaches the goal', () => {
    const { links, targets } = resolveRoute(PRACTICE_TOWN, route());
    const guide = new RouteGuide(links, targets);
    let link = links[0];
    const plan = guide.next(link, 0)!;
    link = exitsOf(link).find((e) => e !== plan.exit)!;
    const seen = new Set<Link>([link]);
    for (let n = 0; n < 30 && !guide.isDone; n++) {
      const next = guide.next(link, laneAt(link, 2));
      guide.advance(link, link.path.length - link.to.reach);
      if (!next) break;
      link = next.exit;
      seen.add(link);
    }
    expect(guide.recalculated).toBe(1);
    expect(guide.isDone).toBe(true);
    for (const t of targets) expect(seen.has(t.link)).toBe(true);
  });

  it('repeats a difficult junction as often as wanted', () => {
    const link = linkTo(1, 1, 0);
    const exit = exitsOf(link)[0];
    const session = junctionSession(PRACTICE_TOWN, link, exit, 'Here')!;
    const { start, guide, atEnd, repeat } = prepareSession(PRACTICE_TOWN, session);
    expect({ atEnd, repeat, link: start!.link }).toEqual({ atEnd: 'repeat', repeat: 3, link });
    const exam = new Exam('training', seeded(1), undefined, PRACTICE_TOWN, { start, guide, atEnd, repeat: 1 });
    expect(exam.plan).toMatchObject({ link, exit });
    driveExam(exam);
    expect({ result: exam.result, rounds: exam.rounds }).toEqual({ result: 'trained', rounds: 1 });
  });
});

describe('the words of the examiner', () => {
  it('names the traffic light, and asks for the lane early', () => {
    const light = city.network.links.find((l) => !l.closed && l.arrival.control === 'light' && l.lanes.length === 1 && exitsOf(l).length > 2)!;
    const [exit] = exitsOf(light);
    expect(directionText({ link: light, exit, turn: 'left', announced: false }).de).toBe('An der Ampel biegen Sie bitte links ab.');
    const wide = city.network.links.find((l) => !l.closed && l.lanes.length > 1 && exitsOf(l).length > 2)!;
    expect(directionText({ link: wide, exit: exitsOf(wide)[0], turn: 'right', announced: false }).de).toMatch(/^Ordnen Sie sich bitte rechts ein\./);
  });
});

it('selects fast roads by signed sections in the direction of travel', () => {
  const slow = city.network.links.find(l => l.road.name === 'Theodor-Heuss-Allee' && l.road.limit === 80 && l.limits.every(s => s[1] === 50))!;
  const fast = city.network.links.find(l => l.road.name === 'Isenburger Schneise' && l.road.limit === 60 && l.limits.some(s => s[1] === 80))!;
  expect(coverageOf(city, [slow]).has('fast')).toBe(false);
  expect(coverageOf(city, [fast]).has('fast')).toBe(true);
});

it('measures only the selected stretch and waits for every same-road waypoint', () => {
  const link = city.network.links.find(l => !l.closed && l.road.name === 'Schüttenhelmweg' && l.path.length > 500)!;
  const at = (s: number) => link.path.beside(s, link.lanes[0]);
  const short = route({ map: 'frankfurt', start: at(100), via: [at(110)] });
  expect(checkRoute(city, short).metres).toBeCloseTo(10, 0);
  expect(() => validateRoute(city, short, 'Instructor', '')).toThrow(/too short/);
  const longer = { ...short, via: [at(200), at(450)] };
  expect(checkRoute(city, longer).metres).toBeCloseTo(350, 0);
  const options = prepareSession(city, { kind: 'route', map: 'frankfurt', seed: 1, route: longer });
  const exam = new Exam('training', seeded(1), undefined, city, options);
  for (const s of [100, 201, 449, 451]) {
    exam.update(0.1, { ...at(s), speed: 6, steer: 0, reverse: false }, { signal: 0, look: 0, mirror: false, lights: false, wipers: false });
    expect(exam.isPullingOver, String(s)).toBe(s > 450);
  }
});

it('does not count a crossing beyond the destination or approve a backwards pin', () => {
  const start = { x: 102, z: 180, heading: 0 };
  const to = (z: number) => checkRoute(PRACTICE_TOWN, route({ start, via: [{ ...start, z }] }));
  expect(to(165).covered.has('zebra')).toBe(false);
  expect(to(130).covered.has('zebra')).toBe(true);
  expect(to(185).problems.join()).toMatch(/behind/);
});

it('preserves the approved destination at the limit and rejects an extra pin without truncation', () => {
  const way = generateRoute(PRACTICE_TOWN, PRACTICE_TOWN.start.link, [], seeded(2), 7000);
  const via = way.links.slice(1, 62).map(l => l.path.beside(50, l.lanes[0]));
  const { x, z, heading } = PRACTICE_TOWN.start;
  const full = route({ start: { x, z, heading }, via: via.slice(0, 60) });
  const approved = validateRoute(PRACTICE_TOWN, full, 'Instructor', '2026-01-02');
  expect(readRoute(JSON.parse(JSON.stringify(approved)))).toEqual(approved);
  const tooLong = { ...approved, via };
  expect(readRoute(tooLong)).toBeNull();
  const recovered = readRoute(tooLong, 'storage')!;
  expect(recovered.via).toEqual(via);
  expect(recovered.validation).toBeUndefined();
  expect(() => validateRoute(PRACTICE_TOWN, tooLong, 'Instructor', '')).toThrow(/60/);
});
