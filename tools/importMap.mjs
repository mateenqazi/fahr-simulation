// Turns a file from OpenStreetMap into a town for the game:
//   node tools/importMap.mjs data/frankfurt-osm.json src/core/town/frankfurt.json
// What the game cannot do (several lanes, turn restrictions, very short roads) is simplified here.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , from, to] = process.argv;
const { elements } = JSON.parse(readFileSync(from, 'utf8'));
const HALF_ROAD = 4;
const CORNER = 5;
const FULL = Math.PI * 2;
const log = (...a) => console.log(...a);

// ---------- places in metres: x to the east, z to the south
const ORIGIN = { lat: 50.1185, lon: 8.663 };
const phi = (ORIGIN.lat * Math.PI) / 180;
const PER_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const PER_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const place = ({ lat, lon }) => ({ x: (lon - ORIGIN.lon) * PER_LON, z: -(lat - ORIGIN.lat) * PER_LAT });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const lengthOf = (points) => points.reduce((sum, p, k) => (k ? sum + dist(points[k - 1], p) : 0), 0);
const headingOf = (a, b) => Math.atan2(b.x - a.x, a.z - b.z);
const between = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** The nearest point of a line, and how far it is along the line */
function nearestOn(points, p) {
  let best = { far: Infinity, along: 0, x: 0, z: 0, side: 0 };
  let start = 0;
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]];
    const long = dist(a, b) || 1e-9;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / long ** 2));
    const q = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    const far = dist(p, q);
    if (far < best.far) best = { far, along: start + t * long, ...q };
    start += long;
  }
  return best;
}

/** Leaves out points that change a line by less than `most` metres */
function simplify(points, most) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  let [far, at] = [0, 0];
  for (let k = 1; k < points.length - 1; k++) {
    const d = nearestOn([a, b], points[k]).far;
    if (d > far) [far, at] = [d, k];
  }
  if (far <= most) return [a, b];
  return [...simplify(points.slice(0, at + 1), most).slice(0, -1), ...simplify(points.slice(at), most)];
}

// ---------- streets
const RANK = { primary: 5, secondary: 4, tertiary: 3, unclassified: 1, residential: 1 };
const ways = elements.filter((e) => e.type === 'way' && RANK[(e.tags.highway ?? '').replace('_link', '')]);
const uses = new Map();
for (const w of ways) w.nodes.forEach((n, k) => uses.set(n, (uses.get(n) ?? 0) + (k === 0 || k === w.nodes.length - 1 ? 1 : 2)));

/** Junctions by number, and the streets between them */
const nodes = new Map();
let edges = [];
for (const w of ways) {
  const { tags } = w;
  const points = w.geometry.map(place);
  const ids = [...w.nodes];
  if (tags.oneway === '-1') [points, ids].forEach((list) => list.reverse());
  let first = 0;
  for (let k = 1; k < ids.length; k++) {
    if (k < ids.length - 1 && uses.get(ids[k]) === 2 && ids.indexOf(ids[k]) === k) continue;
    const [a, b] = [ids[first], ids[k]];
    nodes.set(a, points[first]);
    nodes.set(b, points[k]);
    edges.push({
      a, b, points: points.slice(first, k + 1), oneway: ['yes', '-1'].includes(tags.oneway), name: tags.name ?? '',
      limit: Number(tags.maxspeed) || (tags.highway === 'residential' ? 30 : 50), rank: RANK[tags.highway.replace('_link', '')],
    });
    first = k;
  }
}
const total = () => `${edges.length} roads, ${new Set(edges.flatMap((e) => [e.a, e.b])).size} junctions, ${(edges.reduce((s, e) => s + lengthOf(e.points), 0) / 1000).toFixed(1)} km`;
log('in the file:', total());

const at = (n) => edges.filter((e) => e.a === n || e.b === n);
const turned = (e) => ({ ...e, a: e.b, b: e.a, points: [...e.points].reverse() });

/** Two streets with their pavements need this distance in metres. */
const APART = 2 * HALF_ROAD + 2 * 3.8;

/** Places where a street turns around a corner. They stay junctions of two roads. */
const corners = new Set();

/** Cuts streets at real corners: more than 46 degrees within a few metres */
function cutCorners() {
  const before = corners.size;
  for (let again = true; again; ) {
    again = false;
    for (const e of edges) {
      const p = simplify(e.points, 1.5);
      for (let k = 1; k < p.length - 1 && !again; k++) {
        let m = k;
        while (m + 1 < p.length - 1 && dist(p[m], p[m + 1]) < 15) m++;
        const turn = Math.abs(between(headingOf(p[k - 1], p[k]), headingOf(p[m], p[m + 1])));
        if (turn < 0.8) { k = m; continue; }
        // The place where the lines before and behind the corner meet
        const [a, b, c, d] = [p[k - 1], p[k], p[m], p[m + 1]];
        const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
        const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / cross;
        const meet = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        const middle = { x: (b.x + c.x) / 2, z: (b.z + c.z) / 2 };
        // Not so far outside that the corner touches another street
        const others = edges.filter((o) => o !== e && o.a !== e.a && o.b !== e.b && o.a !== e.b && o.b !== e.a);
        const space = (q) => Math.min(APART + 3, ...others.map((o) => nearestOn(o.points, q).far));
        const half = { x: (meet.x + middle.x) / 2, z: (meet.z + middle.z) / 2 };
        const inner = { x: 3 * middle.x - 2 * half.x, z: 3 * middle.z - 2 * half.z };
        const place = (dist(meet, middle) < 16 ? [meet, half, middle, inner] : [middle]).reduce((best, q) => (space(q) > space(best) + 0.01 ? q : best));
        const [first, second] = [[...p.slice(0, k), place], [place, ...p.slice(m + 1)]];
        if (lengthOf(first) < 34 || lengthOf(second) < 34) { k = m; continue; }
        const id = `corner ${corners.size + 1}`;
        nodes.set(id, place);
        corners.add(id);
        edges = [...edges.filter((o) => o !== e), { ...e, b: id, points: first }, { ...e, a: id, points: second }];
        again = true;
      }
      if (again) break;
    }
  }
  return corners.size > before;
}

/** Joins two pieces of the same street where nothing else meets */
function joinPieces() {
  for (const n of new Set(edges.flatMap((e) => [e.a, e.b]))) {
    if (corners.has(n)) continue;
    const here = at(n);
    if (here.length !== 2 || here[0] === here[1]) continue;
    let [one, two] = here;
    if (one.oneway !== two.oneway) continue;
    if (!one.oneway) {
      if (one.b !== n) one = turned(one);
      if (two.a !== n) two = turned(two);
    } else if (one.b !== n) [one, two] = [two, one];
    if (one.b !== n || two.a !== n || one.a === two.b) continue;
    const long = lengthOf(one.points) >= lengthOf(two.points) ? one : two;
    edges = edges.filter((e) => !here.includes(e));
    edges.push({ ...long, a: one.a, b: two.b, points: [...one.points, ...two.points.slice(1)] });
    return true;
  }
  return false;
}

/** Junctions that lie very close together become one */
function mergeShort(least) {
  const short = edges.filter((e) => e.a !== e.b).map((e) => ({ e, long: dist(nodes.get(e.a), nodes.get(e.b)) })).sort((x, y) => x.long - y.long)[0];
  if (!short || short.long >= least) return false;
  mergeNodes(short.e);
  return true;
}
function mergeNodes({ a, b, name }) {
  const [p, q] = [nodes.get(a), nodes.get(b)];
  // The place of the more important junction stays.
  const weight = (n) => at(n).reduce((s, e) => s + e.rank, 0);
  const share = weight(b) / (weight(a) + weight(b));
  const middle = { x: p.x + (q.x - p.x) * share, z: p.z + (q.z - p.z) * share };
  nodes.set(a, middle);
  log(`  joined two junctions ${dist(p, q).toFixed(0)} m apart, ${name}`);
  edges = edges.map((e) => ({ ...e, a: e.a === b ? a : e.a, b: e.b === b ? a : e.b }))
    .filter((e) => e.a !== e.b || lengthOf(e.points) > 150)
    .map((e) => ({ ...e, points: e.points.map((r, k) => (k === 0 ? nodes.get(e.a) : k === e.points.length - 1 ? nodes.get(e.b) : r)) }));
}

/** Two lines of the same street side by side, one for each direction, become one street for both directions. */
function joinDirections() {
  for (const e of edges) {
    const f = edges.find((o) => o !== e && ((o.a === e.a && o.b === e.b) || (o.a === e.b && o.b === e.a)));
    if (!f || Math.max(...e.points.map((p) => nearestOn(f.points, p).far)) > 22) continue;
    log(`  joined both sides of ${e.name}`);
    edges = edges.filter((o) => o !== f);
    if (f.a !== e.a || !e.oneway || !f.oneway) e.oneway = false;
    return true;
  }
  return false;
}

/** The largest group of streets that belong together; the others are pieces at the edge of the file. */
function keepConnected() {
  const group = new Map();
  for (const n of nodes.keys()) {
    if (group.has(n)) continue;
    const seen = new Set([n]);
    for (const m of seen) at(m).forEach((e) => seen.add(e.a).add(e.b));
    seen.forEach((m) => group.set(m, seen));
  }
  const best = [...new Set(group.values())].sort((a, b) => edges.filter((e) => b.has(e.a)).length - edges.filter((e) => a.has(e.a)).length)[0];
  const before = edges.length;
  edges = edges.filter((e) => best.has(e.a));
  return edges.length < before;
}

/** Very short pieces at the edge of the file are not worth a barrier. */
function dropStubs(least) {
  const before = edges.length;
  edges = edges.filter((e) => !((at(e.a).length === 1 || at(e.b).length === 1) && lengthOf(e.points) < least));
  return edges.length < before;
}

/** Directions without a way back are closed. Everywhere else, nobody gets stuck. */
function closeDeadEnds() {
  // Each street has one or two directions: 0 as it is drawn, 1 back.
  const all = edges.flatMap((e) => (e.oneway ? [{ e, way: 0, from: e.a, to: e.b }] : [{ e, way: 0, from: e.a, to: e.b }, { e, way: 1, from: e.b, to: e.a }]));
  edges.forEach((e) => (e.shut = [false, e.oneway]));
  for (;;) {
    const links = all.filter((l) => !l.e.shut[l.way]);
    const next = links.map((l) => links.flatMap((m, k) => (l.to === m.from && l.e !== m.e ? [k] : [])));
    const before = links.map(() => []);
    next.forEach((list, k) => list.forEach((m) => before[m].push(k)));
    const reach = (graph, start) => {
      const seen = new Set([start]);
      for (const k of seen) graph[k].forEach((m) => seen.add(m));
      return seen;
    };
    let best = new Set();
    links.forEach((_, k) => {
      if (best.has(k)) return;
      const back = reach(before, k);
      const group = new Set([...reach(next, k)].filter((m) => back.has(m)));
      if (group.size > best.size) best = group;
    });
    // From these ones, one comes back to the large group.
    const good = reach(before, [...best][0]);
    if (good.size === links.length) return new Set([...best].map((k) => links[k].e));
    links.forEach((l, k) => { if (!good.has(k)) l.e.shut[l.way] = true; });
  }
}

/** The end of a closed street keeps its distance to all other streets. */
function shortenEnds() {
  let changed = false;
  for (const e of edges)
    for (const end of [e.a, e.b]) {
      if (at(end).length !== 1) continue;
      const points = end === e.b ? e.points : [...e.points].reverse();
      const others = edges.filter((o) => o !== e && o.a !== e.a && o.b !== e.b && o.a !== e.b && o.b !== e.a);
      const isFree = (p) => others.every((o) => nearestOn(o.points, p).far > APART + 2);
      let cut = 0;
      const last = () => points[points.length - 1];
      while (!isFree(last()) && lengthOf(points) > 32) {
        const long = dist(points[points.length - 2], last());
        if (long <= 2.01) points.pop();
        else points[points.length - 1] = { x: last().x + ((points[points.length - 2].x - last().x) * 2) / long, z: last().z + ((points[points.length - 2].z - last().z) * 2) / long };
        cut += 2;
      }
      if (!cut) continue;
      nodes.set(end, last());
      e.points = end === e.b ? points : points.reverse();
      changed = true;
    }
  return changed;
}

function tidy(least) {
  for (let again = true; again; ) {
    again = keepConnected();
    if (dropStubs(30)) again = true;
    while (joinDirections()) again = true;
    while (joinPieces()) again = true;
    if (cutCorners()) again = true;
    if (mergeShort(least)) again = true;
    if (shortenEnds()) again = true;
  }
}
tidy(26);
log('tidy:', total());

// ---------- the shape of each road: straight at the junctions, soft bends between them
const headingAt = (e, n) => (e.a === n ? headingOf(e.shape[0], e.shape[1]) : headingOf(e.shape[e.shape.length - 1], e.shape[e.shape.length - 2]));
function reachOf(n) {
  const headings = at(n).map((e) => (headingAt(e, n) + FULL) % FULL).sort((x, y) => x - y);
  let reach = HALF_ROAD;
  let least = Math.PI;
  headings.forEach((h, k) => {
    const angle = (headings[(k + 1) % headings.length] - h + FULL) % FULL || FULL;
    least = Math.min(least, angle);
    if (angle < Math.PI - 0.01) reach = Math.max(reach, (HALF_ROAD + CORNER) / Math.tan(angle / 2));
  });
  return { reach, least };
}
/** The same soft line as in the game (smooth in geometry.ts), for measuring */
function smooth(points) {
  const last = points.length - 1;
  if (last < 2) return points;
  const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  const cut = (c, n) => mix(points[c], points[n], Math.min(n === 0 || n === last ? 0.4 : 0.5, 16 / dist(points[c], points[n])));
  const out = [points[0]];
  for (let k = 1; k < last; k++) {
    const [a, c, b] = [cut(k, k - 1), points[k], cut(k, k + 1)];
    for (let n = 0; n <= 12; n++) out.push(mix(mix(a, c, n / 12), mix(c, b, n / 12), n / 12));
  }
  return [...out, points[last]];
}
/** Smallest radius that a car can drive with a pavement on the inner side */
const TIGHTEST = 9;
function tightest(line) {
  let worst = { radius: Infinity, at: 0 };
  let along = 0;
  for (let k = 1; k < line.length - 1; k++) {
    const [a, b, c] = [line[k - 1], line[k], line[k + 1]];
    along += dist(a, b);
    const change = Math.abs(between(headingOf(a, b), headingOf(b, c)));
    const radius = (dist(a, b) + dist(b, c)) / 2 / (change || 1e-9);
    if (radius < worst.radius) worst = { radius, at: along };
  }
  return worst;
}

/** Two corners of a street that follow each other closely become one: the place where the lines outside of them meet. */
function widen(e) {
  const { shape } = e;
  if (shape.length < 3) return false;
  const line = smooth(shape);
  const { radius, at: where } = tightest(line);
  if (radius >= TIGHTEST) return false;
  const places = shape.map((p) => nearestOn(line, p).along);
  const inner = shape.map((_, k) => k).slice(1, -1).sort((a, b) => Math.abs(places[a] - where) - Math.abs(places[b] - where));
  const [k] = inner;
  const mates = [k - 1, k + 1].filter((m) => m > 0 && m < shape.length - 1).sort((a, b) => dist(shape[k], shape[a]) - dist(shape[k], shape[b]));
  if (!mates.length) {
    // One corner with too little room beside it
    shape.splice(k, 1);
    return true;
  }
  const [m, n] = [Math.min(k, mates[0]), Math.max(k, mates[0])];
  const [a, b, c, d] = [shape[m - 1], shape[m], shape[n], shape[n + 1]];
  const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
  const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / (cross || 1e-9);
  const meet = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  const middle = { x: (b.x + c.x) / 2, z: (b.z + c.z) / 2 };
  shape.splice(m, 2, t > 1 && dist(meet, middle) < 14 ? meet : middle);
  return true;
}

for (let round = 0; ; round++) {
  if (round > 60) throw new Error('The roads do not fit');
  for (const e of edges) e.shape = simplify(e.points, 1.2);
  let changed = null;
  for (let again = true; again; ) {
    again = false;
    const reach = new Map([...new Set(edges.flatMap((e) => [e.a, e.b]))].map((n) => [n, reachOf(n).reach]));
    for (const e of edges) {
      const [ra, rb] = [reach.get(e.a), reach.get(e.b)];
      if (e.shape.length > 2 && dist(e.shape[0], e.shape[1]) < ra / 0.6 + 1) {
        e.shape.splice(1, 1);
        again = true;
      } else if (e.shape.length > 2 && dist(e.shape[e.shape.length - 1], e.shape[e.shape.length - 2]) < rb / 0.6 + 1) {
        e.shape.splice(-2, 1);
        again = true;
      } else if (widen(e)) again = true;
    }
  }
  const reach = new Map([...new Set(edges.flatMap((e) => [e.a, e.b]))].map((n) => [n, reachOf(n)]));
  for (const e of edges) {
    const [ra, rb] = [reach.get(e.a).reach, reach.get(e.b).reach];
    const free = lengthOf(e.shape) - ra - rb;
    if (free < 12 && !changed) {
      // Two wide junctions with no road between them: one of them has to go.
      if (lengthOf(e.shape) < 45) mergeNodes(e);
      else edges = edges.filter((f) => f !== e);
      changed = `${e.name}: ${lengthOf(e.shape).toFixed(0)} m, ${free.toFixed(0)} m free`;
    }
  }
  if (!changed) {
    const sharp = [...reach].find(([, r]) => r.least < 0.55);
    if (sharp) {
      // Streets that run almost beside each other cannot meet in this game.
      const here = at(sharp[0]).sort((x, y) => x.rank - y.rank || lengthOf(x.points) - lengthOf(y.points))[0];
      edges = edges.filter((f) => f !== here);
      changed = `sharp corner (${((sharp[1].least * 180) / Math.PI).toFixed(0)}°): without this part of ${here.name}`;
    }
  }
  if (!changed) break;
  log('  changed', changed);
  tidy(26);
}
log('fits:', total());

const ids = [...new Set(edges.flatMap((e) => [e.a, e.b]))];
const number = new Map(ids.map((n, k) => [n, k]));

const inside = closeDeadEnds();
const closedOf = (e) => (e.shut[0] && e.shut[1] ? 'both' : e.shut[0] ? 'forth' : e.shut[1] && !e.oneway ? 'back' : null);
log(`to drive on: ${inside.size} roads, ${([...inside].reduce((sum, e) => sum + lengthOf(e.points), 0) / 1000).toFixed(1)} km; only to look at, with a barrier: ${edges.filter((e) => closedOf(e) === 'both').length}; closed in one direction: ${edges.filter((e) => ['forth', 'back'].includes(closedOf(e))).length}`);

const lines = edges.map((e) => smooth(e.shape));
const away = edges.map((e, k) => Math.max(...e.points.map((p) => nearestOn(lines[k], p).far)));
edges.forEach((e, k) => {
  for (let m = k + 1; m < edges.length; m++) {
    const f = edges[m];
    const shared = [e.a, e.b].filter((n) => n === f.a || n === f.b).map((n) => nodes.get(n));
    let worst = Infinity;
    let place = null;
    const long = lengthOf(lines[k]);
    for (let s = 0, step = 3; s <= long; s += step) {
      let rest = s;
      let n = 1;
      while (n < lines[k].length - 1 && rest > dist(lines[k][n - 1], lines[k][n])) rest -= dist(lines[k][n - 1], lines[k][n++]);
      const [a, b] = [lines[k][n - 1], lines[k][n]];
      const t = rest / dist(a, b);
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (shared.some((q) => dist(p, q) < 34)) continue;
      const { far } = nearestOn(lines[m], p);
      if (far < worst) [worst, place] = [far, p];
    }
    if (worst < APART) log(`  too close: ${e.name} and ${f.name}, ${worst.toFixed(0)} m at ${place.x.toFixed()}, ${place.z.toFixed()}${shared.length ? ' (they meet)' : ''}`);
  }
});
log(`real street corners: ${ids.filter((n) => corners.has(n)).length}`);
log(`tightest bend: ${Math.min(...lines.map((l) => tightest(l).radius)).toFixed(1)} m`);
log(`distance to the real streets: middle ${[...away].sort((a, b) => a - b)[away.length >> 1].toFixed(1)} m, largest ${Math.max(...away).toFixed(1)} m (${edges[away.indexOf(Math.max(...away))].name})`);

// ---------- rules of the junctions
const signals = elements.filter((e) => e.type === 'node' && e.tags?.highway === 'traffic_signals').map(place);
const lit = new Set();
for (const s of signals) {
  const near = ids.filter((n) => at(n).length > 2).map((n) => [dist(nodes.get(n), s), n]).sort((x, y) => x[0] - y[0])[0];
  if (near[0] < 34) lit.add(near[1]);
}
const junctions = ids.map((n) => {
  const p = nodes.get(n);
  const here = at(n);
  const other = (e) => number.get(e.a === n ? e.b : e.a);
  const top = Math.max(...here.map((e) => e.rank));
  const base = { x: +p.x.toFixed(2), z: +p.z.toFixed(2) };
  if (here.length < 3) return { ...base, control: 'right' };
  if (lit.has(n)) {
    const main = headingAt(here.find((e) => e.rank === top), n);
    return { ...base, control: 'light', first: here.filter((e) => Math.abs(Math.cos(between(main, headingAt(e, n)))) > 0.7).map(other), shift: (number.get(n) * 7) % 24 };
  }
  if (top >= 3 && here.some((e) => e.rank < top)) return { ...base, control: 'signs', minor: 'yield', priority: here.filter((e) => e.rank === top).map(other) };
  return { ...base, control: 'right' };
});
const roads = edges.map((e) => ({
  from: number.get(e.a), to: number.get(e.b), name: e.name, limit: e.limit,
  ...(e.shape.length > 2 && { via: e.shape.slice(1, -1).map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) })) }),
  ...(e.oneway && { oneway: true }), ...(closedOf(e) && { closed: closedOf(e) }), ...(e.rank < 3 && { plain: true }),
}));
log('rules:', JSON.stringify(junctions.reduce((c, j) => ({ ...c, [j.control]: (c[j.control] ?? 0) + 1 }), {})), '| one-way', roads.filter((r) => r.oneway).length);

// ---------- zebra crossings
const crossings = [];
const reaches = ids.map((n) => reachOf(n).reach);
for (const e of elements) {
  const { crossing, highway } = e.tags ?? {};
  if (e.type !== 'node' || highway !== 'crossing' || !(e.tags['crossing:markings'] === 'zebra' || crossing === 'uncontrolled' || crossing === 'zebra')) continue;
  const p = place(e);
  const near = lines.map((l, k) => ({ k, long: lengthOf(l), ...nearestOn(l, p) })).sort((a, b) => a.far - b.far)[0];
  if (near.far > 6 || roads[near.k].closed === 'both') continue;
  const [start, end] = [reaches[roads[near.k].from] + 10, near.long - reaches[roads[near.k].to] - 10];
  const along = Math.min(end, Math.max(start, near.along));
  if (end <= start || Math.abs(along - near.along) > 14 || crossings.some((c) => c.road === near.k && Math.abs(c.along - along) < 30)) continue;
  crossings.push({ road: near.k, along: +along.toFixed(1) });
}
log('zebra crossings:', crossings.length);

// ---------- buildings
const area = (s) => s.reduce((sum, p, k) => sum + p.x * s[(k + 1) % s.length].z - s[(k + 1) % s.length].x * p.z, 0) / 2;
const MODERN = new Set(['office', 'commercial', 'hotel', 'retail', 'university', 'hospital', 'school', 'public']);
const blocks = [];
let moved = 0;
let dropped = 0;
const rings = elements.flatMap((e) => {
  if (!e.tags?.building || e.tags.building === 'roof') return [];
  if (e.type === 'way') return [{ id: e.id, tags: e.tags, ring: e.geometry }];
  return (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => ({ id: e.id, tags: e.tags, ring: m.geometry }));
});
const SPACE = HALF_ROAD + 1.7;
for (const { id, tags, ring } of rings) {
  let shape = ring.map(place).slice(0, -1);
  if (shape.length < 3) continue;
  // A closed line has no ends: cut it at the two points that are farthest apart.
  let k = 0;
  shape.forEach((p, n) => { if (dist(p, shape[0]) > dist(shape[k], shape[0])) k = n; });
  shape = [...simplify(shape.slice(0, k + 1), 0.35).slice(0, -1), ...simplify([...shape.slice(k), shape[0]], 0.35).slice(0, -1)];
  // The roads of the game are a little wider than some streets: corners that stand on them move back.
  const roadTo = (p) => lines.map((l) => nearestOn(l, p)).sort((a, b) => a.far - b.far)[0];
  const size = Math.abs(area(shape));
  let touched = false;
  shape = shape.map((p) => {
    const near = roadTo(p);
    if (near.far >= SPACE) return p;
    touched = true;
    const s = SPACE / Math.max(near.far, 0.01);
    return { x: near.x + (p.x - near.x) * s, z: near.z + (p.z - near.z) * s };
  });
  const blocked = shape.some((p, n) => {
    const q = shape[(n + 1) % shape.length];
    return Array.from({ length: Math.ceil(dist(p, q)) }, (_, m) => m / Math.ceil(dist(p, q))).some((t) => roadTo({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }).far < SPACE - 0.6);
  });
  if (shape.length < 3 || Math.abs(area(shape)) < 12 || blocked || Math.abs(area(shape)) < size * 0.5) { dropped++; continue; }
  if (touched) moved++;
  if (area(shape) < 0) shape.reverse();
  const levels = parseFloat(tags['building:levels']);
  const small = size < 70 || ['garage', 'garages', 'shed', 'service'].includes(tags.building);
  const modern = MODERN.has(tags.building) || levels > 8;
  const usual = small ? 1 : modern ? 6 : 4 + (id % 3 === 0 ? 1 : 0);
  const height = parseFloat(tags.height) || (levels || usual) * (modern ? 3.4 : small ? 2.8 : 3.3) + (small ? 0.2 : 0.6);
  blocks.push({ o: shape.flatMap((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]), h: +height.toFixed(1), k: small && !(levels > 1) ? 's' : modern ? 'm' : 'o', s: id % 1000 });
}
log(`buildings: ${blocks.length}, moved back a little ${moved}, left out ${dropped}; known heights ${rings.filter((r) => r.tags.height || r.tags['building:levels']).length}; tallest ${Math.max(...blocks.map((b) => b.h))} m`);

// ---------- trees: the real ones, and some in the parks
const isIn = (p, s) => s.reduce((inside, a, k) => {
  const b = s[(k + 1) % s.length];
  return a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x ? !inside : inside;
}, false);
const footprints = blocks.map((b) => Array.from({ length: b.o.length / 2 }, (_, k) => ({ x: b.o[2 * k], z: b.o[2 * k + 1] })));
const free = (p) => lines.every((l) => nearestOn(l, p).far > HALF_ROAD + 1.4) && !footprints.some((s) => isIn(p, s) || nearestOn([...s, s[0]], p).far < 2.2);
const trees = elements.filter((e) => e.type === 'node' && e.tags?.natural === 'tree').map(place).filter(free);
const real = trees.length;
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const e of elements) {
  if (e.type !== 'way' || !['park', 'garden', 'playground'].includes(e.tags?.leisure)) continue;
  const s = e.geometry.map(place);
  const [xs, zs] = [s.map((p) => p.x), s.map((p) => p.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  for (let n = 0; n < ((x1 - x0) * (z1 - z0)) / 300; n++) {
    const p = { x: x0 + random() * (x1 - x0), z: z0 + random() * (z1 - z0) };
    if (isIn(p, s) && free(p) && trees.every((t) => dist(t, p) > 7)) trees.push(p);
  }
}
log(`trees: ${real} real ones, ${trees.length - real} more in the parks`);

const out = { junctions, roads, crossings, blocks, trees: trees.flatMap((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]) };
const text = JSON.stringify(out);
writeFileSync(to, text);
log(`written: ${to}, ${(text.length / 1024).toFixed(0)} KB`);
