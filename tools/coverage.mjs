// Compares the map of the simulator with the raw OpenStreetMap extract, square by square:
//   node tools/coverage.mjs data/city public/maps/frankfurt out --drawn 1/2     what is really drawn, in parts (optional, slow)
//   node tools/coverage.mjs data/city public/maps/frankfurt out                 the comparison: coverage.json, .md, .svg, findings.jsonl
// OpenStreetMap is the reference here, not reality: what nobody has mapped cannot be missed, and what is mapped wrongly counts as right.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const slice = args.includes('--drawn') ? args.splice(args.indexOf('--drawn'), 2)[1].split('/').map(Number) : null;
const [raw, map, out] = args.map((a) => resolve(a));
/** The project: the folder above tools. A copy elsewhere is told by TWIN_ROOT. */
const root = process.env.TWIN_ROOT ?? resolve(import.meta.dirname, '..');
const { place, ORIGIN } = await import(pathToFileURL(join(root, 'tools/coordinates.mjs')));
const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')));
const SQUARE = 400;
/** Metres between two samples of a line */
const STEP = 10;
const began = Date.now();
const log = (...a) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)}s`, ...a);
const read = (name) => JSON.parse(readFileSync(`${map}/${name}.json`, 'utf8'));
const optional = (name) => (existsSync(`${map}/${name}.json`) ? read(name) : undefined);
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const keyOf = (p) => `${Math.floor(p.x / SQUARE)}_${Math.floor(p.z / SQUARE)}`;
const pairs = (list, unit = 10, from = 0) => Array.from({ length: (list.length - from) >> 1 }, (_, k) => ({ x: list[from + 2 * k] / unit, z: list[from + 2 * k + 1] / unit }));
mkdirSync(out, { recursive: true });

class Near {
  constructor(items, size) {
    this.size = size;
    this.cells = new Map();
    for (const item of items) {
      const key = this.key(Math.floor(item.x / size), Math.floor(item.z / size));
      const cell = this.cells.get(key);
      if (cell) cell.push(item);
      else this.cells.set(key, [item]);
    }
  }
  key(i, j) { return i * 100003 + j; }
  /** All items within `radius`, which must not be larger than the size of a cell */
  *at(p, radius) {
    const [i, j] = [Math.floor(p.x / this.size), Math.floor(p.z / this.size)];
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const item of this.cells.get(this.key(a, b)) ?? []) if (far(item, p) <= radius) yield item;
  }
}

async function openCity() {
  const server = await createServer({ root, configFile: false, server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? join(out, '.vite') });
  const game = await server.ssrLoadModule('/src/core/town/index.ts');
  const streets = read('streets');
  const town = game.createCity({ streets, land: read('land'), places: read('places'), details: read('details'), life: read('life'), roads: optional('roads'), fords: optional('fords'), buslanes: optional('buslanes'), access: optional('access'), names: optional('names'), square: async (key) => read(key) }, 'Innenstadt');
  return { server, game, streets, town };
}

// ---------- what is drawn: the same rules as in the picture, which leave out what has no room
if (slice) {
  const [part, parts] = slice;
  const { server, streets, town } = await openCity();
  const { planFurniture } = await server.ssrLoadModule('/src/render/town/furniture/plan.ts');
  const { mappedLamps } = await server.ssrLoadModule('/src/render/town/streetLamps.ts');
  const { platformSite } = await server.ssrLoadModule('/src/render/town/platforms.ts');
  const life = read('life');
  const keys = new Set(streets.squares);
  for (const list of Object.values(life)) if (Array.isArray(list)) for (const [x, z] of list) keys.add(keyOf({ x: x / 10, z: z / 10 }));
  for (const [x, z] of read('details').trees) keys.add(keyOf({ x: x / 10, z: z / 10 }));
  const all = [...keys].map((k) => k.split('_').map(Number)).sort(([a, b], [c, d]) => a - c || b - d);
  const own = all.slice(Math.floor((all.length * (part - 1)) / parts), Math.floor((all.length * part) / parts));
  const drawn = { trees: [], lamps: [], benches: [], bins: [], bikes: [], bollards: [], shelters: [], stops: [] };
  const put = (kind, things) => { for (const p of things) drawn[kind].push([Math.round(p.x * 10), Math.round(p.z * 10)]); };
  for (const [i, j] of own) {
    const middle = { x: (i + 0.5) * SQUARE, z: (j + 0.5) * SQUARE };
    await town.loadAround(middle, SQUARE);
    const square = town.loaded.get(`${i}_${j}`);
    const here = { town, square, objects: [], seed: 1, nodes: [], crossings: [], buildings: [], blocks: square.blocks, trees: [], barriers: [], land: [], roads: [...town.network.roadsNear(middle, SQUARE / 2)],
      owns: ({ path }, metres) => keyOf(path.pose(Math.min(path.length, Math.max(0, metres)))) === square.key };
    const inside = (p) => keyOf(p) === square.key;
    put('lamps', mappedLamps(here).filter(inside));
    const steps = planFurniture(here);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const plan = step.value;
    for (const kind of ['benches', 'bins', 'bollards', 'shelters', 'stops']) put(kind, plan[kind]);
    // The stands of one rack are drawn one by one, in a row.
    const rows = [];
    for (const h of plan.hoops) {
      const row = rows.find((r) => r.some((o) => far(o, h) < 0.9));
      if (row) row.push(h);
      else rows.push([h]);
    }
    put('bikes', rows.map((r) => ({ x: r.reduce((s, p) => s + p.x, 0) / r.length, z: r.reduce((s, p) => s + p.z, 0) / r.length })));
    for (const p of town.details.platforms.near(middle, SQUARE / 2)) {
      const site = inside(p) && platformSite(town, p);
      if (!site) continue;
      put('stops', [site]);
      if (site.shelter) put('shelters', [site]);
    }
    // The rule of src/render/town/trees.ts for mapped trees
    put('trees', [...town.details.trees.near(middle, SQUARE / 2)].filter((p) => {
      if (!inside(p)) return false;
      const { road, far: away, right } = town.network.locate(p);
      const track = ['track', 'separate'].includes(road.cycle?.[right >= 0 ? 'right' : 'left']);
      return away > road.half + (track ? 2.5 : 0.55) && !town.network.junctionAt(p) && !town.hitsBuilding(p);
    }));
  }
  writeFileSync(`${out}/drawn-${part}-${parts}.json`, JSON.stringify({ part, parts, squares: own.length, drawn }));
  log('squares', own.length, 'of', all.length, Object.entries(drawn).map(([k, v]) => `${k} ${v.length}`).join(', '), Math.round(process.memoryUsage().rss / 1e6), 'MB');
  await server.close();
  process.exit();
}

// ---------- the source
const RANK = /^(trunk|primary|secondary|tertiary)(_link)?$|^(unclassified|residential)$/;
const ways = [], points = [], outlines = [], leftOut = {}, dates = {};
const skip = (what, reason, n = 1) => ((leftOut[what] ??= {})[reason] = Math.round(((leftOut[what][reason] ?? 0) + n) * 10) / 10);
let hasTracks = false;
{
  const seen = new Set();
  const files = [...readdirSync(raw).filter((f) => f.endsWith('.json')), 'layers/street-life.json'];
  for (const file of files) {
    const { elements, osm3s } = JSON.parse(readFileSync(`${raw}/${file}`, 'utf8'));
    dates[file] = osm3s?.timestamp_osm_base?.slice(0, 10);
    const isLife = file.startsWith('layers');
    for (const e of elements) {
      // The layer has its own elements; the same one may also be in the large files, for another category.
      const id = (isLife ? 'L' : '') + e.type[0] + e.id;
      if (seen.has(id) || !e.tags) continue;
      seen.add(id);
      const t = e.tags;
      if (['tram', 'light_rail'].includes(t.railway) && e.type === 'way') hasTracks = true;
      if (!isLife && e.type === 'way' && t.highway && e.nodes && e.geometry) ways.push({ id: e.id, tags: t, nodes: e.nodes, line: e.geometry.map(place) });
      if (!isLife && t.building) outlines.push({ id: e.id, type: e.type, tags: t, holes: (e.members ?? []).filter((m) => m.role === 'inner').length, rings: (e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.role === 'outer').map((m) => m.geometry)).filter((r) => r && r.length > 3 && r.every(Boolean)).map((r) => r.map(place).slice(0, -1)) });
      const at = e.type === 'node' ? e : isLife ? e.center : null;
      if (at) points.push({ id: e.id, type: e.type, tags: t, isLife, ...place(at) });
    }
  }
}
log('source read:', ways.length, 'ways,', points.length, 'points,', outlines.length, 'buildings');

const long = (line) => line.reduce((s, p, k) => (k ? s + far(line[k - 1], p) : 0), 0);
const onStreets = new Set();
/** Drivable streets as the importer chooses them. What it leaves out on purpose is counted apart. */
const streetsOf = ways.filter((w) => {
  const { highway, access, motor_vehicle, tunnel, maxspeed, motorroad } = w.tags;
  if (!RANK.test(highway)) return false;
  const km = long(w.line) / 1000;
  const reason = (highway.startsWith('trunk') && !(Number(maxspeed) <= 60)) || motorroad === 'yes' ? 'fast road without junctions, km'
    : ['no', 'private'].includes(access) || ['no', 'private'].includes(motor_vehicle) ? 'private or closed, km' : tunnel && tunnel !== 'building_passage' && km > 0.09 ? 'tunnel, km' : null;
  if (reason) { skip('roads', reason, km); return false; }
  w.nodes.forEach((n) => onStreets.add(n));
  return true;
});

const numberIn = (v) => (/^\d+$/.test(v ?? '') ? Number(v) : undefined);
/** What the tags of a street say for one direction. Written anew here, so that a fault of an importer is not repeated by its check. */
function directionOf(tags, forward) {
  const own = forward ? 'forward' : 'backward';
  const oneway = tags.oneway === 'yes' || tags.oneway === '-1' || ['roundabout', 'circular'].includes(tags.junction);
  const speed = tags[`maxspeed:${own}`] ?? tags.maxspeed;
  const total = numberIn(tags.lanes);
  const lanes = numberIn(tags[`lanes:${own}`]) ?? (oneway ? total : total && total % 2 === 0 && !tags['lanes:forward'] && !tags['lanes:backward'] ? total / 2 : undefined);
  const lists = ['bus', 'psv'].map((k) => tags[`${k}:lanes:${own}`] ?? (oneway ? tags[`${k}:lanes`] : undefined));
  const counts = ['bus', 'psv'].map((k) => tags[`lanes:${k}:${own}`] ?? (oneway ? tags[`lanes:${k}`] : undefined));
  const side = tags[`busway:${forward ? 'right' : 'left'}`] ?? tags['busway:both'] ?? (oneway ? tags.busway : undefined);
  return { limit: speed === 'walk' || speed === 'DE:walk' ? 7 : numberIn(speed), lanes, bus: lists.some((l) => l?.split('|').includes('designated')) || counts.some((c) => Number(c) > 0) || side === 'lane' };
}
/** Points along a line, one for every ten metres; each stands for `metres`. */
function samples(line, more) {
  const all = [];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    const metres = far(a, b);
    if (metres < 0.01) continue;
    const n = Math.max(1, Math.round(metres / STEP));
    const [dx, dz] = [(b.x - a.x) / metres, (b.z - a.z) / metres];
    for (let m = 0; m < n; m++) all.push({ x: a.x + (b.x - a.x) * ((m + 0.5) / n), z: a.z + (b.z - a.z) * ((m + 0.5) / n), dx, dz, metres: metres / n, ...more });
  }
  return all;
}

// ---------- the simulator
const { server, game, streets, town } = await openCity();
const { network } = town;
log('simulator:', network.roads.length, 'roads');

// ---------- the comparison
const squares = new Map();
const CATEGORIES = [];
const findings = [];
const FIELDS = ['expected', 'right', 'joined', 'misplaced', 'wrong', 'missing', 'duplicate', 'withoutSource'];
/** `byRule`: without a source, the game invents some of it. */
function category(name, unit, note, { source = true, byRule = false } = {}) {
  const c = { name, unit, note, source, byRule, totals: Object.fromEntries(FIELDS.map((f) => [f, 0])), cells: new Map(), offsets: [] };
  CATEGORIES.push(c);
  return c;
}
function count(c, field, p, n = 1, finding = null) {
  const key = keyOf(p);
  squares.set(key, true);
  let cell = c.cells.get(key);
  if (!cell) c.cells.set(key, (cell = Object.fromEntries(FIELDS.map((f) => [f, 0]))));
  cell[field] += n;
  c.totals[field] += n;
  if (finding) findings.push([c.name, field, Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, ...finding]);
}

/**
 * Pairs by place and kind, the nearest first, each thing once. A mapped thing without a partner is `joined` when the game has one that
 * already belongs to a neighbour, and `missing` otherwise. A thing of the game without a partner is a `duplicate` beside another one of its kind.
 */
function matchPoints(c, wanted, there, { within, exact, same = 0.5, kinds = false, sizes = false, apart = false }) {
  const near = new Near(there, within);
  const list = [];
  for (const w of wanted) {
    count(c, 'expected', w);
    for (const t of near.at(w, within)) list.push({ w, t, d: far(w, t), kind: w.kind === t.kind });
  }
  for (const isKind of kinds ? [true, false] : [true]) {
    for (const { w, t, d, kind } of list.filter((l) => l.kind === isKind).sort((a, b) => a.d - b.d)) {
      if (w.mate || t.mate) continue;
      [w.mate, t.mate] = [t, w];
      c.offsets.push(d);
      const isWrong = !kind || (sizes && Math.abs(t.area - w.area) > w.area * 0.2);
      count(c, isWrong ? 'wrong' : d > exact ? 'misplaced' : 'right', w, 1, isWrong || d > exact ? [w.id, w.kind, Math.round(d * 10) / 10, t.kind] : null);
    }
  }
  const mated = new Near(there.filter((t) => t.mate), Math.max(within, same));
  for (const w of wanted) if (!w.mate) {
    const isJoined = !sizes && !apart && [...mated.at(w, within)].some((t) => kinds || t.kind === w.kind);
    count(c, isJoined ? 'joined' : 'missing', w, 1, isJoined ? null : [w.id, w.kind]);
  }
  for (const t of there) if (!t.mate) {
    const isTwice = [...mated.at(t, same)].some((o) => o.kind === t.kind);
    count(c, isTwice ? 'duplicate' : 'withoutSource', t, 1, isTwice ? ['', t.kind] : null);
  }
}

// Streets: every ten metres
{
  const reach = 30;
  const source = streetsOf.flatMap((w) => samples(w.line, { id: w.id, name: w.tags.name ?? '', way: w, oneway: ['yes', '-1'].includes(w.tags.oneway) || ['roundabout', 'circular'].includes(w.tags.junction) }));
  const own = network.roads.flatMap((road) => {
    let along = 0;
    return samples(road.path.points, { road, name: road.name }).map((s) => {
      const at = along + s.metres / 2;
      along += s.metres;
      return { ...s, along: at };
    });
  });
  const [nearSource, nearOwn] = [new Near(source, reach), new Near(own, reach)];
  const alike = (a, b) => Math.abs(a.dx * b.dx + a.dz * b.dz) > 0.85;
  /** Metres beside the direction of the other sample: the distance along the street says nothing. */
  const beside = (p, s) => Math.abs((p.x - s.x) * s.dz - (p.z - s.z) * s.dx);
  const nearest = (grid, p, fits) => {
    let best = null;
    for (const s of grid.at(p, reach)) {
      if (!alike(p, s) || !fits(s)) continue;
      const cost = far(p, s);
      if (!best || cost < best.cost) best = { s, cost, d: beside(p, s) };
    }
    return best;
  };
  const roads = category('roads', 'm', 'Streets for cars that the importer wants. Right: at most 8 m beside the original. Joined: one side of an avenue whose two sides are one street here. Wrong: another or no name.');
  for (const p of source) {
    count(roads, 'expected', p, p.metres);
    const same = nearest(nearOwn, p, (s) => s.name === p.name);
    const any = same ?? nearest(nearOwn, p, (s) => far(p, s) < 10);
    const field = !any ? 'missing' : !same ? 'wrong' : p.oneway && !same.s.road.oneway ? 'joined' : same.d > 8 ? 'misplaced' : 'right';
    if (same) roads.offsets.push(same.d);
    count(roads, field, p, p.metres, field === 'missing' || field === 'misplaced' ? [p.id, p.name, same ? Math.round(same.d * 10) / 10 : ''] : null);
  }
  for (const p of own) {
    const twin = nearest(nearOwn, p, (s) => s.road !== p.road && s.name === p.name && !s.road.links[0].to.arms.some((a) => a.out.road === p.road) && !s.road.links[0].from.arms.some((a) => a.out.road === p.road));
    if (twin && twin.d < 8) count(roads, 'duplicate', p, p.metres, ['', p.name]);
    else if (!nearest(nearSource, p, () => true)) count(roads, 'withoutSource', p, p.metres);
  }

  const lanes = category('lanes', 'm', 'Metres of each open direction where the source has a clear number of lanes; the game knows one or two. Wrong: another number.', { byRule: true });
  const limits = category('speed limits', 'm', 'Metres of each open direction where the source has a number; without one, the game follows a rule. Wrong: another number (walking pace counts as 7 to 10 km/h).', { byRule: true });
  const buses = category('bus lanes', 'm', 'Metres of a direction with a bus lane in the source.');
  const limitAt = (link, s) => link.limits.reduce((v, [from, limit]) => (s >= from ? limit : v), link.limits[0][1]);
  for (const p of own) for (const link of p.road.links) {
    if (p.road.closed || (p.road.oneway && link !== p.road.links[0])) continue;
    const isForth = link === p.road.links[0];
    const sign = isForth ? 1 : -1;
    // The original for a driver in this direction: on an avenue, the side on the right
    let best = null;
    for (const s of nearSource.at(p, reach)) {
      if (s.name !== p.name || !alike(p, s)) continue;
      const along = (s.dx * p.dx + s.dz * p.dz) * sign > 0;
      const isBack = s.way.tags.oneway === '-1';
      if (s.oneway && along === isBack) continue;
      const d = far(p, s);
      if (!best || d < best.d) best = { d, tags: directionOf(s.way.tags, along), id: s.id };
    }
    const at = isForth ? p.along : link.path.length - p.along;
    for (const [c, wanted, has] of [[lanes, best?.tags.lanes, link.lanes.length], [limits, best?.tags.limit, limitAt(link, at)]]) {
      if (wanted === undefined) { count(c, 'withoutSource', p, p.metres); continue; }
      count(c, 'expected', p, p.metres);
      const fits = wanted === has || (c === limits && wanted <= 10 && has <= 10);
      count(c, fits ? 'right' : 'wrong', p, p.metres, fits ? null : [best.id, p.name, wanted, has]);
    }
    const lane = game.busLaneOf(link);
    const has = !!lane && at >= lane.from && at <= lane.to;
    if (best?.tags.bus) {
      count(buses, 'expected', p, p.metres);
      count(buses, has ? 'right' : 'missing', p, p.metres, has ? null : [best.id, p.name]);
    } else if (has) count(buses, 'withoutSource', p, p.metres);
  }
}
log('streets compared');

const byLife = points.filter((p) => p.isLife);
const nodes = points.filter((p) => !p.isLife);
const isIndoor = (t) => t.indoor === 'yes' || t.location === 'underground' || (parseFloat(t.level) < 0);

{ // Lights: the points of one junction are one place
  const lights = nodes.filter((p) => p.tags.highway === 'traffic_signals' && (onStreets.has(p.id) || (skip('signals', 'not on a street of the game'), false)));
  const groups = [];
  const near = new Near(lights, 30);
  for (const first of lights) {
    if (first.group) continue;
    const group = [first];
    first.group = group;
    for (const p of group) for (const q of near.at(p, 25)) if (!q.group) { q.group = group; group.push(q); }
    groups.push(group);
  }
  const wanted = groups.map((g) => ({ id: g[0].id, kind: 'light', x: g.reduce((s, p) => s + p.x, 0) / g.length, z: g.reduce((s, p) => s + p.z, 0) / g.length }));
  const there = [...network.nodes.filter((n) => n.arms.some((a) => a.in.arrival.control === 'light')), ...[...fords()].filter((f) => f.hasLights && !f.node)].map(({ x, z }) => ({ x, z, kind: 'light' }));
  matchPoints(category('signals', 'places', `Junctions and crossings with traffic lights; ${lights.length} points of the source, those within 25 m of each other are one place. Programs are not in the source.`), wanted, there, { within: 40, exact: 20, same: 25 });
}
function* fords() {
  const seen = new Set();
  for (const road of network.roads) for (const f of town.fords?.on?.(road) ?? town.fords?.near(road.path.pose(road.path.length / 2), road.path.length / 2 + 5) ?? []) if (!seen.has(f)) { seen.add(f); yield f; }
}
{
  const kindOf = (t) => {
    const lights = t.crossing === 'traffic_signals' || t['crossing:signals'] === 'yes';
    if (lights) return 'lights';
    if (t['crossing:markings'] === 'zebra' || t.crossing === 'zebra' || t.crossing_ref === 'zebra') return 'zebra';
    return 'marked';
  };
  const wanted = nodes.filter((p) => p.tags.highway === 'crossing').filter(({ id, tags: t }) => {
    const reason = !onStreets.has(id) ? 'not on a street of the game' : t.crossing === 'no' ? 'no crossing' : t.crossing === 'unmarked' || t['crossing:markings'] === 'no' || t.crossing === 'informal' ? 'without markings' : !t.crossing && !t['crossing:markings'] && !t.crossing_ref ? 'kind unknown' : null;
    if (reason) skip('crossings', reason);
    return !reason;
  }).map((p) => ({ id: p.id, x: p.x, z: p.z, kind: kindOf(p.tags) }));
  const there = [...town.crossings.map((c) => ({ x: c.x, z: c.z, kind: 'zebra' })), ...[...fords()].map((f) => ({ x: f.x, z: f.z, kind: f.hasLights ? 'lights' : 'marked' }))];
  matchPoints(category('crossings', 'places', 'Marked crossings on streets of the game: zebra, with lights, or other markings ("uncontrolled" without more says only that there are some). Joined: the second half of an avenue. Wrong: another kind.'), wanted, there, { within: 25, exact: 10, same: 10, kinds: true });
}
{
  const kindOf = (t) => (t.highway === 'stop' || /DE:206/.test(t.traffic_sign) ? 'stop' : t.highway === 'give_way' || /DE:205/.test(t.traffic_sign) ? 'yield' : null);
  const wanted = nodes.filter((p) => kindOf(p.tags) && (onStreets.has(p.id) || (skip('signs', 'not on a street of the game'), false))).map((p) => ({ id: p.id, x: p.x, z: p.z, kind: kindOf(p.tags) }));
  const there = network.links.filter((l) => ['stop', 'yield'].includes(l.arrival.control) && game.isAllowed(l) && l.to.arms.length > 2)
    .map((l) => ({ kind: l.arrival.control, ...(({ x, z }) => ({ x, z }))(l.path.beside(Math.max(0, l.path.length - l.to.reach - 0.6), 0)) }));
  matchPoints(category('signs', 'signs', 'Only stop and give-way signs: the source has no points for other signs. Most give-way signs of the game follow from the kind of the streets.', { byRule: true }), wanted, there, { within: 35, exact: 15, same: 5, kinds: true });
}
const areaOf = (s) => s.reduce((sum, p, k) => sum + p.x * s[(k + 1) % s.length].z - s[(k + 1) % s.length].x * p.z, 0) / 2;
function centreOf(s) {
  const o = s[0];
  let [a, x, z] = [0, 0, 0];
  s.forEach((p, k) => {
    const q = s[(k + 1) % s.length];
    const c = (p.x - o.x) * (q.z - o.z) - (q.x - o.x) * (p.z - o.z);
    a += c;
    x += c * (p.x + q.x - 2 * o.x);
    z += c * (p.z + q.z - 2 * o.z);
  });
  return Math.abs(a) < 1e-6 ? { ...o, area: 0 } : { x: o.x + x / (3 * a), z: o.z + z / (3 * a), area: Math.abs(a) / 2 };
}
const tiles = streets.squares.map(read);
{
  const wanted = [];
  for (const { id, tags, rings, holes } of outlines) {
    if (['roof', 'bridge', 'no', 'ruins', 'construction'].includes(tags.building) || tags.location === 'underground') { skip('buildings', `building=${tags.building}`.replace('building=yes', 'underground')); continue; }
    if (holes) skip('buildings', 'courtyards that are filled in the game', holes);
    for (const ring of rings) {
      const c = centreOf(ring);
      if (c.area < 12) skip('buildings', 'smaller than 12 square metres');
      else wanted.push({ id, kind: id % 1000, ...c });
    }
  }
  const there = tiles.flatMap(({ blocks }) => blocks.map(([, , kind, ...outline]) => ({ kind, ...centreOf(pairs(outline)) })));
  const same = new Near(there, 5);
  let twins = 0;
  for (const b of there) for (const o of same.at(b, 0.5)) if (o !== b && Math.abs(o.area - b.area) < b.area * 0.05) twins++;
  const c = category('buildings', 'outlines', 'Paired by the middle of the outline and three digits of the number in the source. Right: moved at most 2 m. Wrong: the area differs by more than 20%. Heights and roofs are not compared.');
  matchPoints(c, wanted, there, { within: 15, exact: 2, same: 0.5, sizes: true });
  c.twins = twins / 2;
}
log('buildings compared');

// ---------- points of the layers, compared with what is drawn if that is known, otherwise with the files
const life = read('life'), details = read('details');
const files = readdirSync(out).filter((f) => /^drawn-\d+-\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`${out}/${f}`, 'utf8')));
const isDrawn = files.length > 0 && files.length === files[0].parts;
const at = (list) => list.map(([x, z]) => ({ x: x / 10, z: z / 10, kind: '' }));
const inFiles = { trees: details.trees, lamps: life.lamps, benches: life.benches, bins: life.bins, bikes: life.bikes, bollards: life.bollards, shelters: [...life.shelters, ...life.stops.filter((s) => s[3] & 1)], stops: [...life.stops, ...details.stops.map(([, x, z]) => [x, z])] };
const things = (kind) => (isDrawn ? at(files.flatMap((f) => f.drawn[kind])) : at(inFiles[kind]));
const level = isDrawn ? 'Compared with what is drawn.' : 'Compared with the map files; some of it is not drawn for want of room.';
/** The picture leaves out furniture that is farther than this from all roads: IN_SIGHT in src/render/town/furniture/room.ts. */
const IN_SIGHT = 80;
const layer = (name, kind, fits, options, note = '', more = {}) => {
  const wanted = (kind === 'trees' ? nodes : byLife).filter((p) => {
    if (!fits(p.tags, p)) return false;
    const reason = isIndoor(p.tags) ? 'inside or below ground' : isDrawn && kind !== 'trees' && !network.roadsNear(p, IN_SIGHT).size ? 'far from all streets, not drawn' : null;
    if (reason) skip(name, reason);
    return !reason;
  }).map(({ id, x, z }) => ({ id, x, z, kind: '' }));
  const c = category(name, 'things', `${level} ${note}`.trim(), more);
  matchPoints(c, wanted, things(kind), options);
  // Why is it not drawn? Most of it stands where the wider streets of the game are.
  for (const w of wanted) if (!w.mate) {
    const { road, far: away } = network.locate(w);
    const why = network.onRoad(w) || network.junctionAt(w) ? 'on the road of the game' : away < road.half + 1.2 ? 'less than 1.2 m from its kerb' : 'no room for another reason';
    (c.why ??= {})[why] = (c.why[why] ?? 0) + 1;
  }
  const inMap = new Near(at(inFiles[kind]), options.within);
  c.inFiles = wanted.filter((w) => [...inMap.at(w, options.within)].length).length;
};
/** Two bollards beside each other are two things: a neighbour does not stand for a missing one. */
const SMALL = { within: 3.5, exact: 1, same: 0.4, apart: true };
layer('trees', 'trees', (t) => t.natural === 'tree', SMALL, 'Woods and courtyards get more trees by rule, which are not counted.', { byRule: true });
layer('lamps', 'lamps', (t) => t.highway === 'street_lamp', SMALL, 'Streets without mapped lamps get invented ones, which are not counted.', { byRule: true });
layer('benches', 'benches', (t) => t.amenity === 'bench', SMALL);
layer('bins', 'bins', (t) => t.amenity === 'waste_basket', SMALL);
layer('bicycle stands', 'bikes', (t) => t.amenity === 'bicycle_parking', { within: 8, exact: 3, same: 2 }, 'One place with stands is one thing.');
layer('bollards', 'bollards', (t) => t.barrier === 'bollard', SMALL);
{
  // A shelter has its own element, or it is only a tag of the stop or of the platform.
  const own = byLife.filter((p) => p.tags.amenity === 'shelter' && p.tags.shelter_type === 'public_transport');
  const tagged = byLife.filter((p) => p.tags.shelter === 'yes' && (p.tags.highway === 'bus_stop' || p.tags.public_transport === 'platform' || p.tags.railway === 'platform')).sort((a, b) => Number(b.tags.highway === 'bus_stop') - Number(a.tags.highway === 'bus_stop'));
  for (const p of tagged) if (!own.some((q) => Math.abs(q.x - p.x) < 14 && far(p, q) < 14)) own.push(p);
  const known = new Set(own);
  layer('shelters', 'shelters', (_, p) => known.has(p), { within: 15, exact: 5, same: 3 }, 'Shelters of public transport, and stops and platforms that have one by their tags.');
}
layer('stops', 'stops', (t) => (t.highway === 'bus_stop' || t.railway === 'tram_stop') && t.name, { within: 35, exact: 5, same: 5 }, 'Signs of bus and tram stops. Trams have one point on the rails for a sign beside them, so up to 35 m belong together.');
{
  const c = category('tram tracks', 'm', hasTracks ? '' : 'The extracts on this computer have no railway lines, so the tracks of the game cannot be checked. Their source was asked for once and not kept.', { source: hasTracks });
  const lines = [...details.tram, ...details.light_rail].map((l) => pairs(l, 10, 1));
  for (const line of lines) for (const p of samples(line)) count(c, 'withoutSource', p, p.metres);
}
await server.close();
log('compared');

// ---------- the state of each square
const STATES = ['checked against the source', 'partly', 'estimated', 'no source'];
/** Shares that count as agreement */
const GOOD = 0.95, FALSE = 0.05;
function stateOf(c, cell) {
  if (!c.source) return 3;
  if (cell.expected <= 0) return c.byRule || cell.withoutSource || cell.duplicate ? 2 : null;
  return cell.right >= GOOD * cell.expected && cell.duplicate <= FALSE * cell.expected ? 0 : 1;
}
const result = {};
const sums = STATES.map(() => 0);
for (const key of [...squares.keys()].sort()) {
  const row = CATEGORIES.map((c) => {
    const cell = c.cells.get(key);
    if (!cell) return 0;
    const state = stateOf(c, cell);
    return state === null ? 0 : [state, ...FIELDS.map((f) => Math.round(cell[f]))];
  });
  const known = row.filter((r) => r && r[0] < 2);
  // The share of each category counts the same, so that thousands of trees do not hide one missing light.
  const share = known.length ? known.reduce((s, r) => s + (r[2] + r[3] / 2) / Math.max(1, r[1]), 0) / known.length : null;
  const state = known.length ? (known.every((r) => r[0] === 0) ? 0 : 1) : row.some((r) => r && r[0] === 2) ? 2 : 3;
  sums[state]++;
  result[key] = [state, share === null ? null : Math.min(100, Math.round(share * 100)), ...row];
}
const median = (list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : null);
const summary = CATEGORIES.map((c) => ({ name: c.name, unit: c.unit, note: c.note, source: c.source, ...Object.fromEntries(FIELDS.map((f) => [f, Math.round(c.totals[f])])), medianOffset: c.offsets.length ? +median(c.offsets).toFixed(2) : null,
  squares: STATES.map((_, s) => [...c.cells.values()].filter((cell) => stateOf(c, cell) === s).length), ...(c.inFiles !== undefined && { inFiles: c.inFiles }), ...(c.twins && { twins: c.twins }), ...(c.why && isDrawn && { why: c.why }) }));
writeFileSync(`${out}/coverage.json`, JSON.stringify({
  notice: 'OpenStreetMap is the reference, not reality. © OpenStreetMap contributors, ODbL 1.0', dates: [...new Set(Object.values(dates))].filter(Boolean).sort(), drawn: isDrawn, square: SQUARE, origin: ORIGIN, states: STATES, fields: ['state', ...FIELDS], leftOut, categories: summary,
  // state, share in percent, then one entry for each category; 0 where there is nothing
  squares: result }) + '\n');
writeFileSync(`${out}/findings.jsonl`, findings.map((f) => JSON.stringify(f)).join('\n') + '\n');

// ---------- the summary
const n = (v) => v.toLocaleString('en');
const part = (v, c) => (c.expected ? `${((v / c.expected) * 100).toFixed(1)}%` : '–');
const worst = Object.entries(result).filter(([, r]) => r[1] !== null).map(([key, r]) => ({ key, share: r[1], things: r.slice(2).reduce((s, x) => s + (x ? x[1] : 0), 0) })).filter((w) => w.things > 300).sort((a, b) => a.share - b.share).slice(0, 12);
writeFileSync(`${out}/coverage.md`, `# The simulator compared with OpenStreetMap

**OpenStreetMap is the reference here, not reality.** What nobody has mapped cannot be missed, and what is mapped wrongly counts as right.
No place was compared with a survey, a photograph or the street. Extracts of ${[...new Set(Object.values(dates))].filter(Boolean).sort().join(' and ')}. ${isDrawn ? 'Trees and street furniture are those that are drawn.' : 'Trees and street furniture are those in the map files.'}

| Category | Unit | Expected | Right | Joined | Misplaced | Wrong | Missing | Duplicate | Without source | Median distance | Squares: checked / partly / estimated |
|---|---|---|---|---|---|---|---|---|---|---|---|
${summary.map((c) => (c.source ? `| ${c.name} | ${c.unit} | ${n(c.expected)} | ${n(c.right)} (${part(c.right, c)}) | ${n(c.joined)} | ${n(c.misplaced)} | ${n(c.wrong)} | ${n(c.missing)} (${part(c.missing, c)}) | ${n(c.duplicate)} | ${n(c.withoutSource)} | ${c.medianOffset === null ? '–' : `${c.medianOffset} m`} | ${c.squares.slice(0, 3).join(' / ')} |` : `| ${c.name} | ${c.unit} | no source | – | – | – | – | – | – | ${n(c.withoutSource)} | – | ${c.squares[3]} without source |`)).join('\n')}

${summary.map((c) => `- **${c.name}**: ${c.note}${c.inFiles !== undefined && isDrawn ? ` In the map files: ${n(c.inFiles)} of ${n(c.expected)}.` : ''}${c.why && isDrawn ? ` Without a partner: ${Object.entries(c.why).map(([w, m]) => `${n(m)} ${w}`).join(', ')}.` : ''}${c.twins ? ` ${n(c.twins)} pairs of the same outline lie on each other.` : ''}`).join('\n')}

Squares of ${SQUARE} m: ${STATES.map((s, k) => `${sums[k]} ${s}`).join(', ')}. "Checked" means that at least ${GOOD * 100}% agree and at most ${FALSE * 100}% are double, in every category that the source has there.

## Left out on purpose

${Object.entries(leftOut).map(([k, v]) => `- ${k}: ${Object.entries(v).map(([r, m]) => `${r}: ${n(m)}`).join('; ')}`).join('\n')}

## Squares with the lowest share

| Square | Middle (latitude, longitude) | Share |
|---|---|---|
${worst.map(({ key, share }) => { const [i, j] = key.split('_').map(Number); const g = geo({ x: (i + 0.5) * SQUARE, z: (j + 0.5) * SQUARE }); return `| ${key} | ${g.lat.toFixed(4)}, ${g.lon.toFixed(4)} | ${share}% |`; }).join('\n')}
`);
function geo({ x, z }) {
  const one = place({ lat: ORIGIN.lat + 1, lon: ORIGIN.lon + 1 });
  return { lat: ORIGIN.lat + z / one.z, lon: ORIGIN.lon + x / one.x };
}

// ---------- the heat map: one large picture of all categories, and a small one for each
const GREY = '#b9bcc2', RULE = '#c9b6e4';
const RAMP = ['#a50f15', '#de4a2d', '#f79a4b', '#f5d76e', '#a9cf7a', '#3f9a5a'];
const LIMITS = [50, 65, 80, 90, 95];
const colourOf = (state, share) => (state === 3 ? GREY : state === 2 ? RULE : RAMP[LIMITS.filter((l) => share >= l).length]);
const cells = Object.entries(result).map(([key, r]) => [...key.split('_').map(Number), r]);
const [left, right, top, bottom] = [Math.min(...cells.map((c) => c[0])), Math.max(...cells.map((c) => c[0])) + 1, Math.min(...cells.map((c) => c[1])), Math.max(...cells.map((c) => c[1])) + 1];
const [wide, high] = [right - left, bottom - top];
/** All squares of one colour are one path, which keeps the file small. */
function drawing(pick) {
  const byColour = new Map();
  for (const [i, j, r] of cells) {
    const colour = pick(r);
    if (colour) byColour.set(colour, `${byColour.get(colour) ?? ''}M${i - left} ${j - top}h1v1h-1z`);
  }
  return [...byColour].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join('');
}
const BIG = 11, TINY = 3, COLUMNS = 4, GAP = 24;
const [bigW, bigH, tinyW, tinyH] = [wide * BIG, high * BIG, wide * TINY, high * TINY];
const [width, rows] = [Math.max(bigW, COLUMNS * (tinyW + GAP)) + 2 * GAP, Math.ceil(CATEGORIES.length / COLUMNS)];
const height = 110 + bigH + rows * (tinyH + 40) + GAP;
const key = [...RAMP.map((c, k) => [c, k === 0 ? 'below 50%' : k === RAMP.length - 1 ? '95% and more' : `${LIMITS[k - 1]} to ${LIMITS[k]}%`]), [RULE, 'by rule only'], [GREY, 'no source']];
writeFileSync(`${out}/coverage.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="system-ui,sans-serif" font-size="13" fill="#20242b"><rect width="100%" height="100%" fill="#fff"/>
<text x="${GAP}" y="28" font-size="19" font-weight="600">How far the simulator agrees with OpenStreetMap, in squares of ${SQUARE} m</text>
<text x="${GAP}" y="48">OpenStreetMap is the reference, not reality. Mean share over all categories that are mapped in a square. © OpenStreetMap contributors</text>
${key.map(([c, text], k) => `<rect x="${GAP + k * 118}" y="62" width="13" height="13" fill="${c}"/><text x="${GAP + 18 + k * 118}" y="73" font-size="11">${text}</text>`).join('')}
<g transform="translate(${GAP} 92) scale(${BIG})">${drawing((r) => colourOf(r[0], r[1]))}</g>
${CATEGORIES.map((c, k) => `<g transform="translate(${GAP + (k % COLUMNS) * (tinyW + GAP)} ${122 + bigH + Math.floor(k / COLUMNS) * (tinyH + 40)})"><text y="-6">${c.name}</text><g transform="scale(${TINY})">${drawing((r) => { const e = r[k + 2]; return e ? colourOf(e[0], ((e[2] + e[3] / 2) / Math.max(1, e[1])) * 100) : null; })}</g></g>`).join('\n')}
</svg>
`);
for (const c of summary) log(c.name.padEnd(15), FIELDS.map((f) => `${f} ${c[f]}`).join(' | '), '| median', c.medianOffset, '| squares', c.squares.join('/'), c.inFiles ?? '', c.twins ?? '', JSON.stringify(c.why ?? ''));
log('left out', JSON.stringify(leftOut));
log('squares', squares.size, STATES.map((s, k) => `${s} ${sums[k]}`).join(', '), '| findings', findings.length, '|', Math.round(process.memoryUsage().rss / 1e6), 'MB', isDrawn ? 'drawn' : 'files only');
process.exit();
