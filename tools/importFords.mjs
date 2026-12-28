// Finds the crossings for people that are no zebras, after importCity.mjs has made the roads:
//   node tools/importFords.mjs data/city public/maps/frankfurt
// A crossing with lights at a junction with lights belongs to one arm of it. Others lie somewhere along a road.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const [, , from, to] = process.argv;
/** Metres from the point of the source to the simplified road, which may be half an avenue away */
const NEAR = 17;
/** So many metres before the edge of a junction, a crossing still belongs to it. */
const AT_JUNCTION = 16;
/** Two points on both halves of an avenue are one crossing. */
const SAME = 12;
/** Kept free around a zebra crossing, and between a crossing and the junction for a waiting car */
const ZEBRA = 14, FREE = 24;

const nodes = new Map();
const names = new Map();
let date = '';
for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
  const { elements, osm3s } = JSON.parse(readFileSync(`${from}/${file}`, 'utf8'));
  const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
  if (day > date) date = day;
  for (const e of elements) {
    if (e.type === 'node' && (e.tags?.highway === 'crossing' || e.tags?.crossing || e.tags?.traffic_calming === 'island')) nodes.set(e.id, e);
    if (e.type === 'way' && e.tags?.name && /^(trunk|primary|secondary|tertiary|unclassified|residential)/.test(e.tags.highway ?? '')) for (const n of e.nodes ?? []) names.set(n, [...(names.get(n) ?? []), e.tags.name]);
  }
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
const streets = read('streets');
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
const count = { source: 0, noRoad: 0, unmarked: 0, junction: 0, otherJunction: 0, zebra: 0, tooClose: 0, atLights: 0, alone: 0, plain: 0, islands: 0 };
try {
  const { createCity } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { network, crossings } = createCity({ streets, land: [], square: async (key) => read(key) }, 'Innenstadt');
  /** For each road: at its two ends, and along it */
  const found = new Map();
  for (const { id, tags, lat, lon } of nodes.values()) {
    count.source++;
    const hasLights = tags.crossing === 'traffic_signals' || tags['crossing:signals'] === 'yes' || tags.traffic_signals === 'pedestrian_crossing';
    const isMarked = hasLights || ['marked', 'zebra'].includes(tags.crossing) || ['dashes', 'dots', 'yes', 'surface', 'lines'].includes(tags['crossing:markings']);
    const isIsland = tags['crossing:island'] === 'yes' || tags.traffic_calming === 'island';
    if (tags['crossing:markings'] === 'zebra' && !hasLights) { count.zebra++; continue; }
    if (!isMarked && !isIsland) { count.unmarked++; continue; }
    const p = place({ lat, lon });
    const street = names.get(id) ?? [];
    let best = null;
    for (const road of network.roadsNear(p, NEAR + 5)) {
      if (road.closed || (street.length && road.name && !street.includes(road.name))) continue;
      const { along, far } = road.path.project(p);
      if (along < 0 || along > road.path.length || far > NEAR || (best && far >= best.far)) continue;
      best = { road, along, far };
    }
    if (!best) { count.noRoad++; continue; }
    const { road, along } = best;
    const long = road.path.length;
    const ends = [{ end: 0, node: road.links[0].from, rest: along }, { end: 1, node: road.links[0].to, rest: long - along }];
    const flags = (hasLights ? 1 : 0) | (isIsland ? 2 : 0) | (tags.tactile_paving === 'yes' ? 4 : 0) | (['lowered', 'flush'].includes(tags.kerb) ? 8 : 0) | (['yes', 'designated'].includes(tags.bicycle) ? 16 : 0) | (tags.button_operated === 'yes' ? 32 : 0);
    const list = found.get(road) ?? found.set(road, []).get(road);
    const near = ends.filter(({ node, rest }) => rest < node.reach + AT_JUNCTION && node.arms.length > 2).sort((a, b) => a.rest - b.rest)[0];
    if (near) {
      const isLight = near.node.arms.some((arm) => arm.in.arrival.control === 'light');
      if (!isLight || !hasLights || near.node.round) { count.otherJunction++; continue; }
      const known = list.find((f) => f.end === near.end);
      if (known) known.flags |= flags;
      else list.push({ end: near.end, flags });
      continue;
    }
    if (crossings.some((c) => c.road === road && Math.abs(c.metres - along) < ZEBRA)) { count.zebra++; continue; }
    const known = list.find((f) => f.along !== undefined && Math.abs(f.along - along) < SAME);
    // Both halves of an avenue have a point: between them, people can wait.
    if (known) known.flags |= flags | (road.half > 4 ? 2 : 0);
    else list.push({ along, flags });
  }
  const fords = [];
  for (const [road, list] of found) for (const f of list) {
    if (f.end !== undefined) {
      count.atLights++;
      fords.push([road.id, -1 - f.end, f.flags]);
      continue;
    }
    const [a, b] = [road.links[0].from.reach, road.path.length - road.links[0].to.reach];
    const isTooClose = f.along - a < FREE || b - f.along < FREE || list.some((o) => o !== f && o.along !== undefined && Math.abs(o.along - f.along) < 40 && (o.flags & 1) >= (f.flags & 1) && o.along < f.along);
    if (isTooClose) { count.tooClose++; continue; }
    if (f.flags & 1) count.alone++;
    else count.plain++;
    if (f.flags & 2) count.islands++;
    fords.push([road.id, Math.round(f.along * 10), f.flags]);
  }
  fords.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  writeFileSync(`${to}/fords.json`, JSON.stringify({ date, roads: network.roads.length, fords }) + '\n');
  console.log(count, 'written', fords.length);
} finally {
  await server.close();
}
