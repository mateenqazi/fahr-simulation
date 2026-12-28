// Writes where a road of the game has another name than its own:
//   node tools/roadNames.mjs data/city public/maps/frankfurt
// The importer joins two streets that go on in each other, and the road keeps the name of the longer one. The roads stay as
// they are; this list says from which metre on which name counts.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { eachElement, Lines, readJson, reasonOut, wayOf, withGame } from './sourceWays.mjs';

/** Metres between the places at which a road is compared */
const STEP = 5;
/** So far away the original of the road's own name may be: avenues and junctions were moved. Another name has to be this near. */
const OWN = 30;
const OTHER = 8;
/** The other street has to be nearer by so many metres, because at a junction both are there. */
const NEARER = 10;
/** Shorter stretches are noise from side streets. */
const SHORTEST = 20;
const PARALLEL = 0.5;

/** The original street in which this place really is; undefined where the map says nothing */
export function originalName(lines, p, heading, own) {
  let mine = Infinity;
  let other = { far: Infinity, name: undefined };
  let nameless = Infinity;
  for (const { item, far, heading: h } of lines.near(p, OWN)) {
    const { name } = item.tags;
    if (Math.abs(Math.sin(h - heading)) > PARALLEL) continue;
    if (!name) nameless = Math.min(nameless, far);
    else if (name === own) mine = Math.min(mine, far);
    else if (far < other.far) other = { far, name };
  }
  // A slip road really has no name; the street beside it is another one.
  if (!own && nameless < other.far) return own;
  if (other.far < OTHER && other.far + (own ? NEARER : 0) < mine) return other.name;
  return mine < Infinity ? own : undefined;
}

/** Joins equal neighbours; unknown places and stretches that are too short get the name of the longer neighbour. */
export function sectionsOf(names, length) {
  const step = length / names.length;
  const list = names.map((name, k) => ({ from: k * step, to: (k + 1) * step, name }));
  for (;;) {
    for (let k = list.length - 1; k > 0; k--) if (list[k].name === list[k - 1].name) list[k - 1].to = list.splice(k, 1)[0].to;
    const long = (k) => (list[k] ? list[k].to - list[k].from : 0);
    const weak = (k) => (list[k].name === undefined ? -1 : long(k));
    const k = list.reduce((best, _, m) => (weak(m) < weak(best) ? m : best), 0);
    if (list.length < 2 || weak(k) >= SHORTEST) return list;
    if (long(k - 1) >= long(k + 1)) list[k - 1].to = list.splice(k, 1)[0].to;
    else list[k + 1].from = list.splice(k, 1)[0].from;
  }
}

/** Sections with their names, only for the roads whose own name is not right everywhere */
export function namesOn(ways, roads) {
  const lines = new Lines();
  for (const way of ways) lines.add(way, way.points);
  const names = {};
  const count = { roads: 0, metresRenamed: 0, metresNamed: 0 };
  for (const { id, name, path } of roads) {
    const samples = Math.max(1, Math.round(path.length / STEP));
    const found = Array.from({ length: samples }, (_, k) => {
      const p = path.pose(((k + 0.5) * path.length) / samples);
      return originalName(lines, p, p.heading, name);
    });
    const list = sectionsOf(found, path.length).map((s) => ({ ...s, name: s.name ?? name }));
    if (list.every((s) => s.name === name)) continue;
    names[id] = list.map((s) => [+s.from.toFixed(1), s.name]);
    count.roads++;
    for (const s of list) if (s.name !== name) count[name ? 'metresRenamed' : 'metresNamed'] += Math.round(s.to - s.from);
  }
  return { names, count };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , from, to] = process.argv;
  const ways = new Map();
  const date = eachElement(from, (e) => {
    const way = wayOf(e);
    if (way && !reasonOut(way)) ways.set(way.id, way);
  });
  const streets = readJson(`${to}/streets.json`);
  await withGame(({ Network }) => {
    const { roads } = new Network(streets.junctions, streets.roads, streets.restrictions);
    const { names, count } = namesOn(ways.values(), roads);
    writeFileSync(`${to}/names.json`, JSON.stringify({ date, roads: roads.length, count, names }));
    console.log(ways.size, 'source ways,', roads.length, 'roads;', count);
  });
}
