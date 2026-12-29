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
/** The same for a road with the name of the street: wide places and avenues with a strip between their sides are farther apart. */
const NEAR_NAMED = 22;
/** The mouth of the same street at the same junction may be this far away, where the junction is simplified or an avenue has become one line. */
const NEAR_MOUTH = 38;
/** An object belongs to the drawn crossing of the same road within so many metres. */
const SAME = 14;
/** Two points of the source nearer than this on one road are one place: both halves of an avenue have their own. */
const ONE = 3;
/** A raised part in the mouth of a street may move so many metres to where the simplified junction ends. */
const SHIFT = 20;
/** A raised crossing so near to the middle of a junction belongs to the whole junction: there, all of it is raised. */
const MIDDLE = 2.5;
/** A kerb may be found so many metres away from the mouth of the street. */
const AWAY = 8;
/** Without the same name, a road of the game is still the mapped street when it runs over the point (metres) in the same direction (radians). */
const SAME_LINE = { far: 4, turn: 0.35 };
const TILE = 400;

const nodes = new Map(), names = new Map(), lines = new Map();
let date = '';
const files = [...readdirSync(from).filter((f) => f.endsWith('.json')).map((f) => `${from}/${f}`), `${from}/layers/street-life.json`];
for (const file of files) {
  const { elements, osm3s } = JSON.parse(readFileSync(file, 'utf8'));
  const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
  if (day > date) date = day;
  for (const e of elements) {
    if (e.tags?.traffic_calming || e.tags?.kerb) nodes.set(`${e.type}/${e.id}`, e);
    if (e.type === 'way' && e.tags?.name && /^(trunk|primary|secondary|tertiary|unclassified|residential)/.test(e.tags.highway ?? '')) (e.nodes ?? []).forEach((n, k) => {
      names.set(n, [...(names.get(n) ?? []), e.tags.name]);
      const [a, b] = [e.geometry?.[Math.max(0, k - 1)], e.geometry?.[k + 1] ?? e.geometry?.[k]];
      if (a && b) lines.set(n, [...(lines.get(n) ?? []), [a, b]]);
    });
  }
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
try {
  const { createCity, kerbBeside, nameAt } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { RAISED, KERBS, PROFILES, DROP } = await server.ssrLoadModule('/src/core/town/relief.ts');
  const { surfaceFeatures } = await server.ssrLoadModule('/src/core/town/roadSurface.ts');
  const town = createCity({ streets: read('streets'), land: [], fords: read('fords'), access: read('access'), roads: read('roads'), square: async (key) => read(key) }, 'Innenstadt');
  const { network, crossings } = town;

  /** The road of a point, and where on it the game draws the crossing */
  const roadOf = ({ id, lat, lon }) => {
    // A street that is closed for cars has kerbs, too. The end of a small street may lie inside of a simplified junction.
    const p = place({ lat, lon });
    const street = names.get(id) ?? [];
    let best = null;
    for (const road of network.roadsNear(p, NEAR + 5)) {
      const namesOf = new Set([road.name, ...[0, 0.5, 1].map((t) => nameAt(road, road.path.length * t))]);
      if (street.length && road.name && !street.some((name) => namesOf.has(name))) continue;
      const place = road.path.project(p);
      const beyond = Math.max(0, -place.along, place.along - road.path.length);
      const far = Math.hypot(place.far, beyond);
      if (far > (street.length ? NEAR_NAMED : NEAR) || (best && far >= best.far)) continue;
      best = { road, along: Math.min(road.path.length, Math.max(0, place.along)), far };
    }
    if (!best && street.length) {
      const node = network.nearestNode(p);
      for (const { out: { road } } of Math.hypot(node.x - p.x, node.z - p.z) < NEAR_MOUTH ? node.arms : []) {
        if (![road.name, ...[0, 0.5, 1].map((t) => nameAt(road, road.path.length * t))].some((name) => name && street.includes(name))) continue;
        const { along, far: aside } = road.path.project(p);
        const far = Math.hypot(aside, Math.max(0, -along, along - road.path.length));
        if (far <= NEAR_MOUTH && (!best || far < best.far)) best = { road, along: Math.min(road.path.length, Math.max(0, along)), far };
      }
    }
    if (!best) {
      const headings = (lines.get(id) ?? []).map(([a, b]) => [place(a), place(b)]).map(([a, b]) => Math.atan2(b.x - a.x, a.z - b.z));
      for (const road of network.roadsNear(p, SAME_LINE.far)) {
        const { along, far } = road.path.project(p);
        if (along < 0 || along > road.path.length || far > SAME_LINE.far || (best && far >= best.far)) continue;
        const { heading } = road.path.pose(along);
        if (headings.some((h) => Math.abs(Math.sin(h - heading)) < Math.sin(SAME_LINE.turn))) best = { road, along, far, otherName: street.join(' / ') };
      }
    }
    if (!best) return null;
    const drawn = [...crossings.filter((c) => c.road === best.road), ...town.fords.along(best.road)]
      .map((c) => ({ metres: c.metres, away: Math.abs(c.metres - best.along) })).filter((c) => c.away < SAME).sort((a, b) => a.away - b.away)[0];
    return { ...best, metres: drawn?.metres ?? best.along, isDrawn: !!drawn, p };
  };
  /** The kerbs on both sides, as near as possible to where the crossing is drawn or mapped: from there, away from the junction */
  const kerbsAt = ({ road, metres, along }) => {
    const length = road.path.length;
    const outwards = metres < length / 2 ? 1 : -1;
    const tries = [metres, along, ...Array.from({ length: AWAY * 2 }, (_, k) => metres + (outwards * (k + 1)) / 2)];
    const found = tries.map((at) => ({ at, sides: [1, -1].map((side) => kerbBeside(network, road, at, side)) }));
    return found.find(({ sides }) => sides[0] && sides[1]) ?? found.find(({ sides }) => sides[0] || sides[1]) ?? null;
  };
  /** The nearest place with `half` metres of free road on both sides; null when it is too far away. A drawn crossing stays where it is. */
  const freePlace = ({ road, metres, along, isDrawn }, half) => {
    const [first, last] = [road.links[0].from.reach + half + 0.2, road.path.length - road.links[0].to.reach - half - 0.2];
    if (first > last) return null;
    const free = Math.min(last, Math.max(first, metres));
    if (Math.abs(free - metres) <= (isDrawn ? 0.3 : SHIFT)) return free;
    // The crossing is drawn inside of the junction, but the mapped place itself is free.
    return isDrawn && along >= first && along <= last ? along : null;
  };

  const raised = [], junctions = new Map(), kerbs = [], objects = [];
  const junctionOf = (at, within = MIDDLE) => {
    const p = place(at), node = network.junctionAt(p);
    return node && !node.round && node.arms.length > 2 && Math.hypot(node.x - p.x, node.z - p.z) < within ? node : null;
  };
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
    const where = (metres) => ({ ...(found.otherName && { mappedStreet: found.otherName }), road: found.road.id, street: found.road.name || null, metres: Math.round(metres * 10) / 10, moved: Math.round(Math.hypot(...['x', 'z'].map((c) => found.road.path.pose(metres)[c] - found.p[c])) * 10) / 10 });

    if (calming) {
      const kind = RAISED.includes(calming) ? calming : null;
      if (calming === 'island') add('traffic_island', { state: 'elsewhere', reason: 'islands belong to the crossings, see tools/importFords.mjs' });
      else if (!kind) add(calming, missing('the game has no shape for this kind yet'));
      else if (e.type !== 'node') {
        // A stretch of a street: it can be raised when it lies on one straight road of the game.
        const ends = [e.geometry[0], e.geometry.at(-1)].map((g) => network.locate(place(g)));
        const [a, b] = ends, half = Math.abs(a.along - b.along) / 2, metres = (a.along + b.along) / 2;
        const isStraight = a.road === b.road && ends.every(({ far }) => far < 3) && half > 2 && !a.road.path.bends.some((bend) => Math.abs(bend.at - metres) < half);
        if (!isStraight) add(kind, missing('a whole street is raised here, and it is not one straight road of the game'));
        else {
          raised.push({ id: `osm:${key}#${kind}`, road: a.road, metres, kind, half });
          add(kind, { state: 'placed', road: a.road.id, street: a.road.name || null, metres: Math.round(metres * 10) / 10, moved: Math.round(Math.max(a.far, b.far) * 10) / 10, size: { ...usual(kind), length: Math.round(2 * half * 10) / 10 } });
        }
      } else if (junctionOf(at) || (found && freePlace(found, PROFILES[kind].at(-1)[0]) === null && junctionOf(at, Infinity))) {
        // Also where the street has no free place near enough: the game draws the mapped place as a part of the junction.
        const node = junctionOf(at, Infinity);
        const p = place(at);
        const first = junctions.get(node);
        if (!first) junctions.set(node, `osm:${key}#${kind}`);
        add(kind, { state: 'placed', ...(first && { sharedWith: first }), junction: node.id, street: [...new Set(node.arms.map((arm) => arm.out.road.name).filter(Boolean))].join(' / '), moved: Math.round(Math.hypot(node.x - p.x, node.z - p.z) * 10) / 10, size: { ...usual(kind), length: 'the whole junction' } });
      }
      else if (!found) add(kind, missing('this street is not in the game'));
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
      else if (!found) add(category, missing('this street is not in the game'));
      else {
        const best = kerbsAt(found);
        const size = { height: DROP.left[kind], length: 2 * DROP.half, slopes: DROP.flare, depth: DROP.deep };
        if (!best) add(category, missing('no kerb with a pavement within 8 m: other streets meet there'));
        else {
          const id = `osm:${key}#${category}`;
          const both = best.sides.filter(Boolean);
          // The other half of an avenue, or another street at the same corner, may have lowered this kerb already.
          const taken = both.map((k) => kerbs.find((o) => Math.hypot(o.x - k.x, o.z - k.z) < ONE));
          both.forEach((k, n) => taken[n] || kerbs.push({ ...k, id, kind }));
          const other = taken.every(Boolean) ? taken[0].id : undefined;
          add(category, { state: 'placed', ...(other && { sharedWith: other }), ...where(best.at), kerbs: both.length, size });
        }
      }
    }
  }
  const raisedEntry = ({ road, metres, kind, half }) => [road.id, Math.round(metres * 10), RAISED.indexOf(kind), ...(half ? [Math.round(half * 10)] : [])];
  const kerbEntry = ({ x, z, heading, kind }) => [Math.round(x * 100), Math.round(z * 100), Math.round(heading * 1000), KERBS.indexOf(kind)];
  const byPlace = (a, b) => a[0] - b[0] || a[1] - b[1];
  writeFileSync(`${to}/objects.json`, JSON.stringify({ date, roads: network.roads.length, raised: raised.map(raisedEntry).sort(byPlace), junctions: [...junctions.keys()].map((n) => n.id).sort((a, b) => a - b), kerbs: kerbs.map(kerbEntry).sort(byPlace) }) + '\n');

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
