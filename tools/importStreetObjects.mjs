// Finds raised crossings, bumps and lowered kerbs in the source data, after importCity.mjs and importFords.mjs:
//   node tools/importStreetObjects.mjs data/city public/maps/frankfurt docs/inventory
// It writes what the game needs (objects.json) and an inventory of all these objects, also of those that cannot be placed.
// The source knows where something is, but never how high: all sizes are estimates and marked as such.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const [, , from, to, report] = process.argv;
/** Metres from the point of the source to the simplified road, which may be half an avenue away */
const NEAR = 17;
/** An object belongs to the drawn crossing of the same road within so many metres. */
const SAME = 14;
/** Two points of the source nearer than this on one road are one place: both halves of an avenue have their own. */
const ONE = 3;
/** A raised part in the mouth of a street may move so many metres to where the simplified junction ends. */
const SHIFT = 6;
const TILE = 400;

const nodes = new Map(), names = new Map();
let date = '';
const files = [...readdirSync(from).filter((f) => f.endsWith('.json')).map((f) => `${from}/${f}`), `${from}/layers/street-life.json`];
for (const file of files) {
  const { elements, osm3s } = JSON.parse(readFileSync(file, 'utf8'));
  const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
  if (day > date) date = day;
  for (const e of elements) {
    if (e.tags?.traffic_calming || e.tags?.kerb) nodes.set(`${e.type}/${e.id}`, e);
    if (e.type === 'way' && e.tags?.name && /^(trunk|primary|secondary|tertiary|unclassified|residential)/.test(e.tags.highway ?? '')) for (const n of e.nodes ?? []) names.set(n, [...(names.get(n) ?? []), e.tags.name]);
  }
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
try {
  const { createCity } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { RAISED, KERBS, PROFILES, DROP } = await server.ssrLoadModule('/src/core/town/relief.ts');
  const { surfaceFeatures } = await server.ssrLoadModule('/src/core/town/roadSurface.ts');
  const town = createCity({ streets: read('streets'), land: [], fords: read('fords'), access: read('access'), roads: read('roads'), square: async (key) => read(key) }, 'Innenstadt');
  const { network, crossings } = town;

  /** The road of a point, and where on it the game draws the crossing */
  const roadOf = ({ id, lat, lon }) => {
    const p = place({ lat, lon });
    const street = names.get(id) ?? [];
    let best = null;
    for (const road of network.roadsNear(p, NEAR + 5)) {
      if (road.closed || (street.length && road.name && !street.includes(road.name))) continue;
      const { along, far } = road.path.project(p);
      if (along < 0 || along > road.path.length || far > NEAR || (best && far >= best.far)) continue;
      best = { road, along, far };
    }
    if (!best) return null;
    const drawn = [...crossings.filter((c) => c.road === best.road), ...town.fords.along(best.road)]
      .map((c) => ({ metres: c.metres, away: Math.abs(c.metres - best.along) })).filter((c) => c.away < SAME).sort((a, b) => a.away - b.away)[0];
    return { ...best, metres: drawn?.metres ?? best.along, isDrawn: !!drawn, p };
  };
  /** Is there a kerb on this side, for the whole width of a crossing? Not in the mouth of another street. */
  const hasKerb = (road, metres, side) => [-1.4, 0, 1.4].every((s) => metres + s > 0 && metres + s < road.path.length &&
    network.onRoad(road.path.beside(metres + s, side * (road.half - 0.15))) && !network.onRoad(road.path.beside(metres + s, side * (road.half + 0.15))));
  /** The nearest place with `half` metres of free road on both sides; null when it is too far away. A drawn crossing stays where it is. */
  const freePlace = ({ road, metres, isDrawn }, half) => {
    const [first, last] = [road.links[0].from.reach + half + 0.2, road.path.length - road.links[0].to.reach - half - 0.2];
    if (first > last) return null;
    const free = Math.min(last, Math.max(first, metres));
    return Math.abs(free - metres) <= (isDrawn ? 0.3 : SHIFT) ? free : null;
  };

  const raised = [], kerbs = [], objects = [];
  const usual = (kind) => ({ height: PROFILES[kind][0][1], length: 2 * PROFILES[kind].at(-1)[0], width: 'kerb to kerb' });
  const sorted = [...nodes.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [key, e] of sorted) {
    const { tags } = e;
    const at = e.lat !== undefined ? e : e.geometry?.[e.geometry.length >> 1];
    const { traffic_calming: calming, kerb } = tags;
    const add = (category, result) => {
      const p = at && place(at);
      objects.push({
        id: `osm:${key}#${category}`, category, lat: at?.lat ?? null, lon: at?.lon ?? null, elevation: null,
        tile: p ? `${Math.floor(p.x / TILE)}_${Math.floor(p.z / TILE)}` : null, observed: tags.check_date ?? tags['check_date:tactile_paving'] ?? null, ...result,
      });
    };
    const missing = (reason) => ({ state: 'missing', reason });
    const found = e.type === 'node' ? roadOf(e) : null;
    const where = (metres) => ({ road: found.road.id, street: found.road.name || null, metres: Math.round(metres * 10) / 10, moved: Math.round(Math.hypot(...['x', 'z'].map((c) => found.road.path.pose(metres)[c] - found.p[c])) * 10) / 10 });

    if (calming) {
      const kind = RAISED.includes(calming) ? calming : null;
      if (calming === 'island') add('traffic_island', { state: 'elsewhere', reason: 'islands belong to the crossings, see tools/importFords.mjs' });
      else if (!kind) add(calming, missing('the game has no shape for this kind yet'));
      else if (e.type !== 'node') add(kind, missing('a whole street is raised here; only single places are supported'));
      else if (!found) add(kind, missing('no road of the game within 17 m with the same name'));
      else {
        const { road } = found;
        const half = PROFILES[kind].at(-1)[0];
        const metres = freePlace(found, half);
        const same = raised.find((r) => r.road === road && Math.abs(r.metres - (metres ?? found.metres)) < 2 * half);
        if (same) add(kind, { state: 'placed', sharedWith: same.id, ...where(same.metres), size: usual(same.kind) });
        else if (metres === null) add(kind, missing(found.isDrawn ? 'its crossing is drawn inside of a junction' : 'too far inside of a simplified junction'));
        else {
          raised.push({ id: `osm:${key}#${kind}`, road, metres, kind });
          add(kind, { state: 'placed', ...where(metres), size: usual(kind) });
        }
      }
    }
    if (kerb) {
      // "flush;lowered" has one part for wheelchairs and one for the blind: the usual lowered height is the careful choice.
      const kind = kerb === 'no' ? 'flush' : kerb === 'flush;lowered' ? 'lowered' : KERBS.includes(kerb) ? kerb : null;
      const category = `kerb_${kerb.replace(';', '_')}`;
      if (kerb === 'raised') add(category, { state: 'usual', reason: 'drawn as every kerb; the height at a bus stop is not known' });
      else if (!kind) add(category, missing('the source does not say how high it is'));
      else if (e.type !== 'node') add(category, missing('only single places are supported'));
      else if (!found) add(category, missing('no road of the game within 17 m with the same name'));
      else {
        const { road } = found;
        // The crossing may be drawn in the mouth of a street, but the point of the source can be at a straight kerb.
        const tries = [...new Set([found.metres, found.along])].map((metres) => ({ metres, sides: (hasKerb(road, metres, 1) ? 1 : 0) | (hasKerb(road, metres, -1) ? 2 : 0) }));
        const best = tries.sort((a, b) => (b.sides === 3) - (a.sides === 3) || !!b.sides - !!a.sides)[0];
        const size = { height: DROP.left[kind], length: 2 * DROP.half, slopes: DROP.flare, depth: DROP.deep };
        const same = kerbs.find((k) => k.road === road && Math.abs(k.metres - best.metres) < ONE);
        if (!best.sides) add(category, missing('no straight kerb there: the mouth of a simplified junction'));
        else if (same) {
          same.sides |= best.sides;
          add(category, { state: 'placed', sharedWith: same.id, ...where(same.metres), sides: best.sides, size });
        } else {
          kerbs.push({ id: `osm:${key}#${category}`, road, metres: best.metres, kind, sides: best.sides });
          add(category, { state: 'placed', ...where(best.metres), sides: best.sides, size });
        }
      }
    }
  }
  const entry = (kinds) => ({ road, metres, kind, sides }) => [road.id, Math.round(metres * 10), kinds.indexOf(kind), ...(sides ? [sides] : [])];
  const byPlace = (a, b) => a[0] - b[0] || a[1] - b[1];
  writeFileSync(`${to}/objects.json`, JSON.stringify({ date, roads: network.roads.length, raised: raised.map(entry(RAISED)).sort(byPlace), kerbs: kerbs.map(entry(KERBS)).sort(byPlace) }) + '\n');

  // What the game makes up where nobody has mapped anything
  const generated = { patch: 0, manhole: 0, drain: 0 };
  for (const road of network.roads) for (const { kind } of surfaceFeatures(road, town)) generated[kind]++;
  const count = {};
  for (const { category, state } of objects) ((count[category] ??= {})[state] ??= 0, count[category][state]++);
  mkdirSync(report, { recursive: true });
  const head = {
    about: 'Raised crossings, bumps and kerbs of Frankfurt that OpenStreetMap knows. Written by tools/importStreetObjects.mjs; do not edit.',
    source: 'OpenStreetMap, https://www.openstreetmap.org', licence: 'ODbL 1.0, (c) OpenStreetMap contributors', sourceDate: date,
    positionAccuracy: 'unknown: placed by volunteers, not surveyed. `moved` is how many metres the game had to move an object to its simplified road or drawn crossing.',
    statuses: { position: 'unverified', geometry: 'estimated', appearance: 'estimated', function: 'estimated' },
    states: { placed: 'in the game', usual: 'drawn like every other kerb', elsewhere: 'imported by another tool', missing: 'not in the game, with the reason' },
    appearance: 'Raised crossings are drawn with grey-red paving blocks. The source does not say what they are made of.',
    absent: 'Something that is not in this list may still exist in reality.',
    generated: { status: 'procedurally generated: not at real places', count: generated },
    count,
  };
  writeFileSync(`${report}/street-objects.json`, `{\n"head": ${JSON.stringify(head, null, 1)},\n"objects": [\n${objects.map((o) => JSON.stringify(o)).join(',\n')}\n]\n}\n`);
  console.log(JSON.stringify(count, null, 1), 'generated', generated, 'written', raised.length, 'raised,', kerbs.length, 'kerbs');
  const moved = objects.filter((o) => o.moved !== undefined).map((o) => o.moved).sort((a, b) => a - b);
  console.log('moved: median', moved[moved.length >> 1], '95 %', moved[Math.floor(moved.length * 0.95)], 'most', moved.at(-1));
  const why = {};
  for (const o of objects) if (o.state === 'missing') why[o.reason] = (why[o.reason] ?? 0) + 1;
  console.log(why);
} finally {
  await server.close();
}
