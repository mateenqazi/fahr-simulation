// Makes the timetable of the simulator from a downloaded GTFS file. It works offline and never asks a server:
//   node --max-old-space-size=6000 tools/transit/import.mjs feed.zip source.json public/maps/frankfurt/observations/transit.json docs/inventory/transit-lines.json
// source.json says where the file comes from: { "publisher", "url", "licence", "attribution", "retrieved" }
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs';
import { place } from '../coordinates.mjs';
import { countDepartures, inWindow } from './departures.mjs';
import { readFeed } from './gtfs.mjs';
import { withTown } from './town.mjs';

/** The area of the street map */
const BOX = { south: 50.01, west: 8.46, north: 50.23, east: 8.81 };
/** Ways of a line that have fewer trips than this part of all its trips are left out: trips to a depot, single school trips. */
const LEAST = 0.06;
/** A direction with fewer departures than this in a week is no line that anybody would meet. */
const RARE = 5;

const [, , feedPath, sourcePath, to, reportPath] = process.argv;
if (!feedPath || !sourcePath || !to) throw Error('Usage: import.mjs feed.zip source.json transit.json [report.json]');
const about = JSON.parse(readFileSync(sourcePath, 'utf8'));
for (const key of ['publisher', 'url', 'licence', 'attribution', 'retrieved']) if (!about[key]) throw Error(`source.json has no ${key}`);

const hashOf = async (path) => {
  const hash = createHash('sha256');
  if (statSync(path).isDirectory()) return '';
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};
const [feed, sha256] = await Promise.all([readFeed(feedPath, BOX), hashOf(feedPath)]);
console.log(feed.stops.size, 'stops,', feed.routes.size, 'routes,', feed.trips.size, 'trips in the area; problems', feed.problems);

await withTown(async (town, load) => {
  const calendar = await load('core/transit/calendar.ts');
  const { matchLine } = await load('core/transit/match.ts');
  const { packHours, Timetable } = await load('core/transit/timetable.ts');
  const { SERVICES } = calendar;
  const counted = countDepartures(feed, calendar);
  const spot = new Map([...feed.stops.values()].map((s) => [s.id, { id: s.id, name: s.name, ...place(s) }]));
  const inside = (p) => town.network.roadsNear(p, 60).size > 0;

  const lines = [], report = [];
  /** Stop → how the map can serve it */
  const states = new Map();
  const rank = ['matched', 'inaccessible', 'disconnected', 'unmatched'];
  const mark = (id, state, line) => {
    const known = states.get(id);
    if (!known) states.set(id, { state, lines: new Set([line]) });
    else {
      known.lines.add(line);
      if (rank.indexOf(state) < rank.indexOf(known.state)) known.state = state;
    }
  };
  for (const line of counted.lines) {
    const title = `${line.kind} ${line.name}`;
    const trips = line.patterns.reduce((sum, p) => sum + p.trips, 0);
    if (trips < RARE) { report.push({ line: title, to: line.to, result: 'rare', trips }); continue; }
    // One way for each direction that is used often. Its hours are its share of all departures.
    const known = [];
    for (const pattern of line.patterns) {
      if (pattern.trips < trips * LEAST) continue;
      const stops = pattern.stops.map((id) => spot.get(id)).filter(inside);
      if (stops.length < 2) continue;
      const { pieces, problems } = matchLine(town, line.kind, stops);
      const good = pieces.filter((p) => p.stops.length >= 2);
      for (const stop of stops) mark(stop.id, 'unmatched', title);
      for (const { stop, kind } of problems) if (kind === 'disconnected') mark(stops[stop].id, 'disconnected', title);
      report.push({ line: title, to: line.to, trips: pattern.trips, stops: stops.length, matched: good.reduce((sum, p) => sum + p.stops.length, 0), pieces: good.length, kilometres: Math.round(good.reduce((sum, p) => sum + p.links.reduce((s, l) => s + l.path.length, 0), 0) / 100) / 10, ...(problems.length && { problems: problems.map(({ stop, kind }) => `${kind}: ${stops[stop].name}`) }) });
      const share = pattern.trips / line.patterns.filter((p) => p.trips >= trips * LEAST).reduce((sum, p) => sum + p.trips, 0);
      for (const piece of good) {
        const ids = piece.links.map((l) => l.id);
        const key = ids.join();
        // The busiest of its stops: in the middle of the line, no trip is missing.
        const most = (service) => {
          return Array.from({ length: 30 }, (_, h) => Math.max(0, ...piece.stops.map((s) => line.stops.get(stops[s.stop].id)?.[service]?.[h] ?? 0)));
        };
        const hours = {};
        for (const service of SERVICES) {
          const packed = packHours(most(service).map((n) => Math.round(n * share * 100) / 100));
          if (packed) hours[service] = packed;
        }
        const same = known.find((k) => k.key === key);
        // Two ways that differ only outside of the map are the same one here.
        if (same) {
          for (const service of SERVICES) if (hours[service]) {
            const sum = Array(30).fill(0);
            for (const list of [same.line.hours[service], hours[service]]) list?.slice(1).forEach((n, k) => (sum[list[0] + k] += n));
            same.line.hours[service] = packHours(sum.map((n) => Math.round(n * 100) / 100));
          }
          continue;
        }
        const made = { kind: line.kind, name: line.name, to: line.to, routes: line.routes, links: ids, stops: piece.stops.map((s) => [stops[s.stop].id, stops[s.stop].name, s.at, Math.round(s.along)]), hours };
        known.push({ key, line: made });
        lines.push(made);
      }
    }
  }

  const file = {
    source: { ...about, sha256, from: counted.days[0], to: counted.days.at(-1) }, roads: town.network.roads.length, days: counted.daysIn, lines,
  };
  // Which stops really have a place for a vehicle in the simulator?
  const table = new Timetable(file, town);
  if (table.lines.length !== lines.length) throw Error('The simulator refuses some lines');
  for (const line of table.lines) for (const stop of line.stops) {
    const has = table.placesOf(line, stop.link).some((s) => Math.abs(s + stop.link.from.reach - stop.along) < 40);
    mark(stop.id, has ? 'matched' : 'inaccessible', `${line.kind} ${line.name}`);
  }
  writeFileSync(to, JSON.stringify(file) + '\n');

  // Two platforms of the feed at the same place would be counted twice by a careless reader; here they are only listed.
  const twins = [];
  const list = [...states.keys()].map((id) => spot.get(id));
  for (const [k, a] of list.entries()) for (const b of list.slice(k + 1)) if (a.name === b.name && Math.hypot(a.x - b.x, a.z - b.z) < 4) twins.push([a.id, b.id, a.name]);
  const sum = (state, kind) => [...states.values()].filter((s) => s.state === state && [...s.lines].some((l) => l.startsWith(kind))).length;
  const WINDOWS = { '07:30 school day': [['school', 7]], '12:00 school day': [['school', 12]], '17:30 school day': [['school', 17]], '23:30 school day': [['school', 23]], '12:00 Sunday': [['sunday', 12]], '02:30 Sunday night': [['sunday', 2], ['saturday', 26]] };
  const summary = {
    source: file.source, days: counted.daysIn, stopsInArea: feed.stops.size, linesOffTheStreet: counted.left, problemsInFeed: feed.problems, shapes: feed.shapes.size,
    lines: { bus: new Set(lines.filter((l) => l.kind === 'bus').map((l) => l.name)).size, tram: new Set(lines.filter((l) => l.kind === 'tram').map((l) => l.name)).size, ways: lines.length },
    stops: Object.fromEntries(['bus', 'tram'].map((kind) => [kind, Object.fromEntries(rank.map((state) => [state, sum(state, kind)]))])), duplicatePlatforms: twins.length,
    departuresPerHour: Object.fromEntries(Object.entries(WINDOWS).map(([name, parts]) => [name, Object.fromEntries(['bus', 'tram'].map((kind) => [kind, Math.round(counted.lines.filter((l) => l.kind === kind).reduce((all, l) => all + [...l.stops.values()].reduce((s, h) => s + inWindow(h, { parts: parts.map(([service, hour]) => ({ service, hour })) }), 0), 0))]))])),
  };
  console.log(JSON.stringify(summary, null, 1));
  if (reportPath) writeFileSync(reportPath, JSON.stringify({ note: 'Made by tools/transit/import.mjs. Streets and stops of a line are our own estimate from the places of its stops.', ...summary, ways: report, stopsNotServed: [...states].filter(([, s]) => s.state !== 'matched').map(([id, s]) => ({ id, name: spot.get(id).name, x: Math.round(spot.get(id).x), z: Math.round(spot.get(id).z), state: s.state, lines: [...s.lines].sort() })), duplicatePlatforms: twins }, null, 1).replace(/\n {3,}/g, ' ').replace(/ ([\]}])/g, '$1') + '\n');
});
