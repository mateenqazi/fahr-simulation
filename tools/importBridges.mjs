// Finds where railways and streets cross on two levels, and the bridges of the streets, after the other files of the map are made:
//   node tools/importBridges.mjs data/city public/maps/frankfurt src/core/town/bridges.json
// `data/city` holds the streets of OpenStreetMap with their tags. The railways are only in details.json, whose flag says
// "bridge or another layer than 0"; so the tags of the street decide where both could be meant.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const [, , from, to, out] = process.argv;
/** Metres from the simplified road to the lines of the source, which may be half an avenue away */
const NEAR = 20;
/** Crossings of the same kind with less than this between them are one structure. */
const SAME = 16;
/** Less than this over water is a brook in a pipe, not a bridge to see. */
const SHORTEST = 12;
const PAVEMENT = 3.4;

const ways = new Map();
let date = '';
for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
  const { elements, osm3s } = JSON.parse(readFileSync(`${from}/${file}`, 'utf8'));
  const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
  if (day > date) date = day;
  for (const e of elements)
    if (e.type === 'way' && e.geometry && /^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(e.tags?.highway ?? '')) ways.set(e.id, { id: e.id, tags: e.tags, points: e.geometry.map(place) });
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
const { createCity, Grid, isInside } = await server.ssrLoadModule('/src/core/town/index.ts');
const town = createCity({ streets: read('streets'), land: read('land'), details: read('details'), square: async (k) => read(k) }, 'Innenstadt');

const pieces = new Grid(40);
for (const { id, tags, points } of ways.values()) for (let k = 1; k < points.length; k++) pieces.add({ id, tags, a: points[k - 1], b: points[k] }, [points[k - 1], points[k]]);
const isYes = (v) => !!v && v !== 'no';
/** What the map says about this street at a place on it */
function tagsAt(road, metres, reach = NEAR) {
  const p = road.path.pose(metres);
  const d = { x: Math.sin(p.heading), z: -Math.cos(p.heading) };
  const found = [];
  for (const { id, tags, a, b } of pieces.near(p, reach + 10)) {
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const long = Math.hypot(dx, dz) || 1;
    if (Math.abs((dx * d.x + dz * d.z) / long) < 0.85 || (tags.name ?? '') !== road.name) continue;
    const s = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / long ** 2));
    const [x, z] = [a.x + dx * s - p.x, a.z + dz * s - p.z];
    // Beside this place, not before or behind it
    if (Math.hypot(x, z) < reach && Math.abs(x * d.x + z * d.z) < 3) found.push({ id, tags });
  }
  return {
    bridge: found.find((w) => isYes(w.tags.bridge)), tunnel: found.find((w) => isYes(w.tags.tunnel) || w.tags.covered === 'yes'),
    height: Math.min(...found.map((w) => parseFloat(w.tags.maxheight)).filter((h) => h > 1.5 && h < 6)), count: found.length,
  };
}
function meet(a, b, c, d) {
  const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
  if (!cross) return null;
  const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / cross, u = ((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / cross;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? { t, u } : null;
}
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;

const over = [], under = [], level = [], unclear = [];
for (const road of town.network.roads) {
  const { points, length } = road.path;
  const crossings = [];
  let start = 0;
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]];
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    for (const line of town.details.lines.near({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, long / 2 + 5)) {
      if (line.kind === 'cycle') continue;
      const hit = meet(a, b, line.a, line.b);
      if (!hit) continue;
      const rail = Math.atan2(line.b.x - line.a.x, line.a.z - line.b.z), own = Math.atan2(b.x - a.x, a.z - b.z);
      const angle = Math.asin(Math.abs(Math.sin(rail - own)));
      // A tram that follows the street does not cross it.
      if (angle < 0.35) continue;
      crossings.push({ along: start + hit.t * long, rail, angle, flag: line.separated });
    }
    start += long;
  }
  crossings.sort((p, q) => p.along - q.along);
  for (const c of crossings) {
    const tags = tagsAt(road, c.along);
    c.osm = (tags.bridge ?? tags.tunnel)?.id;
    c.kind = tags.bridge ? (c.flag ? 'unclear' : 'under') : c.flag || tags.tunnel ? 'over' : 'level';
  }
  for (const [kind, list] of [['over', over], ['under', under], ['level', level], ['unclear', unclear]]) {
    const groups = [];
    for (const c of crossings.filter((x) => x.kind === kind)) {
      const last = groups.at(-1);
      if (last && c.along - last.at(-1).along < SAME) last.push(c);
      else groups.push([c]);
    }
    for (const group of groups) {
      const middle = (group[0].along + group.at(-1).along) / 2;
      const heights = [];
      for (let s = group[0].along - 25; s <= group.at(-1).along + 25; s += 5) heights.push(tagsAt(road, Math.min(length, Math.max(0, s))).height);
      const height = Math.min(...heights);
      const p = road.path.pose(middle);
      list.push({ road: road.id, name: road.name, at: [Math.round(p.x), Math.round(p.z)], ...(Number.isFinite(height) && { height }), osm: group.find((c) => c.osm)?.osm, tracks: group.map((c) => [round(c.along), round(((c.rail % Math.PI) + Math.PI) % Math.PI, 3)]) });
    }
  }
}

const isWater = (p) => [...town.landNear(p, 1)].some(({ kind, rings }) => kind === 'water' && isInside(p, rings[0]) && !rings.slice(1).some((r) => isInside(p, r)));
/** Bridges of streets over water: metres along the road between which it is above it */
const water = [];
for (const road of town.network.roads) {
  let first = null, last = null;
  const end = () => {
    if (first !== null && last - first >= SHORTEST) {
      const tags = tagsAt(road, (first + last) / 2, 30);
      const p = road.path.pose((first + last) / 2);
      water.push({ road: road.id, name: road.name, at: [Math.round(p.x), Math.round(p.z)], from: Math.round(first), to: Math.round(last), osm: tags.bridge?.id });
    }
    first = last = null;
  };
  for (let s = 0; s <= road.path.length; s += 2) {
    if (isWater(road.path.pose(s))) { first ??= s; last = s; } else if (last !== null && s - last > 26) end();
  }
  end();
}
for (const [name, list] of Object.entries({ over, under, level, unclear, water })) {
  console.log(`== ${name}: ${list.length}`);
  for (const l of list) console.log('  ', l.road, l.name || '-', l.at.join(), l.height ?? '', l.osm ?? '', l.tracks ? `${l.tracks.length} tracks ${l.tracks.map((t) => t.join('/')).join(' ')}` : `${l.from}-${l.to}`);
}
await server.close();
if (out) writeFileSync(out, JSON.stringify({ date, roads: town.network.roads.length, over: over.map(({ road, height, tracks }) => ({ road, height, tracks })), under: under.map(({ road, tracks }) => ({ road, tracks })), water: water.map(({ road, from: a, to: b }) => ({ road, from: a, to: b })) }).replace(/(\{"road)/g, '\n$1') + '\n');
