// Writes down which stops of the map the simulated trams and buses can serve, and why not the others:
//   node tools/transit/audit.mjs docs/inventory/transit-stops.json
import { readFileSync, writeFileSync } from 'node:fs';
import { withTown } from './town.mjs';

const [, , to] = process.argv;
const round = (n) => Math.round(n * 10) / 10;
const count = (list, of) => Object.fromEntries([...Map.groupBy(list, of)].map(([key, items]) => [key, items.length]).sort(([a], [b]) => (a < b ? -1 : 1)));

await withTown(async (town, load) => {
  const { tramLinks, tramStop, skippedTramStop, tramExit, busStopsOn, busPlacesOn, FREE_AT_STOP } = await load('core/hazards/tram.ts');
  const { runsBeside, lengthOf } = await load('core/pedestrians/pavement.ts');
  const { cycleBand } = await load('core/town/index.ts');
  const { sizeOfModel } = await load('core/car/index.ts');
  const life = JSON.parse(readFileSync('public/maps/frankfurt/life.json', 'utf8'));
  const [bus, tram] = ['bus', 'tram'].map((m) => sizeOfModel(m).length);

  const runs = new Map();
  /** Is there a pavement on the right side that reaches the doors? Needs the houses around. */
  const walk = async (link, along, long) => {
    let list = runs.get(link);
    if (!list) {
      await town.loadAround(link.path.pose(link.path.length / 2), link.path.length / 2 + 60);
      runs.set(link, (list = runsBeside(town, link, () => [])));
    }
    const p = link.path.pose(along);
    const near = list.filter((r) => r.points.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < link.road.half + 4 + long / 4));
    return near.length ? Math.round(Math.max(...near.map(lengthOf))) : 0;
  };
  /** The narrowest bend below the vehicle, or null on a straight road */
  const bend = (link, along, long) => {
    const radii = link.path.bends.filter((b) => Math.abs(b.at - along) < long / 2).map((b) => b.radius);
    return radii.length ? Math.round(Math.min(...radii)) : null;
  };
  const describe = async (link, along, name, long, more) => {
    const { x, z } = link.path.pose(along);
    const band = cycleBand(link);
    return { road: link.road.id, link: link.id, street: link.road.name, name, x: round(x), z: round(z), along: round(along), lanes: link.lanes.length, pavement: await walk(link, along, long), bend: bend(link, along, long), ...(band && { cycle: band.isTrack ? 'track' : 'lane' }), ...more };
  };

  const lines = [...tramLinks(town)];
  const trams = [], skippedTrams = [];
  for (const link of lines) {
    const [stop, skipped] = [tramStop(link), skippedTramStop(link)];
    if (stop) trams.push(await describe(link, stop.along, stop.name, tram, stop.side));
    if (skipped) skippedTrams.push({ link: link.id, street: link.road.name, name: skipped.name, why: skipped.why });
  }
  const names = new Set(trams.map((s) => s.name));

  const buses = [];
  const taken = new Set();
  const onRoads = new Map();
  for (const link of town.network.links) {
    if (link.closed) continue;
    const places = busPlacesOn(town, link, bus) ?? [];
    for (const s of places) buses.push(await describe(link, s + link.from.reach, '', bus, { boarding: 'pavement' }));
    for (const along of busStopsOn(town, link) ?? []) {
      const pole = [...town.life.stops.near(link.path.pose(along), 25)].map((p) => ({ p, ...link.path.project(p) })).filter((o) => Math.abs(o.along - along) < 0.01)[0].p;
      taken.add(pole);
      const metres = along - link.from.reach - bus / 2 + 1;
      const isServed = places.some((s) => Math.abs(s - metres) < 10);
      const long = link.path.length - link.from.reach - link.to.reach;
      if (isServed) buses.find((b) => b.link === link.id && !b.name && Math.abs(b.along - link.from.reach - metres) < 10 && (b.name = pole.name || '(no name)'));
      onRoads.set(pole, isServed ? 'served' : long < FREE_AT_STOP.road ? 'roadTooShort' : metres < FREE_AT_STOP.start - 9 || metres > long - FREE_AT_STOP.end + 9 ? 'tooCloseToJunction' : 'crossingInTheWay');
    }
  }
  const poles = life.stops.map(([x, z, name, flags]) => ({ x: x / 10, z: z / 10, name, isTram: !!(flags & 4) }));
  const unmatched = poles.filter((p) => ![...taken].some((t) => t.x === p.x && t.z === p.z)).map((p) => {
    const { road, right, far } = town.network.locate(p);
    return { ...p, street: road.name, why: far > road.half + 9 ? 'noRoadBeside' : road.closed || road.links[right > 0 ? 0 : 1].closed ? 'closedRoad' : 'middleOfRoad' };
  });
  const report = {
    date: life.date,
    note: 'Made by tools/transit/audit.mjs from OpenStreetMap data (ODbL) and the simplified roads. Boarding sides are derived from the map and were not checked on site.',
    tram: {
      links: lines.length, kilometres: round(lines.reduce((sum, l) => sum + l.path.length, 0) / 1000), endsOfTrack: lines.filter((l) => !tramExit(l)).length,
      stops: trams.length, names: names.size, boarding: count(trams, (s) => s.boarding), evidence: count(trams, (s) => s.evidence), withPavement: trams.filter((s) => s.pavement).length, inBends: trams.filter((s) => s.bend && s.bend < 150).length,
      skipped: count(skippedTrams, (s) => s.why),
      mappedWithoutTrack: [...new Set(JSON.parse(readFileSync('public/maps/frankfurt/details.json', 'utf8')).stops.map(([name]) => name))].filter((name) => !names.has(name)).sort((a, b) => a.localeCompare(b, 'de')),
    },
    bus: { poles: poles.length, places: buses.length, withPavement: buses.filter((s) => s.pavement).length, besideCycleTrack: buses.filter((s) => s.cycle === 'track').length, bays: 'not in the source data', poleStates: { ...count([...onRoads.values()], (s) => s), ...count(unmatched, (s) => s.why) } },
    tramStops: trams, tramStopsSkipped: skippedTrams, busStops: buses, busPolesWithoutRoad: unmatched,
  };
  if (to) writeFileSync(to, JSON.stringify(report, null, 1).replace(/\n {3,}/g, ' ').replace(/ ([\]}])/g, '$1') + '\n');
  const { tramStops, tramStopsSkipped, busStops, busPolesWithoutRoad, ...summary } = report;
  console.log(JSON.stringify(summary, null, 1));
});
