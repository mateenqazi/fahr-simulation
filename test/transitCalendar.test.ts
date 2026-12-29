import { describe, expect, it } from 'vitest';
import { addDays, easter, inBerlin, isHoliday, momentOf, secondsOf, serviceOf, windowFor, windowOf } from '../src/core/transit/calendar';

const utc = (text: string) => Date.parse(text);

describe('the calendar of public transport in Frankfurt', () => {
  it('knows the public holidays of Hesse, also those that move with Easter', () => {
    expect([2024, 2025, 2026, 2027, 2038].map(easter)).toEqual([20240331, 20250420, 20260405, 20270328, 20380425]);
    for (const day of [20270101, 20270326, 20270329, 20270501, 20270506, 20270517, 20270527, 20271003, 20261225, 20261226]) expect(isHoliday(day), String(day)).toBe(true);
    // Epiphany, Reformation Day and All Saints' Day are working days in Hesse; so are Christmas Eve and New Year's Eve.
    for (const day of [20270106, 20271031, 20271101, 20261224, 20261231]) expect(isHoliday(day), String(day)).toBe(false);
  });

  it('separates school days, school holidays, Saturdays and Sundays', () => {
    expect(serviceOf(20261222)).toBe('school');
    expect(serviceOf(20261223)).toBe('noSchool');
    expect(serviceOf(20270112)).toBe('noSchool');
    expect(serviceOf(20270113)).toBe('school');
    expect(serviceOf(20270116)).toBe('saturday');
    expect(serviceOf(20270117)).toBe('sunday');
    // A Friday that is a public holiday
    expect(serviceOf(20270101)).toBe('sunday');
    // A public holiday on a Saturday
    expect(serviceOf(20261226)).toBe('sunday');
  });

  it('crosses months, years and leap days', () => {
    expect(addDays(20261231, 1)).toBe(20270101);
    expect(addDays(20270101, -1)).toBe(20261231);
    expect(addDays(20280228, 1)).toBe(20280229);
  });

  it('reads the clock of Frankfurt in winter, in summer and around midnight', () => {
    expect(inBerlin(utc('2026-12-31T23:30:00Z'))).toEqual({ day: 20270101, seconds: 1800 });
    expect(inBerlin(utc('2027-07-01T22:00:00Z'))).toEqual({ day: 20270702, seconds: 0 });
  });

  it('counts GTFS times from noon minus twelve hours when the clocks change', () => {
    const at = (day: number, time: string) => new Date(momentOf(day, secondsOf(time)!)).toISOString();
    expect(at(20270115, '07:30:00')).toBe('2027-01-15T06:30:00.000Z');
    expect(at(20270115, '25:10:00')).toBe('2027-01-16T00:10:00.000Z');
    // 28 March 2027: the clocks jump from two to three. A trip at 07:30 still leaves when the clocks show 07:30.
    expect(at(20270328, '07:30:00')).toBe('2027-03-28T05:30:00.000Z');
    expect(inBerlin(momentOf(20270328, secondsOf('07:30:00')!)).seconds).toBe(7.5 * 3600);
    // The night before belongs to the service of Saturday: 27:30 is half past four in summer time.
    expect(inBerlin(momentOf(20270327, secondsOf('27:30:00')!))).toEqual({ day: 20270328, seconds: 4.5 * 3600 });
    // 31 October 2027: one hour comes twice.
    expect(inBerlin(momentOf(20271031, secondsOf('07:30:00')!)).seconds).toBe(7.5 * 3600);
    expect(inBerlin(momentOf(20271030, secondsOf('27:30:00')!))).toEqual({ day: 20271031, seconds: 2.5 * 3600 });
  });

  it('refuses what is no time', () => {
    expect(['', '7:30', '07:61:00', 'soon', '-1:00:00'].map(secondsOf)).toEqual([null, null, null, null, null]);
    expect(secondsOf(' 7:05:09')).toBe(25509);
  });

  it('adds the last vehicles of the day before after midnight', () => {
    // Saturday night, half past one on Sunday
    expect(windowOf(utc('2027-01-17T00:30:00Z')).parts).toEqual([{ service: 'sunday', hour: 1 }, { service: 'saturday', hour: 25 }]);
    expect(windowOf(utc('2027-01-17T11:30:00Z')).parts).toEqual([{ service: 'sunday', hour: 12 }]);
    // New Year's Day follows a day in the school holidays.
    expect(windowOf(utc('2027-01-01T01:00:00Z')).parts).toEqual([{ service: 'sunday', hour: 2 }, { service: 'noSchool', hour: 26 }]);
  });

  it('says which hour it assumes when the settings only name a part of the day', () => {
    const morning = windowFor({ daytime: 'morning', weather: 'clear', week: 'workday' });
    expect(morning).toEqual({ parts: [{ service: 'school', hour: 7 }], label: 'Monday to Friday, school day, 07:00 to 07:59', isAssumed: true });
    expect((['noon', 'evening', 'night'] as const).map((daytime) => windowFor({ daytime, weather: 'clear' }).parts[0].hour)).toEqual([12, 17, 23]);
    expect(windowFor({ daytime: 'noon', weather: 'clear', week: 'free' }).label).toContain('Saturday');
    expect(windowFor({ daytime: 'noon', weather: 'clear', solarTime: utc('2027-01-17T11:30:00Z') })).toMatchObject({ isAssumed: false, label: 'Sunday or public holiday, 12:00 to 12:59' });
  });
});
