// Corrects one-way streets that the importer made open in both directions, in the finished map:
//   node tools/oneWays.mjs data/city public/maps/frankfurt
// The importer joins two lines between the same junctions into one street, also where they are a loop and not an avenue.
// No road gets another number. A road that may only be driven from its end to its start is drawn the other way round, so
// a one-way street is still always open from `from` to `to`. A second run changes nothing.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { place } from './coordinates.mjs';

/** Roads, their name, and the way in OpenStreetMap that proves the direction */
export const ONE_WAYS = [
  { name: 'Heimchenweg', way: 8099616, roads: [6862, 6863, 6864] },
  { name: 'Max-Beckmann-Straße', way: 8511667, roads: [6653, 6654, 6655, 6656] },
];
/**
 * These look the same, but the game has only one line for two real streets, and its wrong direction stands for the other one:
 * closing it would cut off a street that can be reached in reality. They stay open until the map is imported anew.
 */
export const KEPT = [
  { roads: [6920, 6921, 6922], name: 'Am Posthorn', why: 'also stands for the Biegweg beside it, the only way out of Amperestraße, Biegweg and Rebstöcker Weg' },
  { roads: [7015, 7016], name: 'Jaspertstraße', why: 'also stands for way 92699390, the only way out of Wegscheidestraße' },
  { roads: [7841], name: 'Mannheimer Straße', why: 'the only way into its western part; in reality from Am Hauptbahnhof' },
  { roads: [7903], name: 'Hanauer Landstraße', why: 'both directions exist: ways 4215051 and 315004134' },
  { roads: [7947], name: 'Wittelsbacherallee', why: 'both directions exist: ways 4850244 and 45376246' },
  { roads: [8397], name: 'Vilbeler Straße', why: 'both directions exist: ways 1150163941 and 371155806' },
];

/** Metres between the original way and the road, at most; the importer has simplified both. */
const FAR = 8;

/** Is the road beside this one-way street, and does it lead in its direction? 1 for yes, -1 for the other way round, 0 for neither */
export function directionOf(points, way) {
  let sum = 0;
  let count = 0;
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]];
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.round(long / 5));
    for (let s = 0.5; s < steps; s++, count++) {
      const p = { x: a.x + ((b.x - a.x) * s) / steps, z: a.z + ((b.z - a.z) * s) / steps };
      let best = { far: Infinity, same: 0 };
      for (let m = 1; m < way.length; m++) {
        const [c, d] = [way[m - 1], way[m]];
        const [dx, dz] = [d.x - c.x, d.z - c.z];
        const t = Math.min(1, Math.max(0, ((p.x - c.x) * dx + (p.z - c.z) * dz) / (dx * dx + dz * dz || 1e-9)));
        const far = Math.hypot(p.x - c.x - dx * t, p.z - c.z - dz * t);
        if (far < best.far) best = { far, same: Math.sign((b.x - a.x) * dx + (b.z - a.z) * dz) };
      }
      if (best.far < FAR) sum += best.same;
    }
  }
  // At corners, some places lie nearer to the next piece, and the last metres may belong to another way.
  return Math.abs(sum) > count * 0.7 ? Math.sign(sum) : 0;
}

/**
 * The directions without a way back into the city, as importCity.mjs finds them: 'forth', 'back', 'both' or undefined for each road.
 * `straightOnly` are pairs of directions that cannot be driven, because a bridge is between them.
 */
export function closedDirections(roads, straightOnly = []) {
  const forbidden = new Set(straightOnly.map(([a, b]) => `${a}.${b}`));
  const links = roads.flatMap((r) => [{ from: r.from, to: r.to, shut: false }, { from: r.to, to: r.from, shut: !!r.oneway }]);
  const leaving = new Map();
  links.forEach((l, id) => leaving.set(l.from, [...(leaving.get(l.from) ?? []), id]));
  const next = (id) => leaving.get(links[id].to).filter((m) => !links[m].shut && m >> 1 !== id >> 1 && !forbidden.has(`${id}.${m}`));
  const reach = (start, step) => {
    const seen = new Set([start]);
    for (const id of seen) for (const m of step(id)) seen.add(m);
    return seen;
  };
  for (;;) {
    const open = links.flatMap((l, id) => (l.shut ? [] : [id]));
    const before = new Map(open.map((id) => [id, []]));
    for (const id of open) for (const m of next(id)) before.get(m).push(id);
    let best = new Set();
    const tried = new Set();
    for (const id of open) {
      if (best.size >= open.length / 2) break;
      if (tried.has(id)) continue;
      const back = reach(id, (m) => before.get(m));
      const group = new Set([...reach(id, next)].filter((m) => back.has(m)));
      group.forEach((m) => tried.add(m));
      if (group.size > best.size) best = group;
    }
    const good = reach([...best][0], (m) => before.get(m));
    if (good.size === open.length) break;
    for (const id of open) if (!good.has(id)) links[id].shut = true;
  }
  return roads.map((r, k) => {
    const [forth, back] = [links[2 * k].shut, links[2 * k + 1].shut];
    return forth && back ? 'both' : forth ? 'forth' : back && !r.oneway ? 'back' : undefined;
  });
}

/** Corrects the roads in place and returns what has changed. `ways` are the original points by the number of the way. */
export function correct(streets, ways, isBusy = () => false) {
  const { roads, junctions } = streets;
  const before = closedDirections(roads);
  const changed = [];
  for (const { name, way, roads: ids } of ONE_WAYS)
    for (const id of ids) {
      const road = roads[id];
      if (road?.name !== name) throw new Error(`Road ${id} is not ${name}: the map is another one`);
      const direction = directionOf([junctions[road.from], ...(road.via ?? []), junctions[road.to]], ways.get(way));
      if (!direction) throw new Error(`Way ${way} is not beside road ${id}`);
      if (direction > 0 && road.oneway) continue;
      // Metres and sides in other lists would then be wrong.
      if (road.limits || road.cycle || isBusy(id)) throw new Error(`Road ${id} has rules with metres or sides; they have to be turned, too`);
      const { from, to, via, closed, ...rest } = road;
      roads[id] = { from: direction > 0 ? from : to, to: direction > 0 ? to : from, ...rest, ...(via && { via: direction > 0 ? via : [...via].reverse() }), oneway: true };
      changed.push(`${id} ${name}: one-way${direction > 0 ? '' : ', turned round'}`);
    }
  // Only what follows from these streets: a bridge or a closure elsewhere may have its own reason.
  const turned = new Set(ONE_WAYS.flatMap((o) => o.roads));
  closedDirections(roads).forEach((closed, id) => {
    if (closed === before[id] && !turned.has(id)) return;
    const old = roads[id].closed;
    if (closed) roads[id].closed = closed;
    else delete roads[id].closed;
    if (old !== closed) changed.push(`${id} ${roads[id].name}: closed ${old ?? 'nowhere'} > ${closed ?? 'nowhere'}`);
  });
  return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , from, to] = process.argv;
  const wanted = new Set(ONE_WAYS.map((o) => o.way));
  const ways = new Map();
  for (const file of readdirSync(from).filter((f) => f.endsWith('.json')))
    for (const e of JSON.parse(readFileSync(`${from}/${file}`, 'utf8')).elements ?? [])
      if (e.type === 'way' && wanted.has(e.id) && e.geometry && ['yes', '-1'].includes(e.tags?.oneway)) ways.set(e.id, e.tags.oneway === '-1' ? e.geometry.map(place).reverse() : e.geometry.map(place));
  for (const id of wanted) if (!ways.has(id)) throw new Error(`Way ${id} is no one-way street in the source`);
  const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
  const streets = read('streets');
  const [tags, fords, bus] = [read('roads'), read('fords'), read('buslanes')];
  const isBusy = (id) =>
    !!tags.surface[id] || !!tags.parking[id] || fords.fords.some(([road]) => road === id) || streets.crossings.some((c) => c.road === id)
    || [2 * id, 2 * id + 1].some((link) => bus.lanes[link] || bus.arrows.includes(link) || streets.restrictions.some((pair) => pair.includes(link)));
  const changed = correct(streets, ways, isBusy);
  if (changed.length) writeFileSync(`${to}/streets.json`, JSON.stringify(streets));
  console.log(changed.join('\n') || 'nothing to correct');
}
