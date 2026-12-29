import type { Conditions, Daytime } from '../conditions';

/** Timetables of public transport follow the clock and the calendar of Frankfurt, wherever the player sits. */
export const ZONE = 'Europe/Berlin';

/** A date without a time, as GTFS writes it: 20261231 */
export type Day = number;

/** The kinds of days for which a timetable differs: Monday to Friday with and without school, Saturday, and Sunday with public holidays */
export const SERVICES = ['school', 'noSchool', 'saturday', 'sunday'] as const;
export type Service = (typeof SERVICES)[number];

const DAY = 86_400_000;
const utcOf = (day: Day) => Date.UTC(Math.floor(day / 10000), (Math.floor(day / 100) % 100) - 1, day % 100);
const dayOf = (utc: number): Day => {
  const d = new Date(utc);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
};
export const addDays = (day: Day, count: number): Day => dayOf(utcOf(day) + count * DAY);
/** 0 is Sunday, as in JavaScript */
export const weekdayOf = (day: Day) => new Date(utcOf(day)).getUTCDay();

/** Easter Sunday in the Gregorian calendar (the method of Meeus, Jones and Butcher) */
export function easter(year: number): Day {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return year * 10000 + Math.floor(n / 31) * 100 + (n % 31) + 1;
}

/** Days from Easter Sunday: Good Friday, Easter Monday, Ascension Day, Whit Monday, Corpus Christi */
const MOVING = [-2, 1, 39, 50, 60];
const FIXED = [101, 501, 1003, 1225, 1226];
/** The public holidays of Hesse, section 1 of the Hessian law on public holidays */
export function isHoliday(day: Day) {
  const year = Math.floor(day / 10000);
  return FIXED.includes(day % 10000) || MOVING.some((n) => addDays(easter(year), n) === day);
}

/**
 * School holidays in Hesse, first and last day. Source: Hessian Ministry of Culture, kultus.hessen.de, school year 2026/2027, read on
 * 29 December 2026. The four movable days of each school are not in it.
 */
const SCHOOL_YEAR = { from: 20260810, to: 20270806 };
const SCHOOL_HOLIDAYS: readonly (readonly [Day, Day])[] = [[20261005, 20261017], [20261223, 20270112], [20270322, 20270402], [20270628, 20270806]];
/** Outside this school year, nobody has told the program when there is school. */
export const knowsSchool = (day: Day) => day >= SCHOOL_YEAR.from && day <= SCHOOL_YEAR.to;

export function serviceOf(day: Day): Service {
  const weekday = weekdayOf(day);
  if (weekday === 0 || isHoliday(day)) return 'sunday';
  if (weekday === 6) return 'saturday';
  return SCHOOL_HOLIDAYS.some(([from, to]) => day >= from && day <= to) ? 'noSchool' : 'school';
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** The date and the seconds since midnight on the clocks of Frankfurt */
export function inBerlin(time: number): { day: Day; seconds: number } {
  const part = Object.fromEntries(clock.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  return { day: part.year * 10000 + part.month * 100 + part.day, seconds: part.hour * 3600 + part.minute * 60 + part.second };
}

/** Milliseconds by which the clocks of Frankfurt are ahead of UTC at a moment */
function ahead(time: number) {
  const { day, seconds } = inBerlin(time);
  return utcOf(day) + seconds * 1000 - Math.floor(time / 1000) * 1000;
}

/**
 * The moment that a GTFS time means. It counts from noon minus twelve hours, not from midnight: on the two days on which
 * the clocks change, these differ by an hour. Times after 24:00 belong to the night that follows the day of service.
 */
export function momentOf(day: Day, seconds: number) {
  const noon = utcOf(day) + DAY / 2;
  return noon - ahead(noon - 3600_000) - DAY / 2 + seconds * 1000;
}

/** "25:10:00" is ten past one in the night after the day of service. Null for anything that is no time. */
export function secondsOf(text: string): number | null {
  const found = /^\s*(\d{1,3}):([0-5]\d):([0-5]\d)\s*$/.exec(text);
  return found ? Number(found[1]) * 3600 + Number(found[2]) * 60 + Number(found[3]) : null;
}

/** One hour in the timetable. The night after a day of service belongs to it: 25 is one o'clock on the next morning. */
export interface Window {
  /** The kinds of service that run in it, with their hour: after midnight, also the last vehicles of the day before */
  parts: readonly { service: Service; hour: number }[];
  /** What the player is told */
  label: string;
  /** False when a date and a time are known, true when the settings only say "a workday in the morning" */
  isAssumed: boolean;
}

const NAMES: Record<Service, string> = { school: 'Monday to Friday, school day', noSchool: 'Monday to Friday, school holidays', saturday: 'Saturday', sunday: 'Sunday or public holiday' };
const two = (n: number) => String(n).padStart(2, '0');
/** From this hour of the day on, the vehicles of the day before have gone. */
const LAST_OF_NIGHT = 6;

/** The clock time that the program takes for each part of the day, in minutes since midnight */
export const TYPICAL: Record<Daytime, number> = { morning: 7 * 60 + 30, noon: 12 * 60, day: 15 * 60, evening: 17 * 60 + 30, night: 23 * 60 + 30 };

function windowAt(service: Service, before: Service, minutes: number, isAssumed: boolean): Window {
  const hour = Math.floor(minutes / 60);
  const parts = [{ service, hour }, ...(hour < LAST_OF_NIGHT ? [{ service: before, hour: hour + 24 }] : [])];
  return { parts, label: `${NAMES[service]}, ${two(hour)}:00 to ${two(hour)}:59`, isAssumed };
}

/** The hour of the timetable at a real moment */
export function windowOf(time: number): Window {
  const { day, seconds } = inBerlin(time);
  return windowAt(serviceOf(day), serviceOf(addDays(day, -1)), seconds / 60, false);
}

/** The hour of the timetable that belongs to the settings of a drive. A free day is taken for a Saturday, because the shops are open then. */
export function windowFor({ solarTime, week, daytime }: Conditions): Window {
  if (solarTime !== undefined) return windowOf(solarTime);
  const service = week === 'free' ? 'saturday' : 'school';
  return windowAt(service, service === 'saturday' ? 'school' : service, TYPICAL[daytime], true);
}
