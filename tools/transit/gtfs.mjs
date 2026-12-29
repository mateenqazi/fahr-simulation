// Reads the part of a GTFS timetable that belongs to one area. Works offline on a downloaded ZIP file or a folder.
// The national file has tens of millions of lines, so everything runs as a stream and only what belongs to the area stays in memory.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { openZip } from './zip.mjs';

/** Splits one line of a CSV file. Fields may be in quotes and contain commas and doubled quotes. */
export function fieldsOf(line) {
  if (!line.includes('"')) return line.split(',');
  const fields = [];
  for (let k = 0; k <= line.length; k++) {
    let text = '';
    if (line[k] === '"') {
      for (k++; k < line.length; k++) {
        if (line[k] !== '"') text += line[k];
        else if (line[k + 1] === '"') text += line[k++];
        else break;
      }
      for (k++; k < line.length && line[k] !== ','; k++) text += line[k];
    } else for (; k < line.length && line[k] !== ','; k++) text += line[k];
    fields.push(text);
  }
  return fields;
}

/** Calls `use(get)` for each line; `get(name)` is a field of it, '' when it is missing. */
export async function eachRow(stream, use) {
  const text = new TextDecoder('utf-8');
  let [rest, columns, fields] = ['', null, []];
  const get = (name) => fields[columns.get(name)] ?? '';
  const take = (line) => {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!line.trim()) return;
    fields = fieldsOf(line);
    if (columns) use(get);
    else columns = new Map(fields.map((name, k) => [name.replace(/^\uFEFF/, '').trim(), k]));
  };
  for await (const chunk of stream) {
    rest += text.decode(chunk, { stream: true });
    let from = 0;
    // Asked again only behind the last quote, because most chunks have none.
    let quote = -1;
    for (let end; (end = rest.indexOf('\n', from)) >= 0; from = end + 1) {
      if (quote < from) quote = quote === Infinity ? quote : rest.indexOf('"', from);
      if (quote < 0) quote = Infinity;
      if (quote < end) {
        // A line break inside of quotes belongs to the field.
        let isOpen = false;
        let k = quote;
        for (; k < rest.length; k++) {
          if (rest[k] === '"') isOpen = !isOpen;
          else if (rest[k] === '\n' && !isOpen) break;
        }
        if (k === rest.length) break;
        end = k;
        take(rest.slice(from, end).replace(/\r?\n/g, ' '));
      } else take(rest.slice(from, end));
    }
    rest = rest.slice(from);
  }
  rest += text.decode();
  take(rest);
}

function filesOf(path) {
  if (!statSync(path).isDirectory()) {
    const zip = openZip(path);
    return { has: (name) => zip.has(name), stream: (name) => zip.get(name).stream() };
  }
  return { has: (name) => existsSync(join(path, name)), stream: (name) => createReadStream(join(path, name)) };
}

const seconds = (text) => {
  const t = /^\s*(\d{1,3}):([0-5]\d):([0-5]\d)\s*$/.exec(text);
  return t ? t[1] * 3600 + t[2] * 60 + +t[3] : null;
};
const REQUIRED = ['stops.txt', 'routes.txt', 'trips.txt', 'stop_times.txt'];

/**
 * `box` is { south, west, north, east } in degrees. Everything keeps the identifiers of the source. Lines that point to something that
 * is not there are left out and counted in `problems`.
 */
export async function readFeed(path, box) {
  const files = filesOf(path);
  const missing = REQUIRED.filter((name) => !files.has(name));
  if (missing.length) throw Error(`The timetable has no ${missing.join(', ')}`);
  if (!files.has('calendar.txt') && !files.has('calendar_dates.txt')) throw Error('The timetable has no calendar');
  const rows = (name, use) => (files.has(name) ? eachRow(files.stream(name), use) : undefined);
  const problems = {};
  const problem = (kind) => void (problems[kind] = (problems[kind] ?? 0) + 1);

  const stops = new Map();
  const parents = new Map();
  await rows('stops.txt', (get) => {
    const id = get('stop_id');
    const [lat, lon] = [Number(get('stop_lat')), Number(get('stop_lon'))];
    const stop = { id, name: get('stop_name'), lat, lon, parent: get('parent_station'), platform: get('platform_code'), kind: Number(get('location_type') || 0), wheelchair: Number(get('wheelchair_boarding') || 0) };
    // 1 is a station, the area around the real stops; entrances, nodes and boarding areas have no departures either.
    if (stop.kind === 1) return void parents.set(id, stop);
    if (stop.kind > 1) return;
    if (!get('stop_lat').trim() || !get('stop_lon').trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) return problem('stopWithoutPlace');
    if (lat < box.south || lat > box.north || lon < box.west || lon > box.east) return;
    if (stops.has(id)) return problem('stopTwice');
    stops.set(id, stop);
  });
  for (const stop of stops.values()) if (stop.parent && !parents.has(stop.parent)) problem('unknownParent');

  /** Trip → its lines inside of the area */
  const times = new Map();
  const lastOf = new Map();
  await rows('stop_times.txt', (get) => {
    const [trip, stop, order] = [get('trip_id'), get('stop_id'), Number(get('stop_sequence'))];
    if (!(lastOf.get(trip) >= order)) lastOf.set(trip, order);
    if (!stops.has(stop)) return;
    const [arrives, leaves] = [seconds(get('arrival_time')), seconds(get('departure_time'))];
    // Times may be missing between two known ones.
    let list = times.get(trip);
    if (!list) times.set(trip, (list = []));
    list.push({ stop, order, arrives: arrives ?? leaves, leaves: leaves ?? arrives, noPickup: get('pickup_type') === '1' });
  });
  for (const [trip, list] of times) {
    list.sort((a, b) => a.order - b.order);
    // At its last stop, nobody gets on.
    for (const t of list) t.isLast = t.order === lastOf.get(trip);
    fillTimes(list, problem);
  }
  lastOf.clear();

  const trips = new Map();
  await rows('trips.txt', (get) => {
    const id = get('trip_id');
    if (!times.has(id)) return;
    trips.set(id, { id, route: get('route_id'), service: get('service_id'), headsign: get('trip_headsign'), direction: get('direction_id'), shape: get('shape_id') });
  });
  const used = new Set([...trips.values()].map((t) => t.route));
  const routes = new Map();
  await rows('routes.txt', (get) => {
    const id = get('route_id');
    if (used.has(id)) routes.set(id, { id, name: get('route_short_name') || get('route_long_name'), type: Number(get('route_type')), agency: get('agency_id') });
  });
  for (const id of times.keys()) if (!trips.has(id)) {
    problem('unknownTrip');
    times.delete(id);
  }
  for (const [id, trip] of trips) if (!routes.has(trip.route)) {
    problem('unknownRoute');
    trips.delete(id);
    times.delete(id);
  }

  const wanted = new Set([...trips.values()].map((t) => t.service));
  const calendars = new Map();
  await rows('calendar.txt', (get) => {
    const id = get('service_id');
    if (!wanted.has(id)) return;
    calendars.set(id, { days: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map((d) => get(d) === '1'), from: Number(get('start_date')), to: Number(get('end_date')) });
  });
  /** Service → day → does it run on it, whatever the calendar says? */
  const exceptions = new Map();
  await rows('calendar_dates.txt', (get) => {
    const id = get('service_id');
    if (!wanted.has(id)) return;
    let days = exceptions.get(id);
    if (!days) exceptions.set(id, (days = new Map()));
    const [day, runs] = [Number(get('date')), get('exception_type') === '1'];
    if (days.has(day) && days.get(day) !== runs) problem('exceptionTwice');
    // Two lines for the same day that contradict each other: the timetable must not invent a trip.
    days.set(day, runs && days.get(day) !== false);
  });
  for (const [id, trip] of trips) if (!calendars.has(trip.service) && !exceptions.has(trip.service)) {
    problem('unknownService');
    trips.delete(id);
    times.delete(id);
  }

  const frequencies = new Map();
  await rows('frequencies.txt', (get) => {
    const id = get('trip_id');
    if (!trips.has(id)) return;
    const [from, to, every] = [seconds(get('start_time')), seconds(get('end_time')), Number(get('headway_secs'))];
    if (from === null || to === null || !(every > 0)) return problem('brokenFrequency');
    frequencies.set(id, [...(frequencies.get(id) ?? []), { from, to, every }]);
  });
  const lines = new Set([...trips.values()].map((t) => t.shape).filter(Boolean));
  const shapes = new Map();
  if (lines.size) await rows('shapes.txt', (get) => {
    const id = get('shape_id');
    if (!lines.has(id)) return;
    const [lat, lon] = [Number(get('shape_pt_lat')), Number(get('shape_pt_lon'))];
    shapes.set(id, [...(shapes.get(id) ?? []), { lat, lon, order: Number(get('shape_pt_sequence')) }]);
  });
  for (const points of shapes.values()) points.sort((a, b) => a.order - b.order);

  const agencies = new Map();
  await rows('agency.txt', (get) => void agencies.set(get('agency_id'), get('agency_name')));
  let info = null;
  await rows('feed_info.txt', (get) => {
    info ??= { publisher: get('feed_publisher_name'), version: get('feed_version'), from: Number(get('feed_start_date')) || null, to: Number(get('feed_end_date')) || null };
  });
  return { stops, parents, routes, trips, times, calendars, exceptions, frequencies, shapes, agencies, info, problems };
}

/** Some timetables give times only for the larger stops; between them, the vehicle drives evenly. */
function fillTimes(list, problem) {
  for (let k = 0; k < list.length; k++) {
    if (list[k].leaves !== null) continue;
    let next = k;
    while (next < list.length && list[next].leaves === null) next++;
    if (!k || next === list.length) {
      problem('stopWithoutTime');
      continue;
    }
    const [a, b] = [list[k - 1], list[next]];
    list[k].arrives = list[k].leaves = Math.round(a.leaves + (b.arrives - a.leaves) / (next - k + 1));
  }
}
