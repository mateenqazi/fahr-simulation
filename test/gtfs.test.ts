import { beforeAll, describe, expect, it } from 'vitest';
import * as calendar from '../src/core/transit/calendar';
import { countDepartures, inWindow, kindOf } from '../tools/transit/departures.mjs';
import { fieldsOf, readFeed, type Feed } from '../tools/transit/gtfs.mjs';

const BOX = { south: 50, west: 8.5, north: 50.3, east: 8.8 };
const FOLDER = 'test/fixtures/gtfs';
let feed: Feed;
beforeAll(async () => void (feed = await readFeed(FOLDER, BOX)));

describe('the reader for GTFS timetables', () => {
  it('splits lines with quotes, commas and empty fields', () => {
    expect(fieldsOf('a,,"b, c","say ""hi""",')).toEqual(['a', '', 'b, c', 'say "hi"', '']);
  });

  it('reads the same from a folder and from a ZIP archive', async () => {
    expect(await readFeed(`${FOLDER}/feed.zip`, BOX)).toEqual(feed);
  });

  it('keeps the platforms of the area apart from stations and entrances', () => {
    expect([...feed.stops.keys()]).toEqual(['s1a', 's1b', 's2', 's3']);
    expect([...feed.parents.keys()]).toEqual(['S1']);
    expect(feed.stops.get('s1a')).toMatchObject({ name: 'Markt "Mitte", Nord', parent: 'S1', platform: '1', wheelchair: 1 });
    expect(feed.agencies.get('B')).toBe('Zweiter, Betrieb');
    expect(feed.info).toEqual({ publisher: 'Test', version: 'v1', from: 20270111, to: 20270124 });
  });

  it('leaves out and counts what points to nothing', () => {
    expect([...feed.trips.keys()]).not.toEqual(expect.arrayContaining(['lost']));
    expect(feed.problems).toEqual({ stopWithoutPlace: 1, unknownParent: 1, unknownTrip: 1, unknownRoute: 1, unknownService: 1, exceptionTwice: 1, brokenFrequency: 1 });
  });

  it('fills in times between two known stops and sorts the points of a shape', () => {
    expect(feed.times.get('t1')!.map((t) => t.leaves)).toEqual([27000, 27300, 27600]);
    expect(feed.shapes.get('sh')!.map((p) => p.order)).toEqual([1, 2]);
    expect(feed.shapes.has('other')).toBe(false);
  });

  it('refuses a file that is no timetable', async () => {
    await expect(readFeed('test/fixtures', BOX)).rejects.toThrow('has no stops.txt');
    await expect(readFeed('package.json', BOX)).rejects.toThrow('no ZIP archive');
  });
});

describe('the departures of a timetable', () => {
  const count = () => countDepartures(feed, calendar);
  const at = (line: string, to: string, stop: string, time: number) => {
    const found = count().lines.find((l) => l.name === line && l.to === to)!;
    return inWindow(found.stops.get(stop) ?? ({} as never), calendar.windowOf(time));
  };
  const berlin = (text: string) => Date.parse(`${text}+01:00`);

  it('takes only buses and trams that share the street with cars', () => {
    expect([0, 900, 3, 700, 715].map(kindOf)).toEqual(['tram', 'tram', 'bus', 'bus', 'bus']);
    expect([1, 2, 4, 109, 402].map(kindOf)).toEqual([null, null, null, null, null]);
    expect(count().lines.map((l) => `${l.kind} ${l.name} ${l.to}`)).toEqual(['bus 36 Markt "Mitte", Nord', 'bus N1 Endstelle', 'tram 11 Anderswo', 'tram 11 Endstelle']);
    expect(count().left).toEqual({ otherKinds: 1, notRunning: 0 });
  });

  it('knows how many days of each kind it is a mean of', () => {
    // 11 to 24 January 2027: school begins on the 13th.
    expect(count().daysIn).toEqual({ school: 8, noSchool: 2, saturday: 2, sunday: 2 });
  });

  it('counts a departure once that two parts of the timetable contain', () => {
    // 07:30 on seven of eight days, as there is none on the 15th, and 07:45 only on school days
    expect(at('11', 'Endstelle', 's1a', berlin('2027-01-18T07:30'))).toBeCloseTo(7 / 8 + 1, 2);
    expect(at('11', 'Endstelle', 's1a', berlin('2027-01-11T07:30'))).toBe(1);
    expect(count().lines.find((l) => l.to === 'Endstelle' && l.name === '11')!.routes).toEqual(['r11', 'r11x']);
  });

  it('expands a trip with a frequency and forgets its example', () => {
    // Six in the hour from 17:00, on seven of eight school days
    expect(at('11', 'Endstelle', 's1a', berlin('2027-01-18T17:30'))).toBeCloseTo((6 * 7) / 8, 2);
    expect(at('11', 'Endstelle', 's1a', berlin('2027-01-18T06:00'))).toBe(0);
  });

  it('counts no departure at the last stop, and none where nobody may get on', () => {
    expect(at('11', 'Endstelle', 's3', berlin('2027-01-18T07:30'))).toBe(0);
    // At the second stop, the trip at 07:51 only lets people out. Means are rounded: 7 of 8 days are 0.88.
    expect(at('11', 'Endstelle', 's2', berlin('2027-01-18T07:30'))).toBe(0.88);
    // The last stop inside of the area is not the last one of the trip.
    expect(at('11', 'Anderswo', 's1a', berlin('2027-01-18T09:00'))).toBe(0.88);
  });

  it('follows exceptions: a Sunday with the trips of a workday, and one day alone', () => {
    expect(at('11', 'Endstelle', 's1a', berlin('2027-01-17T07:30'))).toBe(0.5);
    // Added and taken away on the 19th, so only the 18th is left.
    expect(at('11', 'Endstelle', 's1a', berlin('2027-01-20T23:30'))).toBe(0.13);
  });

  it('gives the night to the day before, and noon on a Saturday to the bus', () => {
    expect(at('N1', 'Endstelle', 's1a', berlin('2027-01-17T01:10'))).toBe(1);
    expect(at('N1', 'Endstelle', 's1a', berlin('2027-01-16T01:10'))).toBe(0);
    expect(at('36', 'Markt "Mitte", Nord', 's3', berlin('2027-01-16T12:00'))).toBe(1);
    expect(at('36', 'Markt "Mitte", Nord', 's3', berlin('2027-01-17T12:00'))).toBe(0);
  });

  it('keeps the usual way of each direction', () => {
    expect(count().lines.find((l) => l.name === '11' && l.to === 'Endstelle')!.patterns.map((p) => p.stops.join())).toEqual(['s1a,s2,s3', 's1a,s3']);
  });
});
