// Turns the files from OpenStreetMap into the map of the game:
//   node tools/importCity.mjs data/city public/maps/frankfurt
// The game is flat and knows streets with one or two lanes for each direction. Avenues with two sides become one street,
// crossings on bridges become normal junctions, and junctions that lie close together become one. A real roundabout stays one
// where its streets fit around it.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { architecture } from './architecture.mjs';
import { bridgesOver, straightOnly } from './gradeSeparated.mjs';
import { forbiddenTurns } from './turnRestrictions.mjs';
import { place } from './coordinates.mjs';
import { realRoundabouts, unlikeReal } from './roundabouts.mjs';
import { namedPlaces } from './places.mjs';
import { districtStarts } from './districts.mjs';
import { splitFiles } from './mapFiles.mjs';
import { LOST } from './lostStreets.mjs';
import { createServer } from 'vite';

const [, , from, to] = process.argv;
const HALF_ROAD = 4;
const CORNER = 5;
/** Half the width of a street with two lanes for each direction */
const HALF_AVENUE = 7;
const PAVEMENT = 3.8;
/** Two streets with their pavements need this distance in metres. */
const APART = 15.6;
/** Junctions that are closer than this become one. */
const CLOSE = 26;
/** The houses are stored in squares of this size. */
const SQUARE = 400;
const FULL = Math.PI * 2;
const began = Date.now();
const log = (...a) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)}s`, ...a);

const elements = new Map();
for (const file of readdirSync(from).filter((f) => f.endsWith('.json')))
  for (const e of JSON.parse(readFileSync(`${from}/${file}`, 'utf8')).elements) elements.set(e.type + e.id, e);
const all = [...elements.values()];
log('elements:', all.length);

// ---------- places in metres: x to the east, z to the south
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
const lengthOf = (points) => points.reduce((sum, p, k) => (k ? sum + dist(points[k - 1], p) : 0), 0);
const headingOf = (a, b) => Math.atan2(b.x - a.x, a.z - b.z);
const between = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** The nearest point of a line, and how far it is along the line */
function nearestOn(points, p) {
  let best = { far: Infinity, along: 0, x: 0, z: 0, piece: 1 };
  let start = 0;
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]];
    const long = dist(a, b) || 1e-9;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / long ** 2));
    const q = mix(a, b, t);
    const far = dist(p, q);
    if (far < best.far) best = { far, along: start + t * long, piece: k, ...q };
    start += long;
  }
  return best;
}

function pointAt(points, along) {
  let rest = along;
  for (let k = 1; k < points.length; k++) {
    const long = dist(points[k - 1], points[k]);
    if (rest <= long || k === points.length - 1) return mix(points[k - 1], points[k], long ? rest / long : 0);
    rest -= long;
  }
  return points[0];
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

/** Finds lines near a point without asking all of them */
class Grid {
  constructor(size = 60) {
    this.size = size;
    this.cells = new Map();
  }
  add(item, points) {
    const s = this.size;
    const list = points.length > 1 ? points : [points[0], points[0]];
    for (let k = 1; k < list.length; k++) {
      const [a, b] = [list[k - 1], list[k]];
      for (let i = Math.floor(Math.min(a.x, b.x) / s); i <= Math.floor(Math.max(a.x, b.x) / s); i++)
        for (let j = Math.floor(Math.min(a.z, b.z) / s); j <= Math.floor(Math.max(a.z, b.z) / s); j++) {
          const key = i * 100003 + j;
          if (!this.cells.has(key)) this.cells.set(key, new Set());
          this.cells.get(key).add(item);
        }
    }
    return this;
  }
  near(p, radius) {
    const s = this.size;
    const found = new Set();
    for (let i = Math.floor((p.x - radius) / s); i <= Math.floor((p.x + radius) / s); i++)
      for (let j = Math.floor((p.z - radius) / s); j <= Math.floor((p.z + radius) / s); j++) this.cells.get(i * 100003 + j)?.forEach((e) => found.add(e));
    return found;
  }
}

// ---------- the graph: junctions, and streets between them
const nodes = new Map();
const edges = new Set();
const links = new Map();
let made = 0;
const newNode = (p, name = 'n') => {
  const id = `${name}${++made}`;
  nodes.set(id, { x: p.x, z: p.z });
  return id;
};
const at = (n) => links.get(n) ?? new Set();
function add(e) {
  edges.add(e);
  for (const n of [e.a, e.b]) {
    if (!links.has(n)) links.set(n, new Set());
    links.get(n).add(e);
  }
  return e;
}
function remove(e) {
  edges.delete(e);
  links.get(e.a)?.delete(e);
  links.get(e.b)?.delete(e);
}
const swap = (e, ...others) => {
  remove(e);
  return others.map(add);
};
const used = () => [...links].filter(([, s]) => s.size).map(([n]) => n);
const total = () => `${edges.size} roads, ${used().length} junctions, ${([...edges].reduce((s, e) => s + lengthOf(e.points), 0) / 1000).toFixed(0)} km`;
const other = (e, n) => (e.a === n ? e.b : e.a);
/** The same street, drawn so that it begins at this junction */
const fromNode = (e, n) => (e.a === n ? e.points : [...e.points].reverse());
const topRank = (n) => Math.max(0, ...[...at(n)].map((e) => e.rank));

/** Moves a junction; its streets follow. */
function move(n, p) {
  Object.assign(nodes.get(n), { x: p.x, z: p.z });
  for (const e of at(n)) {
    if (e.a === n) e.points = [{ ...nodes.get(n) }, ...e.points.slice(1)];
    if (e.b === n) e.points = [...e.points.slice(0, -1), { ...nodes.get(n) }];
  }
}

const RANK = { trunk: 5, primary: 5, secondary: 4, tertiary: 3, unclassified: 1, residential: 1 };
const speedOf = ({ maxspeed, highway }) => {
  const v = Number(maxspeed);
  if (v) return Math.min(70, Math.max(10, v));
  if (/walk|living/.test(maxspeed ?? '')) return 10;
  if (/30/.test(maxspeed ?? '')) return 30;
  return highway === 'residential' ? 30 : 50;
};
/** Lanes for each direction */
const lanesOf = ({ lanes, oneway }) => Math.floor((parseInt(lanes, 10) || 1) / (['yes', '-1'].includes(oneway) ? 1 : 2)) || 1;
const roundabouts = [];
const ways = all.filter((e) => {
  if (e.type !== 'way' || !e.tags?.highway || !e.nodes) return false;
  const { highway, access, motor_vehicle, tunnel, maxspeed } = e.tags;
  if (!RANK[highway.replace('_link', '')]) return false;
  // Fast roads without crossings are not a part of the driving in the city.
  if (highway.startsWith('trunk') && !(Number(maxspeed) <= 60)) return false;
  if (e.tags.motorroad === 'yes') return false;
  if (['no', 'private'].includes(access) || ['no', 'private'].includes(motor_vehicle)) return false;
  return !(tunnel && tunnel !== 'building_passage' && lengthOf(e.geometry.map(place)) > 90);
});
const uses = new Map();
for (const w of ways) w.nodes.forEach((n, k) => uses.set(n, (uses.get(n) ?? 0) + (k === 0 || k === w.nodes.length - 1 ? 1 : 2)));
for (const w of ways) {
  const { tags } = w;
  const points = w.geometry.map(place);
  const ids = w.nodes.map(String);
  if (tags.oneway === '-1') [points, ids].forEach((list) => list.reverse());
  if (['roundabout', 'circular'].includes(tags.junction)) roundabouts.push(ids);
  let first = 0;
  for (let k = 1; k < ids.length; k++) {
    if (k < ids.length - 1 && uses.get(w.nodes[tags.oneway === '-1' ? ids.length - 1 - k : k]) === 2 && ids.indexOf(ids[k]) === k) continue;
    nodes.set(ids[first], { ...points[first] });
    nodes.set(ids[k], { ...points[k] });
    if (ids[first] !== ids[k] || k - first > 2)
      add({
        a: ids[first], b: ids[k], points: points.slice(first, k + 1), name: tags.name ?? '',
        oneway: ['yes', '-1'].includes(tags.oneway) || ['roundabout', 'circular'].includes(tags.junction), limit: speedOf(tags), rank: RANK[tags.highway.replace('_link', '')], link: tags.highway.endsWith('_link'), lanes: lanesOf(tags),
      });
    first = k;
  }
}
log('in the files:', total());

/** Makes one junction out of two. */
function mergeNodes(a, b, p) {
  if (a === b) return;
  const [wa, wb] = [a, b].map((n) => [...at(n)].reduce((s, e) => s + e.rank ** 2, 0.1));
  const target = p ?? mix(nodes.get(a), nodes.get(b), wb / (wa + wb));
  for (const e of [...at(b)]) {
    remove(e);
    if (e.a === b) e.a = a;
    if (e.b === b) e.b = a;
    if (e.a !== e.b || lengthOf(e.points) > 160) add(e);
  }
  links.delete(b);
  if (corners.has(b)) corners.add(a);
  move(a, target);
}
/** Places where a street turns around a corner. They stay junctions of two roads. */
const corners = new Set();

for (const ids of roundabouts) {
  const here = [...new Set(ids)].filter((n) => at(n).size);
  if (!here.length) continue;
  const middle = { x: here.reduce((s, n) => s + nodes.get(n).x, 0) / here.length, z: here.reduce((s, n) => s + nodes.get(n).z, 0) / here.length };
  // Large squares around which one drives stay as they are.
  if (Math.max(...here.map((n) => dist(nodes.get(n), middle))) > 32) continue;
  for (const e of new Set(here.flatMap((n) => [...at(n)]))) if (here.includes(e.a) && here.includes(e.b)) remove(e);
  here.slice(1).forEach((n) => mergeNodes(here[0], n, middle));
}

/** Cuts a street at some places; `cuts` has metres and the junction that will be there. */
function cut(e, cuts) {
  const parts = [];
  let [start, a] = [0, e.a];
  const long = lengthOf(e.points);
  const list = [...cuts.sort((x, y) => x.along - y.along), { along: long, node: e.b }];
  for (const { along, node } of list) {
    if (node === a && along - start < 60) continue;
    const inner = [];
    let sum = 0;
    for (let k = 1; k < e.points.length - 1; k++) {
      sum += dist(e.points[k - 1], e.points[k]);
      if (sum > start + 0.5 && sum < along - 0.5) inner.push(e.points[k]);
    }
    parts.push({ ...e, a, b: node, points: [{ ...nodes.get(a) }, ...inner, { ...nodes.get(node) }] });
    [start, a] = [along, node];
  }
  swap(e, ...parts);
}

const gridOf = () => {
  const grid = new Grid();
  for (const e of edges) grid.add(e, e.points);
  return grid;
};

/** Streets that cross without a junction, on a bridge or in a tunnel, get one. */
function joinCrossings() {
  const grid = gridOf();
  const cuts = new Map();
  const done = new Set();
  for (const set of grid.cells.values()) {
    const list = [...set];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [e, f] = [list[i], list[j]];
        e.id ??= ++made;
        f.id ??= ++made;
        const key = e.id < f.id ? `${e.id},${f.id}` : `${f.id},${e.id}`;
        if (done.has(key)) continue;
        done.add(key);
        let start = 0;
        for (let m = 1; m < e.points.length; m++) {
          const [a, b] = [e.points[m - 1], e.points[m]];
          let begin = 0;
          for (let n = 1; n < f.points.length; n++) {
            const [c, d] = [f.points[n - 1], f.points[n]];
            const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
            const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / (cross || 1e-9);
            const u = ((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / (cross || 1e-9);
            if (cross && t >= 0 && t <= 1 && u >= 0 && u <= 1) {
              const p = mix(a, b, t);
              const ends = [e.a, e.b].filter((q) => (q === f.a || q === f.b) && dist(nodes.get(q), p) < 1);
              if (!ends.length) {
                const node = newNode(p, 'cross');
                for (const [g, along] of [[e, start + t * dist(a, b)], [f, begin + u * dist(c, d)]]) cuts.set(g, [...(cuts.get(g) ?? []), { along, node }]);
              }
            }
            begin += dist(c, d);
          }
          start += dist(a, b);
        }
      }
  }
  cuts.forEach((list, e) => cut(e, list));
  return cuts.size;
}

/** The line in the middle between two lines with the same ends */
function middleOf(p, q) {
  const [m, n] = [lengthOf(p), lengthOf(q)];
  const count = Math.max(1, Math.round(Math.max(m, n) / 12));
  return Array.from({ length: count + 1 }, (_, k) => mix(pointAt(p, (m * k) / count), pointAt(q, (n * k) / count), 0.5));
}

/** Two sides of an avenue, or two lines very close to each other with the same ends, become one street. */
function joinPairs() {
  let count = 0;
  for (const e of [...edges]) {
    if (!edges.has(e)) continue;
    for (const f of [...at(e.a)]) {
      if (f === e || !edges.has(f) || !((f.a === e.a && f.b === e.b) || (f.a === e.b && f.b === e.a))) continue;
      const line = f.a === e.a ? f.points : [...f.points].reverse();
      const far = Math.max(...line.map((p) => nearestOn(e.points, p).far));
      const same = e.name === f.name;
      if (far > (same ? 42 : 24)) continue;
      const opposite = e.oneway && f.oneway && f.a === e.b && e.a !== e.b;
      const best = e.rank > f.rank || (e.rank === f.rank && lengthOf(e.points) >= lengthOf(f.points)) ? e : f;
      const points = same && opposite ? middleOf(e.points, line) : best === e ? e.points : line;
      const oneway = e.oneway && f.oneway && !opposite;
      remove(e);
      remove(f);
      add({ ...best, a: e.a, b: e.b, points, oneway, link: e.link && f.link, lanes: opposite ? Math.min(e.lanes, f.lanes) : best.lanes });
      count++;
      break;
    }
  }
  return count;
}

/** Junctions that lie very close together become one. */
function mergeShort() {
  let count = 0;
  for (const e of [...edges].sort((p, q) => dist(nodes.get(p.a), nodes.get(p.b)) - dist(nodes.get(q.a), nodes.get(q.b)))) {
    if (!edges.has(e) || e.a === e.b || dist(nodes.get(e.a), nodes.get(e.b)) >= CLOSE || lengthOf(e.points) > 60) continue;
    remove(e);
    mergeNodes(e.a, e.b);
    count++;
  }
  // Also those without a street between them
  const grid = new Grid(40);
  for (const n of used()) grid.add(n, [nodes.get(n)]);
  for (const n of used())
    for (const m of grid.near(nodes.get(n), 20)) {
      if (m === n || !at(n).size || !at(m).size || dist(nodes.get(n), nodes.get(m)) > 19) continue;
      mergeNodes(n, m);
      count++;
    }
  return count;
}

/** A junction very close to another street becomes a part of it. */
function snap() {
  const grid = gridOf();
  let count = 0;
  const cuts = new Map();
  const moved = new Set();
  for (const n of used()) {
    if (at(n).size < 2 || moved.has(n)) continue;
    const p = nodes.get(n);
    for (const f of grid.near(p, 34)) {
      if (!edges.has(f) || f.a === n || f.b === n || cuts.has(f)) continue;
      const near = nearestOn(f.points, p);
      const twin = f.oneway && f.name && [...at(n)].some((e) => e.oneway && e.name === f.name && e.rank === f.rank);
      if (near.far > (twin ? 34 : APART)) continue;
      const long = lengthOf(f.points);
      if (near.along < 12 || near.along > long - 12) continue;
      const share = twin ? 0.5 : f.rank >= topRank(n) ? 1 : 0;
      cuts.set(f, [{ along: near.along, node: n }]);
      moved.add(n);
      move(n, mix(p, near, share));
      count++;
      break;
    }
  }
  cuts.forEach((list, e) => edges.has(e) && cut(e, list));
  return count;
}

/** How much a street matters when only one of two fits: a named street in both directions is more than a slip road beside it. */
const worth = (e) => e.rank - (e.link ? 1.5 : 0) - (e.name ? 0 : 0.8) - (e.oneway ? 0.4 : 0);
/** The one of two streets that matters less */
const lesser = (e, f, long = (g) => lengthOf(g.points)) => (worth(e) < worth(f) || (worth(e) === worth(f) && long(e) < long(f)) ? e : f);

/** A street on which one drives through the city. It must not be cut in two. */
const isMain = (e) => e.rank >= 3 && !e.link;
/** A short street goes, but one can still drive on: its two junctions become one. */
function contract(e) {
  remove(e);
  mergeNodes(e.a, e.b);
}

const turned = (e) => ({ ...e, a: e.b, b: e.a, points: [...e.points].reverse() });

/** Joins two pieces of the same street where nothing else meets */
function joinPieces() {
  let count = 0;
  for (const n of used()) {
    if (corners.has(n) || at(n).size !== 2) continue;
    let [one, two] = at(n);
    if (one.oneway !== two.oneway || one.a === one.b || two.a === two.b) continue;
    const pieces = [one, two];
    if (!one.oneway) {
      if (one.b !== n) one = turned(one);
      if (two.a !== n) two = turned(two);
    } else if (one.b !== n) [one, two] = [two, one];
    if (one.b !== n || two.a !== n || one.a === two.b) continue;
    const long = lengthOf(one.points) >= lengthOf(two.points) ? one : two;
    pieces.forEach(remove);
    add({ ...long, id: undefined, a: one.a, b: two.b, points: [...one.points, ...two.points.slice(1)] });
    count++;
  }
  return count;
}

/** Cuts streets at real corners: more than 46 degrees within a few metres */
function cutCorners() {
  let count = 0;
  const grid = gridOf();
  const list = [...edges];
  while (list.length) {
    const e = list.pop();
    if (!edges.has(e)) continue;
    const p = simplify(e.points, 1.5);
    for (let k = 1; k < p.length - 1; k++) {
      let m = k;
      while (m + 1 < p.length - 1 && dist(p[m], p[m + 1]) < 15) m++;
      const [a, b, c, d] = [p[k - 1], p[k], p[m], p[m + 1]];
      if (Math.abs(between(headingOf(a, b), headingOf(c, d))) < 0.8) { k = m; continue; }
      const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
      const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / (cross || 1e-9);
      const middle = mix(b, c, 0.5);
      const meet = mix(a, b, t);
      const others = [...grid.near(middle, 40)].filter((o) => o !== e && ![o.a, o.b].some((n) => n === e.a || n === e.b));
      const space = (q) => Math.min(APART + 3, ...others.map((o) => nearestOn(o.points, q).far));
      const spots = dist(meet, middle) < 16 ? [meet, mix(meet, middle, 0.5), middle, mix(meet, middle, 2)] : [middle];
      const spot = spots.reduce((best, q) => (space(q) > space(best) + 0.01 ? q : best));
      const [first, second] = [[...p.slice(0, k), spot], [spot, ...p.slice(m + 1)]];
      if (lengthOf(first) < 34 || lengthOf(second) < 34) { k = m; continue; }
      const id = newNode(spot, 'corner');
      corners.add(id);
      list.push(...swap(e, { ...e, id: undefined, b: id, points: first }, { ...e, id: undefined, a: id, points: second }));
      count++;
      break;
    }
  }
  return count;
}

/** A street that ends where it begins gets two junctions on its way. */
function cutLoops() {
  let count = 0;
  for (const e of [...edges]) {
    if (e.a !== e.b) continue;
    const long = lengthOf(e.points);
    if (long < 160) { remove(e); count++; continue; }
    cut(e, [1, 2].map((k) => {
      const node = newNode(pointAt(e.points, (long * k) / 3), 'corner');
      corners.add(node);
      return { along: (long * k) / 3, node };
    }));
    count++;
  }
  return count;
}

function keepConnected() {
  const seen = new Set();
  let best = new Set();
  for (const n of used()) {
    if (seen.has(n)) continue;
    const group = new Set([n]);
    for (const m of group) at(m).forEach((e) => group.add(e.a).add(e.b));
    group.forEach((m) => seen.add(m));
    if (group.size > best.size) best = group;
  }
  let count = 0;
  for (const e of [...edges]) if (!best.has(e.a)) { remove(e); count++; }
  return count;
}

function dropStubs(least) {
  let count = 0;
  for (const e of [...edges])
    if ((at(e.a).size === 1 || at(e.b).size === 1) && (lengthOf(e.points) < least || e.link)) { remove(e); count++; }
  return count;
}

/** The end of a closed street keeps its distance to all other streets. */
function shortenEnds() {
  const grid = gridOf();
  let count = 0;
  for (const e of [...edges])
    for (const end of [e.a, e.b]) {
      if (at(end).size !== 1 || !edges.has(e)) continue;
      const points = [...fromNode(e, end)].reverse();
      const isFree = (p) => [...grid.near(p, 20)].every((o) => o === e || !edges.has(o) || ([o.a, o.b].includes(other(e, end)) && dist(p, nodes.get(other(e, end))) < 40) || nearestOn(o.points, p).far > APART + 2);
      const last = () => points[points.length - 1];
      if (isFree(last())) continue;
      count++;
      while (points.length > 1 && !isFree(last()) && lengthOf(points) > 32) {
        const long = dist(points[points.length - 2], last());
        if (long <= 2.01) points.pop();
        else points[points.length - 1] = mix(last(), points[points.length - 2], 2 / long);
      }
      if (points.length < 2 || lengthOf(points) <= 33) { remove(e); continue; }
      e.points = e.b === end ? points : [...points].reverse();
      Object.assign(nodes.get(end), last());
    }
  return count;
}

function tidy(passes = 40) {
  for (let pass = 0; pass < passes; pass++) {
    const steps = { crossings: joinCrossings(), pairs: joinPairs(), short: mergeShort(), snap: snap(), pairs2: joinPairs(), pieces: joinPieces(), corners: cutCorners(), loops: cutLoops(), stubs: dropStubs(30), ends: shortenEnds(), islands: keepConnected() };
    const changes = Object.entries(steps).filter(([, n]) => n);
    if (pass < 6 || pass % 5 === 0) log(`  pass ${pass}:`, changes.map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing', '|', total());
    if (!changes.length) return;
  }
}
tidy();
log('tidy:', total());

// ---------- the shape of each road: straight at the junctions, soft bends between them
/** The same soft line as in the game (smooth in geometry.ts), for measuring */
function smooth(points) {
  const last = points.length - 1;
  if (last < 2) return points;
  const part = (c, n) => mix(points[c], points[n], Math.min(n === 0 || n === last ? 0.4 : 0.5, 16 / dist(points[c], points[n])));
  const out = [points[0]];
  for (let k = 1; k < last; k++) {
    const [a, c, b] = [part(k, k - 1), points[k], part(k, k + 1)];
    for (let n = 0; n <= 10; n++) out.push(mix(mix(a, c, n / 10), mix(c, b, n / 10), n / 10));
  }
  return [...out, points[last]];
}
const TIGHTEST = 9;
function tightest(line) {
  let worst = { radius: Infinity, at: 0 };
  let along = 0;
  for (let k = 1; k < line.length - 1; k++) {
    const [a, b, c] = [line[k - 1], line[k], line[k + 1]];
    along += dist(a, b);
    const radius = (dist(a, b) + dist(b, c)) / 2 / (Math.abs(between(headingOf(a, b), headingOf(b, c))) || 1e-9);
    if (radius < worst.radius) worst = { radius, at: along };
  }
  return worst;
}
/** Two corners of a street that follow each other closely become one. */
function widen(e) {
  const { shape } = e;
  if (shape.length < 3) return false;
  const line = smooth(shape);
  const { radius, at: where } = tightest(line);
  if (radius >= TIGHTEST + (halfOf(e) - HALF_ROAD) * 1.3) return false;
  const places = shape.map((p) => nearestOn(line, p).along);
  const [k] = shape.map((_, n) => n).slice(1, -1).sort((a, b) => Math.abs(places[a] - where) - Math.abs(places[b] - where));
  const mates = [k - 1, k + 1].filter((m) => m > 0 && m < shape.length - 1).sort((a, b) => dist(shape[k], shape[a]) - dist(shape[k], shape[b]));
  if (!mates.length) shape.splice(k, 1);
  else shape.splice(Math.min(k, mates[0]), 2, mix(shape[k], shape[mates[0]], 0.5));
  return true;
}
const halfOf = (e) => (e.wide && !e.oneway ? HALF_AVENUE : HALF_ROAD);
const headingAt = (e, n) => {
  const s = e.shape;
  return e.a === n ? headingOf(s[0], s[1]) : headingOf(s[s.length - 1], s[s.length - 2]);
};
function reachOf(n) {
  const arms = [...at(n)].flatMap((e) => (e.a === e.b ? [[headingOf(e.shape[0], e.shape[1]), e], [headingOf(e.shape[e.shape.length - 1], e.shape[e.shape.length - 2]), e]] : [[headingAt(e, n), e]]))
    .map(([h, e]) => [(h + FULL) % FULL, e]).sort((x, y) => x[0] - y[0]);
  let reach = HALF_ROAD;
  let sharp = { angle: Math.PI, pair: null };
  const { round } = nodes.get(n);
  const outer = round && game.roundOf(round.radius).outer;
  arms.forEach(([h, e], k) => {
    const [next, f] = arms[(k + 1) % arms.length];
    const angle = (next - h + FULL) % FULL || FULL;
    if (arms.length > 1 && angle < sharp.angle) sharp = { angle, pair: [e, f] };
    const [p, q] = [halfOf(e) + CORNER, halfOf(f) + CORNER];
    if (round) {
      // The same as finishRound in the game
      const mouths = [e, f].map((g) => game.mouthOf(outer, halfOf(g), CORNER));
      if (angle >= mouths[0].angle + mouths[1].angle) return void (reach = Math.max(reach, mouths[0].along, mouths[1].along));
    }
    // The same as cornerOf in the game: one street goes on in the other without a corner.
    if (p !== q && Math.abs(angle - Math.PI) < 0.8) reach = Math.max(reach, 12);
    if (angle > Math.PI - 0.01 || (p !== q && angle > Math.PI - 0.8)) return;
    reach = Math.max(reach, (q + p * Math.cos(angle)) / Math.sin(angle), (p + q * Math.cos(angle)) / Math.sin(angle));
  });
  return { reach, sharp };
}
const SHARPEST = 0.62;
/** The angle that such a corner gets, and the metres to its bend. A bend that is too near to the junction would be taken out again in `fit`. */
const OPENED = SHARPEST + 0.2;
const BEND = Math.ceil((HALF_ROAD + CORNER) / Math.tan(OPENED / 2) / 0.6) + 3;

/** Bends the end of a smaller street a little, so that it does not meet the other one almost from the side. */
function openCorner(n, [e, f]) {
  let minor = lesser(e, f);
  let major = minor === e ? f : e;
  // When bending this one did not help, the other one may.
  if ((minor.opened ?? 0) >= 3 && (major.opened ?? 0) < 3 && isMain(minor) && lengthOf(major.points) >= 75) [minor, major] = [major, minor];
  if (lengthOf(minor.points) < 75 && isMain(minor) && minor.a !== minor.b) return contract(minor);
  if ((minor.opened ?? 0) >= 3 || lengthOf(minor.points) < 75 || minor.a === minor.b) return remove(minor);
  const points = fromNode(minor, n);
  const [hm, hj] = [headingAt(minor, n), headingAt(major, n)];
  const side = Math.sign(between(hj, hm)) || 1;
  const h = hj + side * OPENED;
  const p = nodes.get(n);
  const via = { x: p.x + Math.sin(h) * BEND, z: p.z - Math.cos(h) * BEND };
  let sum = 0;
  const rest = points.filter((q, k) => { if (k) sum += dist(points[k - 1], q); return sum > BEND + 22 || k === points.length - 1; });
  const line = [{ ...p }, via, ...rest];
  minor.points = minor.a === n ? line : line.reverse();
  minor.opened = (minor.opened ?? 0) + 1;
  return minor;
}

function fit() {
  for (const e of edges) e.shape = simplify(e.points, 1.2);
  let reach = new Map();
  for (let again = true, round = 0; again && round < 60; round++) {
    again = false;
    reach = new Map(used().map((n) => [n, reachOf(n)]));
    for (const e of edges) {
      const [ra, rb] = [reach.get(e.a).reach, reach.get(e.b).reach];
      const s = e.shape;
      if (s.length < 3) continue;
      if (dist(s[0], s[1]) < ra / 0.6 + 1) again = !!s.splice(1, 1);
      else if (dist(s[s.length - 1], s[s.length - 2]) < rb / 0.6 + 1) again = !!s.splice(-2, 1);
      else if (widen(e)) again = true;
    }
  }
  const count = { short: 0, sharp: 0, close: 0 };
  for (const [n, { sharp }] of reach) {
    if (!sharp.pair || sharp.angle >= SHARPEST || !sharp.pair.every((e) => edges.has(e))) continue;
    openCorner(n, sharp.pair);
    count.sharp++;
  }
  // The corners are different now. With the old ones, whole streets would seem too short for their junctions.
  if (count.sharp) return count;
  const touched = new Set();
  for (const e of [...edges]) {
    if (touched.has(e.a) || touched.has(e.b)) continue;
    const free = lengthOf(e.shape) - reach.get(e.a).reach - reach.get(e.b).reach;
    if (free >= 12) continue;
    count.short++;
    touched.add(e.a).add(e.b);
    // Two wide junctions with no road between them: one of them has to go.
    if (e.a !== e.b && lengthOf(e.shape) < (isMain(e) ? 75 : 48)) contract(e);
    else remove(e);
  }
  if (count.short) return count;
  // Streets that run beside each other with too little space between them
  const grid = new Grid();
  for (const e of edges) {
    e.line = smooth(e.shape);
    grid.add(e, e.line);
  }
  for (const e of [...edges]) {
    const long = lengthOf(e.line);
    for (let s = 0; s <= long && edges.has(e); s += 4) {
      const p = pointAt(e.line, s);
      for (const f of grid.near(p, APART)) {
        if (f === e || !edges.has(f) || nearestOn(f.line, p).far >= APART) continue;
        const shared = [e.a, e.b].filter((n) => n === f.a || n === f.b);
        if (shared.some((n) => dist(p, nodes.get(n)) < Math.max(20, reach.get(n).reach * 2.1 + 6))) continue;
        const minor = lesser(e, f, (g) => lengthOf(g.line));
        remove(minor);
        count.close++;
      }
    }
  }
  return count;
}
function fitAll() {
  for (let round = 0; round < 60; round++) {
    const count = fit();
    if (round < 5 || round % 5 === 0) log(`  fit ${round}:`, JSON.stringify(count), total());
    if (!(count.short + count.sharp + count.close)) return;
    tidy(12);
  }
  throw new Error('The roads do not fit');
}
fitAll();
log('fits:', total());

// ---------- the game itself checks whether pavements and roads overlap anywhere
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const game = await server.ssrLoadModule('/src/core/town/index.ts');
const plain = (list) => {
  const number = new Map(list.map((n, k) => [n, k]));
  const roads = [...edges];
  return {
    number, roads,
    network: new game.Network(
      list.map((n) => ({ ...nodes.get(n), control: 'right' })),
      roads.map((e) => ({ from: number.get(e.a), to: number.get(e.b), limit: 30, oneway: e.oneway, ...(e.wide && { lanes: 2 }), ...(e.shape.length > 2 && { via: e.shape.slice(1, -1) }) })),
    ),
  };
};
/** The streets where lines of the ground cross each other */
function findOverlaps() {
  const list = used();
  const { network, roads } = plain(list);
  const bad = new Set();
  for (const face of game.facesOf(network))
    for (const [offset, radius] of [[0, 5], [0.2, 4.8], [3.5, 0]]) {
      const line = game.outline(face, offset, radius);
      const wild = line.findIndex((p) => !(Math.abs(p.x) < 5e4 && Math.abs(p.z) < 5e4));
      if (wild >= 0) {
        const p = line[(wild + line.length - 1) % line.length];
        log('  no place for a point near', JSON.stringify(p), JSON.stringify(line[wild]));
        const near = [...network.roadsNear(p, 30)].map((r) => roads[r.id]).sort((x, y) => Number(!!y.wide) - Number(!!x.wide) || worth(x) - worth(y))[0];
        if (near) bad.add(near);
        continue;
      }
      const grid = new Grid(20);
      line.forEach((p, k) => grid.add(k, [p, line[(k + 1) % line.length]]));
      const side = (u, v, w) => (v.x - u.x) * (w.z - u.z) - (v.z - u.z) * (w.x - u.x);
      line.forEach((a, k) => {
        const b = line[(k + 1) % line.length];
        for (const m of grid.near(a, 14)) {
          if (m <= k + 1 || (m + 1) % line.length === k) continue;
          const [c, d] = [line[m], line[(m + 1) % line.length]];
          if (side(a, b, c) * side(a, b, d) < -1e-6 && side(c, d, a) * side(c, d, b) < -1e-6) {
            const near = [...network.roadsNear(a, 30)].map((r) => roads[r.id]);
            // A wide street becomes narrow first; only then a small one has to go.
            const guilty = near.filter((e) => e.wide)[0] ?? near.sort((x, y) => worth(x) - worth(y) || lengthOf(x.points) - lengthOf(y.points))[0];
            if (guilty) bad.add(guilty);
          }
        }
      });
    }
  return bad;
}
for (let round = 0; ; round++) {
  if (round > 40) throw new Error('The pavements still overlap');
  const bad = findOverlaps();
  log(`check ${round}: ${bad.size} streets with overlapping pavements`);
  if (!bad.size) break;
  bad.forEach((e) => edges.has(e) && remove(e));
  tidy(12);
  fitAll();
}

// ---------- large streets: two lanes for each direction, where there is room for them
const wideNow = () => `${[...edges].filter((e) => e.wide).length} streets, ${([...edges].filter((e) => e.wide).reduce((sum, e) => sum + lengthOf(e.points), 0) / 1000).toFixed(1)} km`;
for (const e of edges) e.wide = e.lanes >= 2 && e.rank >= 3 && !e.link;
/** The street that goes on in this one behind a junction */
const goesOn = (e, n) => [...at(n)].find((f) => f !== e && e.a !== e.b && f.a !== f.b && Math.cos(between(headingAt(e, n), headingAt(f, n))) < -0.8 && f.oneway === e.oneway);
function smoothWidths(canGrow) {
  let count = 0;
  const set = (e, wide) => { if (e.wide !== wide) { e.wide = wide; count++; } };
  for (const e of edges) {
    const [before, after] = [goesOn(e, e.a), goesOn(e, e.b)];
    // A short narrow piece between two wide ones, and a short wide one alone
    if (canGrow && !e.wide && e.rank >= 3 && lengthOf(e.points) < 170 && before?.wide && after?.wide) set(e, true);
    if (e.wide && lengthOf(e.points) < 140 && !before?.wide && !after?.wide) set(e, false);
  }
  // The width does not change in a bend.
  for (const n of used()) {
    if (at(n).size !== 2) continue;
    const [e, f] = at(n);
    if (!!e.wide === !!f.wide && e.oneway === f.oneway) continue;
    const wide = canGrow && e.oneway === f.oneway && (lengthOf(e.points) > lengthOf(f.points) ? e : f).wide;
    set(e, wide);
    set(f, wide);
  }
  return count;
}
// First, gaps are closed; after that, streets only become narrower, so this comes to an end.
for (let round = 0; round < 6; round++) smoothWidths(true);
while (smoothWidths(false));
log('wide in the data:', wideNow());
/** Metres between two junctions; in less, a car is in the second one before it has left the first. */
const ROOM = 11;
/** Makes streets narrow again that do not fit. */
function narrowDown() {
  const bad = new Set();
  let reach = new Map();
  // A bend that goes away changes the direction at the junction, and with it the size of the junction.
  for (let again = true; again; ) {
    again = false;
    reach = new Map(used().map((n) => [n, reachOf(n).reach]));
    for (const { shape: s, a, b, ...e } of edges) {
      if (s.length < 3) continue;
      if (dist(s[0], s[1]) < reach.get(a) / 0.6 + 1) again = !!s.splice(1, 1);
      else if (dist(s[s.length - 1], s[s.length - 2]) < reach.get(b) / 0.6 + 1) again = !!s.splice(-2, 1);
      else if (widen({ ...e, shape: s })) again = true;
    }
  }
  for (const e of edges) {
    if (lengthOf(smooth(e.shape)) - reach.get(e.a) - reach.get(e.b) >= ROOM) continue;
    const wide = [e, ...at(e.a), ...at(e.b)].filter((f) => f.wide && !f.oneway);
    // The shortest wide neighbour gives way; without one, the short street has to go.
    bad.add(wide.sort((x, y) => lengthOf(x.points) - lengthOf(y.points))[0] ?? e);
  }
  const grid = new Grid();
  for (const e of edges) {
    e.line = smooth(e.shape);
    grid.add(e, e.line);
  }
  for (const e of edges) {
    if (!e.wide || e.oneway || bad.has(e)) continue;
    const long = lengthOf(e.line);
    for (let along = 0; along <= long && !bad.has(e); along += 4) {
      const p = pointAt(e.line, along);
      for (const f of grid.near(p, 24)) {
        if (f === e || nearestOn(f.line, p).far >= HALF_AVENUE + halfOf(f) + 2 * PAVEMENT) continue;
        const shared = [e.a, e.b].filter((n) => n === f.a || n === f.b);
        if (shared.some((n) => dist(p, nodes.get(n)) < Math.max(26, reach.get(n) * 2.1 + 8))) continue;
        bad.add(e);
      }
    }
  }
  return bad;
}
/** Wide streets at junctions through which a lane does not lead without leaving the road */
function findTightLanes() {
  const { network, roads } = plain(used());
  const bad = new Set();
  for (const link of network.links) {
    if (link.closed || !link.to.arms.some((arm) => arm.out.road.half > HALF_ROAD)) continue;
    const ways = [...game.exitsByLane(link).entries(), [0, game.exitsOf(link)]];
    ways.forEach(([lane, exits]) => exits.forEach((exit) => {
      if (game.curve(link, exit, lane).every((p) => network.onRoad(p))) return;
      const wide = [roads[link.road.id], roads[exit.road.id]].filter((e) => e.wide);
      if (wide.length) bad.add(wide.sort((x, y) => lengthOf(x.points) - lengthOf(y.points))[0]);
    }));
  }
  return bad;
}
for (let round = 0; round < 60; round++) {
  let bad = narrowDown();
  if (!bad.size) bad = findOverlaps();
  if (!bad.size) bad = findTightLanes();
  if (!bad.size && !smoothWidths(false)) break;
  bad.forEach((e) => {
    if (e.wide) e.wide = false;
    else if (edges.has(e) && isMain(e) && e.a !== e.b && lengthOf(e.shape) < 75) contract(e);
    else if (edges.has(e)) remove(e);
  });
  while (smoothWidths(false));
  if (round % 4 === 0) log(`  wide ${round}: ${bad.size} do not fit |`, wideNow());
}
log('wide in the game:', wideNow());

// ---------- real roundabouts, where the streets of the game leave room for the ring
/** Changes one junction into a roundabout. Returns how to undo it, or the reason why it does not fit. */
function makeRound(real) {
  const n = used().filter((m) => at(m).size > 2).sort((a, b) => dist(nodes.get(a), real) - dist(nodes.get(b), real))[0];
  const here = [...at(n)];
  if (dist(nodes.get(n), real) > 14) return 'no junction with three streets';
  if (nodes.get(n).round) return 'two roundabouts in one junction';
  const wrong = unlikeReal(real, here.map((e) => ({ name: e.name, points: fromNode({ ...e, points: e.shape }, n) })), nodes.get(n));
  if (wrong) return wrong;
  // One lane leads into the ring: a wide street becomes narrow at the junction before.
  const narrow = new Set();
  const follow = (e, from) => {
    if (!e.wide || narrow.has(e)) return;
    narrow.add(e);
    const end = other(e, from);
    if (at(end).size === 2) at(end).forEach((f) => follow(f, end));
  };
  here.forEach((e) => follow(e, n));
  const before = { ...nodes.get(n) };
  const shapes = here.map((e) => [e, e.shape, e.points]);
  const undo = () => {
    nodes.set(n, before);
    shapes.forEach(([e, shape, points]) => Object.assign(e, { shape, points }));
    narrow.forEach((e) => (e.wide = true));
  };
  narrow.forEach((e) => (e.wide = false));
  nodes.set(n, { x: real.x, z: real.z, round: { radius: +real.radius.toFixed(1) } });
  for (const e of here) {
    e.shape = e.shape.map((p, k) => (k === (e.a === n ? 0 : e.shape.length - 1) ? { x: real.x, z: real.z } : p));
    e.points = e.points.map((p, k) => (k === (e.a === n ? 0 : e.points.length - 1) ? { x: real.x, z: real.z } : p));
  }
  for (const e of new Set([...here, ...narrow])) {
    const [ra, rb] = [reachOf(e.a).reach, reachOf(e.b).reach];
    // Straight at both junctions
    while (e.shape.length > 2 && dist(e.shape[0], e.shape[1]) < ra / 0.6 + 1) e.shape.splice(1, 1);
    while (e.shape.length > 2 && dist(e.shape.at(-1), e.shape.at(-2)) < rb / 0.6 + 1) e.shape.splice(-2, 1);
    const line = smooth(e.shape);
    const reason = lengthOf(line) - ra - rb < ROOM ? 'too short' : tightest(line).radius < TIGHTEST ? 'too bent' : null;
    if (!reason) continue;
    undo();
    return `${e.name || 'a street'} is ${reason}`;
  }
  return { real, n, undo };
}
/** The roundabouts whose ways or pavements do not fit on the map */
function findBadRounds(made) {
  const { network, number } = plain(used());
  const bad = new Set(made.filter(({ n }) => {
    const { arms } = network.nodes[number.get(n)];
    return arms.some(({ in: link }) => !link.closed && game.exitsOf(link).some((exit) => game.curve(link, exit).some((p) => !network.onRoad(p))));
  }));
  // The streets that do not fit lie at one of the roundabouts: before them, everything did.
  const nearest = (e) => made.reduce((best, m) => {
    const far = Math.min(...e.points.map((p) => dist(p, m.real)));
    return !best || far < best.far ? { m, far } : best;
  }, null);
  for (const e of [...findOverlaps(), ...findTightLanes()]) if (made.length) bad.add(nearest(e).m);
  return bad;
}
{
  const real = realRoundabouts(ways, place);
  const no = ({ x, z, names }, reason) => log(`  no roundabout at ${x.toFixed()}, ${z.toFixed()} (${names.join(', ')}): ${reason}`);
  let wanted = real.filter((one) => !one.reason || no(one, one.reason));
  let made = [];
  for (let again = true; again; ) {
    made = [];
    for (const one of wanted) {
      const result = makeRound(one);
      if (typeof result === 'string') no(one, result);
      else made.push(result);
    }
    const bad = findBadRounds(made);
    again = bad.size > 0;
    wanted = made.filter((m) => !bad.has(m)).map((m) => m.real);
    bad.forEach((m) => no(m.real, 'the pavements do not fit'));
    // Two roundabouts may share a street: all of them begin anew.
    if (again) made.reverse().forEach((m) => m.undo());
  }
  log(`roundabouts: ${made.length} of ${real.length}`);
  for (const { real: { x, z, radius, names }, n } of made) log(`  roundabout at ${x.toFixed()}, ${z.toFixed()}: ${radius.toFixed(1)} m, ${at(n).size} streets, ${names.join(', ')}`);
}
/** The roundabout around a place, up to `space` metres behind its outer kerb */
const rounds = used().filter((n) => nodes.get(n).round).map((n) => ({ ...nodes.get(n), ...game.roundOf(nodes.get(n).round.radius) }));
const ringAt = (p, space) => rounds.find((c) => dist(p, c) < c.outer + space);

// ---------- streets that were lost although somebody mapped a crossing on them: back again, where there is room
/** Metres between the end of such a street and the road it leads to; more is needed only where an avenue has become one line. */
const LEADS_TO = 26;
/** A neighbour may move by so many metres when a bend beside the new junction goes away. */
const MOVES = 5;
/** So far may the street itself be from its real line; near its ends, bends and junctions need more. Otherwise it would run through houses. */
const OFF = { most: 5, ends: 30 };
/** Follows the source from a point in one direction until a road of the game is reached. */
function followBack(way, index, step, grid) {
  const points = [];
  const seen = new Set([way.id]);
  const nearest = (p, radius) => [...grid.near(p, radius)].reduce((best, e) => {
    const near = nearestOn(e.shape, p);
    return near.far < best.far ? { ...near, e } : best;
  }, { far: Infinity });
  let [w, k, d, long] = [way, index, step, 0];
  for (;;) {
    const p = place(w.geometry[k]);
    if (points.length) long += dist(points.at(-1), p);
    points.push(p);
    const near = nearest(p, 40);
    if (points.length > 1 && near.far < HALF_ROAD + 1) return { points, near };
    if (long > 600) return null;
    if (w.nodes[k + d] === undefined) {
      const n = w.nodes[k];
      const next = (waysAt.get(n) ?? []).find((v) => !seen.has(v.id) && v.tags.name === way.tags.name && [v.nodes[0], v.nodes.at(-1)].includes(n));
      if (!next) return near.far < LEADS_TO ? { points, near } : { points };
      seen.add(next.id);
      w = next;
      k = next.nodes[0] === n ? 0 : next.nodes.length - 1;
      d = k ? -1 : 1;
    }
    // Long pieces are followed in small steps: the road of the game may be crossed between two points.
    const [a, b] = [place(w.geometry[k]), place(w.geometry[k + d])];
    const count = Math.ceil(dist(a, b) / 3);
    for (let m = 1; m < count; m++) {
      const q = mix(a, b, m / count);
      const met = nearest(q, 12);
      if (long + dist(a, q) > 6 && met.far < HALF_ROAD + 1) return { points: [...points, q], near: met };
    }
    k += d;
  }
}
const waysAt = new Map();
/** Adds one street. It may begin at a new junction in a road or at one of the ends of that road. Returns why it does not fit, or nothing. */
function putBack(way, index) {
  let first = null;
  for (const how of [['near', 'near'], ['cut', 'near'], ['near', 'cut'], ['cut', 'cut'], ['end', 'near'], ['near', 'end'], ['end', 'cut'], ['cut', 'end'], ['end', 'end']]) {
    const reason = tryBack(way, index, how);
    if (!reason) return;
    first ??= reason;
    if (reason === NOWHERE || reason === TWIN) return reason;
  }
  return first;
}
const NOWHERE = 'it leads nowhere', TWIN = 'it is in the game, as one line for both sides';
function tryBack(way, index, how) {
  const grid = new Grid();
  for (const e of edges) grid.add(e, e.shape);
  const [ahead, behind] = [followBack(way, index, 1, grid), followBack(way, index, -1, grid)];
  if (!ahead || !behind) return NOWHERE;
  if (!ahead.near && !behind.near) return 'no road of the game is near';
  const before = { edges: [...edges], shapes: [...edges].map((e) => [e, e.shape, e.points, e.wide]) };
  const undo = (reason) => {
    for (const e of [...edges]) remove(e);
    before.shapes.forEach(([e, shape, points, wide]) => Object.assign(e, { shape, points, wide }));
    before.edges.forEach(add);
    return reason;
  };
  /** The junction at an end: one that is there, or a new one in a road */
  const nodeFor = ({ near, points }, way) => {
    if (!near) return newNode(points.at(-1), 'end');
    // The first end may have cut this road.
    const e = edges.has(near.e) ? near.e : [...edges].reduce((best, f) => (nearestOn(f.shape, near).far < nearestOn(best.shape, near).far ? f : best));
    const { along } = nearestOn(e.shape, near);
    const long = lengthOf(e.shape);
    const [end, far] = along < long / 2 ? [e.a, along] : [e.b, long - along];
    if (way === 'end' ? far < 75 : far < (way === 'cut' ? 26 : 48)) return nodes.get(end).round ? null : end;
    const node = newNode(near, 'back');
    const piece = nearestOn(e.shape, near).piece;
    const p = { ...nodes.get(node) };
    const [first, second] = [[...e.shape.slice(0, piece), p], [p, ...e.shape.slice(piece)]];
    swap(e, { ...e, id: undefined, b: node, points: first, shape: [...first] }, { ...e, id: undefined, a: node, points: second, shape: [...second] });
    return node;
  };
  const [b, a] = [nodeFor(ahead, how[0]), nodeFor(behind, how[1])];
  if (!a || !b) return undo('a roundabout is there');
  if (a === b) return undo('both ends are in one junction of the game');
  const twin = [...at(a)].find((e) => other(e, a) === b);
  if (twin?.name === way.tags.name) return undo(TWIN);
  const { tags } = way;
  let points = [...[...behind.points].reverse(), ...ahead.points.slice(1)];
  const [pa, pb] = [nodes.get(a), nodes.get(b)];
  points = [{ x: pa.x, z: pa.z }, ...points.filter((p) => dist(p, pa) > 12 && dist(p, pb) > 12), { x: pb.x, z: pb.z }];
  const base = {
    name: tags.name ?? '', oneway: ['yes', '-1'].includes(tags.oneway), limit: speedOf(tags), rank: RANK[tags.highway.replace('_link', '')],
    link: tags.highway.endsWith('_link'), lanes: 1, wide: false,
    // Its kerbs are real, but no car may use it.
    ...((tags.motor_vehicle ?? tags.vehicle ?? tags.access) === 'no' && { isShut: true }),
  };
  let shape = simplify(points, 1.2);
  const isBack = tags.oneway === '-1';
  const e = add({ ...base, a: isBack ? b : a, b: isBack ? a : b, points: isBack ? [...points].reverse() : points, shape: isBack ? [...shape].reverse() : shape });
  // A street that would meet another one almost from the side bends a little before the junction.
  for (const n of [e.a, e.b]) {
    const { sharp } = reachOf(n);
    if (!sharp.pair || sharp.angle >= SHARPEST) continue;
    if (!sharp.pair.includes(e) || lengthOf(e.shape) < 60) return undo('it meets another street at a very small angle');
    const major = sharp.pair.find((f) => f !== e);
    if (!major) return undo('it meets itself');
    const h = headingAt(major, n) + (Math.sign(between(headingAt(major, n), headingAt(e, n))) || 1) * OPENED;
    const p = nodes.get(n);
    const line = e.a === n ? e.shape : [...e.shape].reverse();
    // A junction with a wide street is larger, and the bend has to be behind it.
    for (let far = BEND, tries = 0; tries < 3; tries++) {
      const via = { x: p.x + Math.sin(h) * far, z: p.z - Math.cos(h) * far };
      const bent = [{ x: p.x, z: p.z }, via, ...line.filter((q, k) => k === line.length - 1 || dist(q, p) > far + 22)];
      e.shape = e.a === n ? bent : bent.reverse();
      const needs = reachOf(n).reach / 0.6 + 1;
      if (far >= needs) break;
      far = needs + 2;
    }
    if (reachOf(n).sharp.angle < SHARPEST) return undo('it meets another street at a very small angle');
  }
  const reaches = () => new Map([...at(e.a), ...at(e.b)].flatMap((f) => [f.a, f.b]).map((n) => [n, reachOf(n).reach]));
  // As in `fit`: a bend that is too near to a junction goes, also in the neighbours, where this moves them by less than `MOVES`.
  const here = [...new Set([...at(e.a), ...at(e.b)])];
  const old = new Map(here.map((f) => [f, smooth(f.shape)]));
  here.forEach((f) => (f.shape = [...f.shape]));
  for (let again = true; again; ) {
    const reach = reaches();
    again = false;
    for (const f of here) {
      const s = f.shape;
      again ||= s.length > 2 && (dist(s[0], s[1]) < reach.get(f.a) / 0.6 + 1 ? !!s.splice(1, 1) : dist(s.at(-1), s.at(-2)) < reach.get(f.b) / 0.6 + 1 ? !!s.splice(-2, 1) : widen(f));
    }
  }
  for (const f of here) {
    const moves = f === e ? 0 : Math.max(...old.get(f).map((p) => nearestOn(smooth(f.shape), p).far));
    if (moves > MOVES) return undo(`${f.name || 'a street'} would have to move by ${moves.toFixed(1)} m`);
  }
  for (const n of [e.a, e.b]) if (reachOf(n).sharp.angle < SHARPEST) return undo('it meets another street at a very small angle');
  const reach = reaches();
  for (const f of new Set([...at(e.a), ...at(e.b)])) {
    if (lengthOf(smooth(f.shape)) - reach.get(f.a) - reach.get(f.b) < 12) return undo(f === e ? 'it is too short between its junctions' : `${f.name || 'a street'} would be too short`);
  }
  const line = smooth(e.shape);
  const real = [...[...behind.points].reverse(), ...ahead.points.slice(1)];
  const long = lengthOf(line), ends = Math.min(OFF.ends, long / 3);
  for (let s = ends; s <= long - ends; s += 3) {
    const { far } = nearestOn(real, pointAt(line, s));
    if (far > OFF.most) return undo(`it would lie ${far.toFixed(0)} m beside its real place`);
  }
  for (let s = 0; s <= long; s += 3) {
    const p = pointAt(line, s);
    for (const f of grid.near(p, 24)) {
      if (!edges.has(f)) continue;
      const far = nearestOn(smooth(f.shape), p).far;
      if (far >= HALF_ROAD + halfOf(f) + 2 * PAVEMENT) continue;
      const shared = [e.a, e.b].filter((n) => n === f.a || n === f.b);
      if (!shared.some((n) => dist(p, nodes.get(n)) < Math.max(26, (reach.get(n) ?? 0) * 2.1 + 8))) return undo(`${f.name || 'a street'} is only ${far.toFixed(0)} m away`);
    }
  }
  // Two streets between the same two junctions cannot be told apart by the rules there: this one gets a joint.
  if (twin) {
    const middle = pointAt(e.shape, lengthOf(e.shape) / 2);
    const { piece } = nearestOn(e.shape, middle);
    const joint = newNode(middle, 'corner');
    corners.add(joint);
    const p = { ...nodes.get(joint) };
    const [one, two] = [[...e.shape.slice(0, piece), p], [p, ...e.shape.slice(piece)]];
    const parts = swap(e, { ...e, id: undefined, b: joint, points: one, shape: [...one], isBack: true }, { ...e, id: undefined, a: joint, points: two, shape: [...two], isBack: true });
    for (const f of parts) {
      const [ra, rb] = [reachOf(f.a).reach, reachOf(f.b).reach];
      const s = f.shape;
      while (s.length > 2 && dist(s[0], s[1]) < ra / 0.6 + 1) s.splice(1, 1);
      while (s.length > 2 && dist(s.at(-1), s.at(-2)) < rb / 0.6 + 1) s.splice(-2, 1);
      if (lengthOf(smooth(s)) - ra - rb < 12 || tightest(smooth(s)).radius < TIGHTEST) return undo(`${twin.name || 'a street'} joins the same two junctions, and there is no room for a joint`);
    }
  }
  if (findOverlaps().size) return undo('the pavements would overlap');
  if (findTightLanes().size) return undo('a lane would lead over the pavement');
  e.isBack = true;
}
{
  for (const w of all) if (w.type === 'way' && w.nodes && RANK[w.tags?.highway?.replace('_link', '')]) for (const n of [w.nodes[0], w.nodes.at(-1)]) waysAt.set(n, [...(waysAt.get(n) ?? []), w]);
  const results = { back: 0, not: 0 };
  // All roads keep their numbers, because other files know them. Of a road that is cut, the first piece keeps it.
  [...edges].forEach((e, k) => (e.number = k));
  for (const n of LOST) {
    const way = all.find((w) => w.type === 'way' && w.tags?.name && RANK[w.tags.highway?.replace('_link', '')] && w.nodes?.includes(n));
    if (!way) { log(`  not back: ${n}: the source has no street there`); results.not++; continue; }
    const p = place(way.geometry[way.nodes.indexOf(n)]);
    const isThere = [...edges].some((e) => e.isBack && e.name === way.tags.name && nearestOn(e.shape, p).far < 6);
    const reason = isThere ? null : putBack(way, way.nodes.indexOf(n));
    results[reason ? 'not' : 'back']++;
    log(reason ? `  not back: ${way.tags.name} (${n}): ${reason}` : `  back: ${way.tags.name} (${n})${isThere ? ', with the one before' : ''}`);
  }
  const inOrder = [], added = [];
  for (const e of edges) {
    if (e.number === undefined || inOrder[e.number]) added.push(e);
    else inOrder[e.number] = e;
  }
  edges.clear();
  [...inOrder, ...added].forEach((e) => edges.add(e));
  log('streets put back:', JSON.stringify(results), total());
}

// ---------- where a street passes over another one, nobody can turn
const bridges = straightOnly(bridgesOver(ways, place), used().map((n) => [n, nodes.get(n)]), (n) =>
  [...at(n)].map((edge) => ({ edge, name: edge.name, heading: headingAt(edge, n) })));
log('bridges with only straight on:', bridges.size, [...bridges.keys()].map((n) => [...new Set([...at(n)].map((e) => e.name))].join(' / ')).join(', '));

// ---------- directions without a way back are closed
function closeDeadEnds() {
  const ways2 = [...edges].flatMap((e) => (e.oneway ? [{ e, way: 0, from: e.a, to: e.b }] : [{ e, way: 0, from: e.a, to: e.b }, { e, way: 1, from: e.b, to: e.a }]));
  edges.forEach((e) => (e.shut = [!!e.isShut, e.isShut || e.oneway]));
  for (;;) {
    const open = ways2.filter((l) => !l.e.shut[l.way]);
    const starts = new Map();
    open.forEach((l, k) => starts.set(l.from, [...(starts.get(l.from) ?? []), k]));
    const next = open.map((l) => (starts.get(l.to) ?? []).filter((k) => open[k].e !== l.e && (bridges.get(l.to)?.get(l.e) ?? open[k].e) === open[k].e));
    const before = open.map(() => []);
    next.forEach((list, k) => list.forEach((m) => before[m].push(k)));
    const reach = (graph, start) => {
      const seen = new Set([start]);
      for (const k of seen) graph[k].forEach((m) => seen.add(m));
      return seen;
    };
    let best = new Set();
    const tried = new Set();
    for (let k = 0; k < open.length && best.size < open.length / 2; k += 1) {
      if (tried.has(k)) continue;
      const back = reach(before, k);
      const group = new Set([...reach(next, k)].filter((m) => back.has(m)));
      group.forEach((m) => tried.add(m));
      if (group.size > best.size) best = group;
    }
    const good = reach(before, [...best][0]);
    if (good.size === open.length) return new Set([...best].map((k) => open[k].e));
    open.forEach((l, k) => { if (!good.has(k)) l.e.shut[l.way] = true; });
  }
}
const inside = closeDeadEnds();
const closedOf = (e) => (e.shut[0] && e.shut[1] ? 'both' : e.shut[0] ? 'forth' : e.shut[1] && !e.oneway ? 'back' : null);
log(`to drive on: ${inside.size} roads, ${([...inside].reduce((s, e) => s + lengthOf(e.points), 0) / 1000).toFixed(0)} km; closed: ${[...edges].filter((e) => closedOf(e) === 'both').length}`);

// ---------- rules of the junctions
const ids = used();
const number = new Map(ids.map((n, k) => [n, k]));
const roadList = [...edges];
const nodeGrid = new Grid(40);
for (const n of ids) if (at(n).size > 2) nodeGrid.add(n, [nodes.get(n)]);
const lit = new Set();
for (const e of all) {
  if (e.type !== 'node' || e.tags?.highway !== 'traffic_signals') continue;
  const p = place(e);
  const near = [...nodeGrid.near(p, 40)].map((n) => [dist(nodes.get(n), p), n]).sort((x, y) => x[0] - y[0])[0];
  if (near && near[0] < 38) lit.add(near[1]);
}
const junctions = ids.map((n) => {
  const p = nodes.get(n);
  const here = [...at(n)];
  const mate = (e) => number.get(other(e, n));
  const top = Math.max(...here.map((e) => e.rank));
  const base = { x: +p.x.toFixed(2), z: +p.z.toFixed(2) };
  if (here.length < 3) return { ...base, control: 'right' };
  if (p.round) return { ...base, control: 'signs', minor: 'yield', round: p.round };
  if (lit.has(n)) {
    const main = headingAt(here.find((e) => e.rank === top), n);
    return { ...base, control: 'light', first: here.filter((e) => Math.abs(Math.cos(between(main, headingAt(e, n)))) > 0.7).map(mate), shift: (number.get(n) * 7) % 24 };
  }
  if (top >= 3 && here.some((e) => e.rank < top)) return { ...base, control: 'signs', minor: 'yield', priority: here.filter((e) => e.rank === top).map(mate) };
  return { ...base, control: 'right' };
});
const { cycleLengths, cyclewaysOn, originalLengths } = await server.ssrLoadModule('/tools/cycleways.ts');
const cycles = cyclewaysOn(ways, place, roadList.map((e) => ({ line: smooth(e.shape), name: e.name, oneway: e.oneway })));
const roads = roadList.map((e, k) => ({
  from: number.get(e.a), to: number.get(e.b), name: e.name, limit: e.limit,
  ...(e.shape.length > 2 && { via: e.shape.slice(1, -1).map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) })) }),
  ...(e.oneway && { oneway: true }), ...(closedOf(e) && { closed: closedOf(e) }), ...(e.rank < 3 && { plain: true }), ...(e.wide && { lanes: 2 }), ...(cycles[k] && { cycle: cycles[k] }),
}));
log('cycle lanes and tracks, km of both sides:', JSON.stringify(cycleLengths(roadList.map((e, k) => ({ cycle: cycles[k], long: lengthOf(e.shape) })))), '| in the files:', JSON.stringify(originalLengths(ways, place)));
log('rules:', JSON.stringify(junctions.reduce((c, j) => ({ ...c, [j.control]: (c[j.control] ?? 0) + 1 }), {})), '| one-way', roads.filter((r) => r.oneway).length);

// ---------- zebra crossings
const roadGrid = new Grid();
roadList.forEach((e, k) => {
  e.line = smooth(e.shape);
  e.k = k;
  roadGrid.add(e, e.line);
});
/** Is there a cycle track on this side of a road? */
const hasTrack = ({ e, piece }, p) => {
  const [a, b] = [e.line[piece - 1], e.line[piece]];
  const isRight = (b.x - a.x) * (p.z - a.z) > (b.z - a.z) * (p.x - a.x);
  return ['track', 'separate'].includes(cycles[e.k]?.[isRight ? 'right' : 'left']);
};
const nearRoad = (p, radius) => {
  let best = { far: Infinity };
  for (const e of roadGrid.near(p, radius)) {
    const near = nearestOn(e.line, p);
    // Measured from the kerb: a wide street may be nearer although its middle is farther away.
    if (near.far - halfOf(e) < best.far - (best.e ? halfOf(best.e) : 0)) best = { ...near, e };
  }
  return best;
};
const reaches = ids.map((n) => reachOf(n).reach);
const crossings = [];
const onRoad = new Map();
for (const e of all) {
  const { crossing, highway } = e.tags ?? {};
  if (e.type !== 'node' || highway !== 'crossing' || crossing === 'traffic_signals' || crossing === 'unmarked') continue;
  const markings = e.tags['crossing:markings'];
  if (markings === 'no' || !(markings === 'zebra' || crossing === 'zebra' || e.tags.crossing_ref === 'zebra')) continue;
  const near = nearRoad(place(e), 10);
  // Across several lanes, zebra crossings are not allowed.
  if (!(near.far < 8) || roads[near.e.k].closed === 'both' || near.e.wide) continue;
  const { k } = near.e;
  const long = lengthOf(near.e.line);
  const [start, end] = [reaches[roads[k].from] + 10, long - reaches[roads[k].to] - 10];
  const along = Math.min(end, Math.max(start, near.along));
  const others = onRoad.get(k) ?? [];
  if (end <= start || Math.abs(along - near.along) > 14 || others.some((a) => Math.abs(a - along) < 30)) continue;
  onRoad.set(k, [...others, along]);
  crossings.push({ road: k, along: +along.toFixed(1) });
}
log('zebra crossings:', crossings.length);

// ---------- buildings, in squares
const area = (s) => s.reduce((sum, p, k) => sum + p.x * s[(k + 1) % s.length].z - s[(k + 1) % s.length].x * p.z, 0) / 2;
const MODERN = new Set(['office', 'commercial', 'hotel', 'retail', 'university', 'hospital', 'school', 'public', 'industrial', 'warehouse', 'supermarket', 'train_station', 'civic']);
const HOUSES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow']);
const SMALL = new Set(['garage', 'garages', 'shed', 'service', 'carport', 'hut', 'greenhouse', 'kiosk', 'allotment_house']);
const buildings = architecture(from);
const squares = new Map();
const squareKey = (p) => `${Math.floor(p.x / SQUARE)}_${Math.floor(p.z / SQUARE)}`;
const squareOf = (p) => {
  const key = squareKey(p);
  if (!squares.has(key)) squares.set(key, { blocks: [], trees: [] });
  return squares.get(key);
};
/** Metres that a house needs from the kerb */
const SPACE = 1.7;
const count = { all: 0, moved: 0, out: 0, known: 0, tallest: 0 };
for (const e of all) {
  if (!e.tags?.building || ['roof', 'bridge', 'no', 'ruins', 'construction'].includes(e.tags.building) || e.tags.location === 'underground') continue;
  const rings = e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
  for (const ring of rings) {
    if (!ring || ring.length < 4 || ring.some((g) => !g)) continue;
    let shape = ring.map(place).slice(0, -1);
    let k = 0;
    shape.forEach((p, n) => { if (dist(p, shape[0]) > dist(shape[k], shape[0])) k = n; });
    shape = [...simplify(shape.slice(0, k + 1), 0.35).slice(0, -1), ...simplify([...shape.slice(k), shape[0]], 0.35).slice(0, -1)];
    if (shape.length < 3) continue;
    const original = shape;
    const size = Math.abs(area(shape));
    let touched = false;
    shape = shape.map((p) => {
      const ring = ringAt(p, SPACE);
      if (ring) {
        touched = true;
        const s = (ring.outer + SPACE) / Math.max(dist(p, ring), 0.01);
        return { x: ring.x + (p.x - ring.x) * s, z: ring.z + (p.z - ring.z) * s };
      }
      const near = nearRoad(p, HALF_AVENUE + SPACE);
      const least = near.e ? halfOf(near.e) + SPACE : 0;
      if (!(near.far < least)) return p;
      touched = true;
      const s = least / Math.max(near.far, 0.01);
      return { x: near.x + (p.x - near.x) * s, z: near.z + (p.z - near.z) * s };
    });
    const blocked = shape.some((p, n) => {
      const q = shape[(n + 1) % shape.length];
      const steps = Math.ceil(dist(p, q) / 2) || 1;
      return Array.from({ length: steps }, (_, m) => mix(p, q, m / steps)).some((c) => {
        const near = nearRoad(c, HALF_AVENUE + SPACE);
        return (near.e && near.far < halfOf(near.e) + SPACE - 0.6) || ringAt(c, SPACE - 0.6);
      });
    });
    if (Math.abs(area(shape)) < 12 || blocked || Math.abs(area(shape)) < size * 0.5) { count.out++; continue; }
    if (touched) count.moved++;
    if (area(shape) < 0) shape.reverse();
    const { building } = e.tags;
    const levels = parseFloat(e.tags['building:levels']);
    const small = SMALL.has(building) || size < 45;
    const modern = !small && (MODERN.has(building) || levels > 8 || size > 1500);
    const usual = small ? 1 : HOUSES.has(building) ? 2 : modern ? (size > 1500 ? 3 : 4) : size < 160 ? 2 : 4;
    const known = parseFloat(e.tags.height);
    if (known || levels) count.known++;
    const height = Math.min(300, known || (levels || usual) * (modern ? 3.4 : small ? 2.7 : 3.2) + (small ? 0.2 : 0.6));
    count.all++;
    count.tallest = Math.max(count.tallest, height);
    const blocks = squareOf(shape[0]).blocks;
    blocks.push([small && !(levels > 1) ? 's' : modern ? 'm' : 'o', +height.toFixed(1), e.id % 1000, ...shape.flatMap((p) => [Math.round(p.x * 10), Math.round(p.z * 10)])]);
    buildings.add(squareKey(shape[0]), blocks.length - 1, blocks.at(-1), e, original, size);
  }
}
log('architecture:', buildings.report());
log('buildings:', JSON.stringify(count));

// ---------- trees
let trees = 0;
for (const e of all) {
  if (e.type !== 'node' || e.tags?.natural !== 'tree') continue;
  let p = place(e);
  const near = nearRoad(p, 10);
  const ring = ringAt(p, 1.4);
  if (ring ? dist(p, ring) > ring.inner - 1.4 : near.e && near.far < halfOf(near.e) + 1.4) continue;
  // A tree does not stand on the cycle track, but directly behind it.
  const behind = near.e ? halfOf(near.e) + 2.6 : 0;
  if (near.far < behind && hasTrack(near, p)) p = mix(near, p, behind / near.far);
  squareOf(p).trees.push(Math.round(p.x * 10), Math.round(p.z * 10));
  trees++;
}

// ---------- water, forests and parks
/** Joins the pieces of a border to closed lines */
function ringsOf(pieces) {
  const rest = pieces.map((p) => [...p]);
  const rings = [];
  while (rest.length) {
    const ring = rest.pop();
    for (let again = true; again && dist(ring[0], ring[ring.length - 1]) > 0.5; ) {
      again = false;
      for (let k = 0; k < rest.length; k++) {
        const end = ring[ring.length - 1];
        const p = rest[k];
        if (dist(p[0], end) < 0.5) ring.push(...p.slice(1));
        else if (dist(p[p.length - 1], end) < 0.5) ring.push(...[...p].reverse().slice(1));
        else continue;
        rest.splice(k, 1);
        again = true;
        break;
      }
    }
    // A border with a gap would fill the wrong side.
    if (dist(ring[0], ring[ring.length - 1]) < 1) rings.push(ring);
  }
  return rings;
}
const land = [];
for (const e of all) {
  const { natural, landuse, leisure } = e.tags ?? {};
  const kind = natural === 'water' ? 'w' : landuse === 'forest' || natural === 'wood' ? 'f' : ['park', 'garden'].includes(leisure) ? 'p' : null;
  if (!kind || e.type === 'node') continue;
  const lines = (role) => (e.members ?? []).filter((m) => m.role === role && m.geometry).map((m) => m.geometry.filter(Boolean).map(place));
  const outer = e.type === 'way' ? [e.geometry.map(place)] : ringsOf(lines('outer'));
  const inner = e.type === 'way' ? [] : ringsOf(lines('inner'));
  for (const ring of outer) {
    if (ring.length < 4 || Math.abs(area(ring)) < (kind === 'w' ? 150 : 600)) continue;
    // Only what is near the city
    if (!ring.some((p) => Math.abs(p.x) < 15000 && Math.abs(p.z) < 13500)) continue;
    const pack = (r) => simplify([...r.slice(0, Math.ceil(r.length / 2) + 1)], 1.5).slice(0, -1).concat(simplify([...r.slice(Math.ceil(r.length / 2)), r[0]], 1.5)).flatMap((p) => [Math.round(p.x), Math.round(p.z)]);
    land.push([kind, pack(ring), ...inner.filter((r) => r.length > 3 && Math.abs(area(r)) > 200).map(pack)]);
  }
}
log(`trees: ${trees}; water, forests and parks: ${land.length}`);

// ---------- districts: places to begin
const layer = (name) => JSON.parse(readFileSync(`${from}/layers/${name}.json`, 'utf8')).elements;
const city = new game.Network(junctions, roads);
// At a roundabout, such a rule is about the direction of the ring.
const restrictions = forbiddenTurns(layer('turns'), city, place, game.turnInto).filter(([from]) => !city.links[from].to.round);
log('prohibited turns:', restrictions.length);
for (const [n, straight] of bridges)
  for (const [e, f] of straight) {
    const into = city.roads[roadList.indexOf(e)].links.find((l) => l.to.id === number.get(n));
    for (const { out } of into.to.arms) {
      const isKnown = restrictions.some(([from, to]) => from === into.id && to === out.id);
      if (!into.closed && !out.closed && out.road !== into.road && out.road.id !== roadList.indexOf(f) && !isKnown) restrictions.push([into.id, out.id]);
    }
  }
log('with the bridges:', restrictions.length);
const { applyRoadRules } = await server.ssrLoadModule('/tools/roadRules.ts');
const { applySpeedLimits } = await server.ssrLoadModule('/tools/speedLimits.ts');
log('speed limits:', JSON.stringify(applySpeedLimits(ways, place, city, roads)));
const mapped = applyRoadRules(ways, all.filter(e => e.type === 'node'), place, new game.Network(junctions, roads, restrictions), junctions);
log('mapped approaches:', JSON.stringify(mapped.counts));
log('  not mapped:', JSON.stringify(mapped.missed));
const suburbs = all.filter((e) => e.type === 'node' && e.tags?.place === 'suburb');
const districts = districtStarts(layer('areas'), suburbs, place, city, crossings, game.lanePoint);
log('districts:', districts.length, districts.map((d) => d.name).join(', '));

// Only its own files: the layers of other tools stay, because the sources of some of them were asked for once and are not kept.
mkdirSync(to, { recursive: true });
const { own, layers } = splitFiles(readdirSync(to));
for (const file of own) rmSync(`${to}/${file}`);
let bytes = 0;
const write = (name, data) => {
  const text = JSON.stringify(data);
  bytes += text.length;
  writeFileSync(`${to}/${name}.json`, text);
};
write('districts', districts.map((d) => d.name));
write('streets', { square: SQUARE, squares: [...squares.keys()], districts, junctions, roads, crossings, restrictions, architecture: buildings.details, skyline: buildings.skyline });
write('land', land);
write('places', namedPlaces(all));
for (const [key, s] of squares) write(key, s);
log(`written: ${squares.size + 4} files, ${(bytes / 1e6).toFixed(1)} MB`);
if (layers.length) log('kept, but made for the roads and houses before; run their tools again:', layers.join(', '));
await server.close();
