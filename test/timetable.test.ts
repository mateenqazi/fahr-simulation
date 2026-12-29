import { beforeAll, describe, expect, it } from 'vitest';
import type { Conditions } from '../src/core/conditions';
import { Hazards } from '../src/core/hazards';
import { tramExit, tramLinks } from '../src/core/hazards/tram';
import { seeded } from '../src/core/random';
import { findRoute } from '../src/core/routing';
import type { Link, Point, Town } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { windowFor } from '../src/core/transit/calendar';
import { matchLine, type LineStop } from '../src/core/transit/match';
import { stopsOn } from '../src/core/transit/Passengers';
import { NO_DAYS, packHours, Timetable, type TimetableFile } from '../src/core/transit/timetable';
import { transitLine } from '../src/app/trafficLine';
import { fullFrankfurt } from './helpers/city';

// The lines of this test are invented. Only the streets and stops are those of the map.
const EVENING: Conditions = { daytime: 'evening', weather: 'clear' };
const NIGHT: Conditions = { daytime: 'night', weather: 'clear' };
let town: Town;
let rails: Link[];
let streets: Link[];
beforeAll(() => {
  town = fullFrankfurt();
  const starts = [...tramLinks(town)];
  const chain = (link: Link) => {
    const list: Link[] = [];
    for (let l: Link | null = link; l && !list.includes(l); l = tramExit(l)) list.push(l);
    return list;
  };
  rails = starts.map(chain).sort((a, b) => b.reduce((s, l) => s + l.path.length, 0) - a.reduce((s, l) => s + l.path.length, 0))[0];
  // A bus line between two streets with stops that lie some kilometres apart
  const withStops = town.network.links.filter((l) => stopsOn(town, l).some((s) => s.kind === 'bus'));
  for (const from of withStops) {
    const p = from.path.pose(0);
    const to = withStops.find((l) => { const q = l.path.pose(0); const far = Math.hypot(q.x - p.x, q.z - p.z); return far > 2500 && far < 3500; });
    const way = to && findRoute(from, (l) => l === to);
    // Real lines go nearly straight.
    if (way && way.filter((l) => withStops.includes(l)).length > 6 && way.reduce((sum, l) => sum + l.path.length, 0) < 4500) { streets = way; break; }
  }
});

const file = (lines: TimetableFile['lines']): TimetableFile => ({
  source: { publisher: 'Test', url: '', licence: '', attribution: '', retrieved: '2027-01-01', sha256: '', from: 20270101, to: 20270131 }, roads: town.network.roads.length, days: { ...NO_DAYS, school: 8 }, lines,
});
const hours = (from: number, count: number, perHour: number) => ({ school: [from, ...Array<number>(count).fill(perHour)] });
const stopsAlong = (links: readonly Link[], kind: 'bus' | 'tram') => links.flatMap((l, k) => stopsOn(town, l).filter((s) => s.kind === kind).map((s) => ({ at: k, along: s.along, name: s.name || `Stop ${k}` })));
const lineOf = (kind: 'bus' | 'tram', name: string, links: readonly Link[], perHour: number): TimetableFile['lines'][number] =>
  ({ kind, name, to: 'Endstelle', routes: [name], links: links.map((l) => l.id), stops: stopsAlong(links, kind).map((s) => [`${name}-${s.at}`, s.name, s.at, s.along]), hours: hours(5, 13, perHour) });

describe('the streets of a line', () => {
  const near = (links: readonly Link[], kind: 'bus' | 'tram', off: number): LineStop[] => {
    const random = seeded(3);
    return stopsAlong(links, kind).map((s, k) => {
      // As in a real timetable: beside the kerb, and some metres off
      const p: Point = links[s.at].path.beside(s.along, links[s.at].road.half + 1 + random() * off);
      return { ...p, id: String(k), name: s.name };
    });
  };
  it('are found again from the places of the stops alone', () => {
    for (const [kind, links] of [['tram', rails], ['bus', streets]] as const) {
      const stops = near(links, kind, 4);
      expect(stops.length, kind).toBeGreaterThan(5);
      const { pieces, problems } = matchLine(town, kind, stops);
      expect(pieces, kind).toHaveLength(1);
      expect(problems.filter((p) => p.kind === 'noStreet' || p.kind === 'disconnected'), kind).toEqual([]);
      const placed = pieces[0].stops;
      expect(placed).toHaveLength(stops.length);
      const right = stopsAlong(links, kind);
      const wrong = placed.flatMap((p, k) => (p.link === links[right[k].at] ? [] : [`${links[right[k].at].road.name} ${links[right[k].at].id} ${right[k].along.toFixed(0)} of ${links[right[k].at].path.length.toFixed(0)}: ${p.link.road.name} ${p.link.id} ${p.right.toFixed(1)}`]));
      expect(wrong, kind).toEqual([]);
      // One road leads into the next one.
      for (let k = 1; k < pieces[0].links.length; k++) expect(pieces[0].links[k - 1].to).toBe(pieces[0].links[k].from);
    }
  });

  it('are right for nearly every stop of forty lines across the city', () => {
    const random = seeded(1);
    const withStops = town.network.links.filter((l) => stopsOn(town, l).some((s) => s.kind === 'bus'));
    let [all, right] = [0, 0];
    for (let n = 0; n < 60; n++) {
      const from = withStops[Math.floor(random() * withStops.length)], p = from.path.pose(0);
      const to = withStops.find((l) => { const q = l.path.pose(0); const far = Math.hypot(q.x - p.x, q.z - p.z); return far > 2000 && far < 4000; });
      const way = to && findRoute(from, (l) => l === to);
      const wanted = way ? stopsAlong(way, 'bus') : [];
      if (wanted.length < 5) continue;
      const placed = new Map(matchLine(town, 'bus', near(way!, 'bus', 4)).pieces.flatMap((q) => q.stops).map((s) => [s.stop, s.link]));
      all += wanted.length;
      right += wanted.filter((s, k) => placed.get(k) === way![s.at]).length;
    }
    expect(all).toBeGreaterThan(200);
    expect(right / all).toBeGreaterThan(0.97);
  });

  it('report a stop far from every street, and never invent a way to it', () => {
    const stops = near(streets, 'bus', 1);
    stops.splice(3, 0, { id: 'lost', name: 'Im Main', x: 40000, z: 40000 });
    const { pieces, problems } = matchLine(town, 'bus', stops);
    expect(problems).toContainEqual({ stop: 3, kind: 'noStreet' });
    expect(pieces.flatMap((p) => p.stops).some((s) => s.stop === 3)).toBe(false);
  });

  it('keep trams on their rails', () => {
    const lines = tramLinks(town);
    for (const link of matchLine(town, 'tram', near(rails, 'tram', 3)).pieces[0].links) expect(lines.has(link)).toBe(true);
  });
});

describe('what the menu says about it', () => {
  const now = Date.parse('2027-01-20T10:00:00Z');
  const settings = { daytime: 'morning', week: 'workday', weather: 'clear' } as const;
  it('names the hour that is assumed, the dates, and that nothing is live', () => {
    const table = new Timetable(file([lineOf('tram', '11', rails, 6)]), town);
    expect(transitLine(settings, table, now)).toBe('Buses and trams: assumed time Monday to Friday, school day, 07:00 to 07:59. Usual frequency from the timetable from 1.1.2027 to 31.1.2027, not live');
    expect(transitLine(settings, table, Date.parse('2027-06-01T10:00:00Z'))).toContain('an earlier or later timetable');
    expect(transitLine({ ...settings, week: 'free' }, table, now)).toContain('does not cover this kind of day');
    expect(transitLine(settings, undefined, now)).toBe('Buses and trams: estimated, without a timetable');
  });
});

describe('a timetable in the simulator', () => {
  it('belongs to one map only, and packs its hours', () => {
    expect(packHours([0, 0, 3, 0, 2, 0])).toEqual([2, 3, 0, 2]);
    expect(packHours([0, 0])).toBeUndefined();
    const other = new Timetable({ ...file([lineOf('tram', '11', rails, 6)]), roads: 5 }, town);
    expect(other.lines).toEqual([]);
    const table = new Timetable(file([lineOf('tram', '11', rails, 6)]), town);
    expect(table.linesOn(rails[2], 'tram').map((l) => l.name)).toEqual(['11']);
    expect(table.linesOn(rails[2].road.links.find((l) => l !== rails[2])!, 'tram')).toEqual([]);
    expect(table.lines[0].perHour(windowFor(EVENING))).toBe(6);
    // Its last hour is 17:00 to 17:59.
    expect(table.lines[0].perHour(windowFor(NIGHT))).toBe(0);
    expect(table.isOutside(20270215)).toBe(true);
    expect(table.isOutside(20270115)).toBe(false);
  });

  /** Drives along the rails, so that everything has to come and go. */
  function drive(conditions: Conditions, lines: TimetableFile['lines'], seconds: number, watch: (traffic: Traffic, time: number, p: Point) => void = () => {}, seed = 4) {
    town.timetable = lines.length ? new Timetable(file(lines), town) : undefined;
    const way = rails.flatMap((l) => Array.from({ length: Math.floor(l.path.length / 5) }, (_, k) => l.path.beside(k * 5, l.lanes[0])));
    const at = (metres: number) => ({ ...way[Math.min(way.length - 1, Math.floor(metres / 5))], speed: 7, steer: 0, reverse: false });
    const hazards = new Hazards(town, seed, { density: 'normal', hazards: true });
    const traffic = new Traffic(seeded(seed), at(400), 1, 8, town, hazards, conditions);
    for (let t = 0; t < seconds; t += 1 / 20) {
      const car = at(400 + t * 7);
      traffic.update(1 / 20, t, { car, signal: 0 });
      watch(traffic, t, car);
    }
    town.timetable = undefined;
    return traffic;
  }

  it('sends the lines of this hour with their own names, on their own streets, and none after the last departure', () => {
    const lines = [lineOf('tram', '11', rails, 12), lineOf('bus', '36', streets, 6)];
    const names = new Set<string>();
    let [on, all] = [0, 0];
    drive(EVENING, lines, 150, (traffic, time) => {
      if (Math.round(time * 20) % 20) return;
      for (const car of traffic.cars) if (car.service) {
        names.add(`${car.model} ${car.service.name} ${car.service.to}`);
        all++;
        if (car.keepsToLine) on++;
      }
    });
    expect([...names]).toContain('tram 11 Endstelle');
    expect(on / all).toBeGreaterThan(0.95);
    // At half past eleven at night, no line of this timetable runs any more.
    let late = 0;
    drive(NIGHT, lines, 20, (traffic) => (late += traffic.cars.filter((c) => c.model === 'tram').length));
    expect(late).toBe(0);
  });

  it('has more vehicles where more of them run, up to a limit, and keeps two of a line apart', () => {
    const count = (perHour: number) => {
      let [sum, looks, nearest] = [0, 0, Infinity];
      const known = new Set<object>();
      drive(EVENING, [lineOf('tram', '11', rails, perHour)], 90, (traffic, _time, p) => {
        const trams = traffic.cars.filter((c) => c.model === 'tram');
        sum += trams.length;
        looks++;
        for (const c of trams) {
          if (known.has(c)) continue;
          known.add(c);
          for (const o of trams) if (o !== c) nearest = Math.min(nearest, Math.hypot(o.x - c.x, o.z - c.z));
          if (looks > 1) expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeGreaterThan(150);
        }
      });
      return { mean: sum / looks, nearest };
    };
    const [few, many] = [count(4), count(60)];
    expect(few.mean).toBeLessThan(many.mean);
    expect(many.mean).toBeLessThanOrEqual(2);
    expect(many.nearest).toBeGreaterThan(120);
  });

  it('is replaced by the old estimate where nothing is known', () => {
    const trams = (traffic: Traffic) => traffic.cars.filter((c) => c.model === 'tram');
    expect(trams(drive(EVENING, [], 5)).length).toBeGreaterThan(0);
    // The timetable knows workdays only: on a free day, the estimate counts again.
    const free = drive({ ...EVENING, week: 'free' }, [lineOf('tram', '11', rails, 6)], 5);
    expect(trams(free).length).toBeGreaterThan(0);
    for (const tram of trams(free)) expect(tram.service).toBeNull();
  });

  it('gives the same vehicles for the same seed', () => {
    const log = (seed: number) => {
      const list: string[] = [];
      drive(EVENING, [lineOf('tram', '11', rails, 12)], 30, (traffic, time) => void (Math.round(time * 20) % 40 || list.push(traffic.cars.filter((c) => c.service).map((c) => `${c.service!.name} ${c.x.toFixed(1)}`).join())), seed);
      return list;
    };
    expect(log(7)).toEqual(log(7));
  });
});
