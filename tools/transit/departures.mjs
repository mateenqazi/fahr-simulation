// Counts how often something leaves from each stop, by line, direction, kind of day and hour.

/** Buses and trams on the street. Extended types: 700 to 799 are buses, 900 to 999 trams; trains and the U-Bahn have their own tracks. */
export function kindOf(type) {
  if (type === 3 || (type >= 700 && type < 800)) return 'bus';
  if (type === 0 || (type >= 900 && type < 1000)) return 'tram';
  return null;
}

/** The night after a day of service belongs to it, up to 06:00. */
export const HOURS = 30;

/** All days on which the timetable is valid. Without a feed_info.txt, its calendars say it. */
export function daysOf(feed, addDays) {
  let [from, to] = [feed.info?.from ?? Infinity, feed.info?.to ?? -Infinity];
  if (!feed.info?.from || !feed.info?.to) {
    for (const c of feed.calendars.values()) [from, to] = [Math.min(from, c.from), Math.max(to, c.to)];
    for (const days of feed.exceptions.values()) for (const [day, runs] of days) if (runs) [from, to] = [Math.min(from, day), Math.max(to, day)];
  }
  const days = [];
  for (let day = from; day <= to && days.length < 800; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Does this service run on this day? An exception counts more than the weekday. */
export function runsOn(feed, service, day, weekdayOf) {
  const exception = feed.exceptions.get(service)?.get(day);
  if (exception !== undefined) return exception;
  const c = feed.calendars.get(service);
  return !!c && day >= c.from && day <= c.to && c.days[weekdayOf(day)];
}

const clean = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * `calendar` has the functions of src/core/transit/calendar.ts. For each line and direction, the result has its stops one after the other,
 * and for each stop the mean number of departures in each hour for each kind of day.
 *
 * Nothing counts twice: the same departure in two parts of the timetable is one, a trip with a frequency counts only through it, and
 * a station has no departures besides those of its platforms.
 */
export function countDepartures(feed, { addDays, weekdayOf, serviceOf, SERVICES }) {
  const days = daysOf(feed, addDays);
  // One bit for each day: the days of the same departure in several trips are put together.
  const bit = days.map((_, k) => 1n << BigInt(k));
  const ofKind = Object.fromEntries(SERVICES.map((kind) => [kind, days.reduce((sum, day, k) => (serviceOf(day) === kind ? sum | bit[k] : sum), 0n)]));
  const count = (mask) => {
    let n = 0;
    for (; mask; mask &= mask - 1n) n++;
    return n;
  };
  const daysIn = Object.fromEntries(SERVICES.map((kind) => [kind, count(ofKind[kind])]));
  const masks = new Map();
  const maskOf = (service) => {
    let mask = masks.get(service);
    if (mask === undefined) masks.set(service, (mask = days.reduce((sum, day, k) => (runsOn(feed, service, day, weekdayOf) ? sum | bit[k] : sum), 0n)));
    return mask;
  };

  const lines = new Map();
  const left = { otherKinds: 0, notRunning: 0 };
  for (const [id, trip] of feed.trips) {
    const route = feed.routes.get(trip.route);
    const kind = kindOf(route.type);
    const mask = maskOf(trip.service);
    const list = feed.times.get(id);
    if (!kind) { left.otherKinds++; continue; }
    if (!mask) { left.notRunning++; continue; }
    const to = clean(trip.headsign) || clean(feed.stops.get(list.at(-1).stop).name);
    const name = clean(route.name);
    const key = `${kind}|${name}|${to}`;
    let line = lines.get(key);
    if (!line) lines.set(key, (line = { kind, name, to, routes: new Set(), agencies: new Set(), leaves: new Map(), patterns: new Map() }));
    line.routes.add(route.id);
    line.agencies.add(feed.agencies.get(route.agency) ?? '');
    const start = list.find((t) => t.leaves !== null)?.leaves;
    if (start === undefined) continue;
    // The times of a trip with a frequency are only an example.
    const shifts = feed.frequencies.get(id)?.flatMap(({ from, to: end, every }) => Array.from({ length: Math.ceil((end - from) / every) }, (_, k) => from + k * every - start)) ?? [0];
    const pattern = list.map((t) => t.stop).join('>');
    const uses = line.patterns.get(pattern) ?? { stops: list.map((t) => t.stop), shape: trip.shape, leaves: new Map() };
    line.patterns.set(pattern, uses);
    for (const shift of shifts) {
      uses.leaves.set(start + shift, (uses.leaves.get(start + shift) ?? 0n) | mask);
      for (const t of list) {
        if (t.leaves === null || t.isLast || t.noPickup) continue;
        let at = line.leaves.get(t.stop);
        if (!at) line.leaves.set(t.stop, (at = new Map()));
        const time = t.leaves + shift;
        at.set(time, (at.get(time) ?? 0n) | mask);
      }
    }
  }

  const hourly = (leaves) => Object.fromEntries(SERVICES.map((kind) => {
    const hours = Array(HOURS).fill(0);
    if (daysIn[kind]) for (const [time, mask] of leaves) {
      const hour = Math.floor(time / 3600);
      if (hour >= 0 && hour < HOURS) hours[hour] += count(mask & ofKind[kind]) / daysIn[kind];
    }
    return [kind, hours.map((n) => Math.round(n * 100) / 100)];
  }));
  return {
    days, daysIn, left,
    lines: [...lines.values()].map(({ leaves, patterns, routes, agencies, ...line }) => ({
      ...line, routes: [...routes].sort(), agencies: [...agencies].filter(Boolean).sort(),
      stops: new Map([...leaves].map(([stop, at]) => [stop, hourly(at)])),
      // The ways that this direction takes, the usual one first
      patterns: [...patterns.values()].map(({ stops, shape, leaves: at }) => ({ stops, shape, trips: [...at.values()].reduce((sum, mask) => sum + count(mask), 0) })).sort((a, b) => b.trips - a.trips || a.stops.length - b.stops.length),
    })).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'de', { numeric: true }) || a.to.localeCompare(b.to, 'de')),
  };
}

/** Departures in one window of the timetable, for example 23:30 on a Saturday, or 01:10 with the last trips of the day before */
export const inWindow = (hours, { parts }) => parts.reduce((sum, { service, hour }) => sum + (hours[service]?.[hour] ?? 0), 0);
