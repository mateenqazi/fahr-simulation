// Rules for the buildings, shared by importCity.mjs, improveBuildings.mjs and houseTypes.mjs, so that all three give the same.
import { readdirSync, readFileSync } from 'node:fs';
import { place } from './coordinates.mjs';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
/** Above 0 when the corners go with the clock, seen from above */
export const area = (s) => s.reduce((sum, p, k) => sum + p.x * s[(k + 1) % s.length].z - s[(k + 1) % s.length].x * p.z, 0) / 2;
const toPiece = (p, a, b) => {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  const q = { x: a.x + dx * t, z: a.z + dz * t };
  return { ...q, far: dist(p, q) };
};
const inside = (p, shape) => {
  let is = false;
  for (let k = 0, m = shape.length - 1; k < shape.length; m = k++) {
    const [a, b] = [shape[k], shape[m]];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) is = !is;
  }
  return is;
};
const boxOf = (s) => [Math.min(...s.map((p) => p.x)), Math.min(...s.map((p) => p.z)), Math.max(...s.map((p) => p.x)), Math.max(...s.map((p) => p.z))];

// ---------- what counts as a building
const NONE = new Set(['roof', 'bridge', 'no', 'ruins', 'construction']);
const isBuilding = (tags) => !!tags?.building && !NONE.has(tags.building) && tags.location !== 'underground';

/** Leaves out points that change a line by less than `most` metres */
function simplify(points, most) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  let [far, at] = [0, 0];
  for (let k = 1; k < points.length - 1; k++) {
    const d = toPiece(points[k], a, b).far;
    if (d > far) [far, at] = [d, k];
  }
  if (far <= most) return [a, b];
  return [...simplify(points.slice(0, at + 1), most).slice(0, -1), ...simplify(points.slice(at), most)];
}
/** The same for a closed outline */
function simplifyRing(shape, most) {
  let k = 0;
  shape.forEach((p, n) => { if (dist(p, shape[0]) > dist(shape[k], shape[0])) k = n; });
  return [...simplify(shape.slice(0, k + 1), most).slice(0, -1), ...simplify([...shape.slice(k), shape[0]], most).slice(0, -1)];
}

/** Every outline of the source that is a building, in its order: the element, its corners in metres and its ground area */
export function outlinesOf(elements) {
  const list = [];
  for (const e of elements) {
    if (!isBuilding(e.tags)) continue;
    const rings = e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
    for (const ring of rings) {
      if (!ring || ring.length < 4 || ring.some((g) => !g)) continue;
      const shape = simplifyRing(ring.map(place).slice(0, -1), 0.35);
      if (shape.length >= 3) list.push({ element: e, shape, size: Math.abs(area(shape)) });
    }
  }
  return list;
}

/** The buildings and named streets of the source files. A later file replaces what an earlier one says, as in importCity.mjs. */
export function readSource(from) {
  const elements = new Map();
  for (const file of readdirSync(from).filter((f) => f.endsWith('.json')))
    for (const e of JSON.parse(readFileSync(`${from}/${file}`, 'utf8')).elements)
      if (e.tags?.building || (e.type === 'way' && e.tags?.highway && e.tags.name)) elements.set(e.type + e.id, e);
  const all = [...elements.values()];
  return { outlines: outlinesOf(all), streets: all.filter((e) => !e.tags.building && e.geometry) };
}

// ---------- kind and height
const MODERN = new Set(['office', 'commercial', 'hotel', 'retail', 'university', 'hospital', 'school', 'public', 'industrial', 'warehouse', 'supermarket', 'train_station', 'civic']);
const HOUSES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow']);
const FLATS = new Set(['apartments', 'residential']);
const HALLS = new Set(['industrial', 'warehouse', 'supermarket']);
const OFFICES = new Set(['office', 'commercial', 'hotel']);
const SMALL = new Set(['garage', 'garages', 'shed', 'service', 'carport', 'hut', 'greenhouse', 'kiosk', 'allotment_house']);
/** Parts of the city with closed rows of tall houses */
export const INNER = new Set(['Nordend Ost', 'Nordend West', 'Westend Nord', 'Westend Süd', 'Bornheim', 'Bockenheim', 'Ostend', 'Sachsenhausen Nord', 'Bahnhofsviertel', 'Gutleutviertel', 'Innenstadt', 'Altstadt']);
/**
 * Metres of the walls where the map says nothing about the height: ESTIMATES. They are the medians of the buildings of the same
 * kind that the state of Hesse has measured (5,750 buildings, mostly around the starting places of the districts),
 * for ground areas below 100, 160 and 300 square metres and above. A null has too few measured buildings; there, the usual number of storeys counts.
 */
export const WALLS = {
  flats: { outer: [7.9, 9.8, 10.5, null], inner: [13.9, 16, 16.4, null] },
  other: { outer: [6.8, 8.2, 8.9, 8.7], inner: [10.7, 15, 16.3, 15.7] },
  /** Without an address: in the yard */
  yard: { outer: [5, 5.5, 5.4, 7.1], inner: [7.1, 8, 8.1, 9.3] },
  houses: { outer: [6.5, 6.8, null, null], inner: [null, null, null, null] },
  /** Halls and markets, and offices, of any size; so few are measured that these two are rough. */
  halls: { outer: [5.9] },
  offices: { outer: [null], inner: [21.2] },
};
/** Which row and column of the table a building belongs to; null for those that it does not describe */
export function groupOf(tags, size, part) {
  const has = !!tags['addr:housenumber'];
  const { building } = tags;
  if (HALLS.has(building)) return ['halls', 'outer', 0];
  if (OFFICES.has(building)) return ['offices', INNER.has(part) ? 'inner' : 'outer', 0];
  // Schools, stations and the like: too few are measured.
  if (MODERN.has(building) || size > 1500) return null;
  const row = FLATS.has(building) ? (has ? 'flats' : null) : HOUSES.has(building) ? (has ? 'houses' : null) : has ? 'other' : 'yard';
  return row && [row, INNER.has(part) ? 'inner' : 'outer', size < 100 ? 0 : size < 160 ? 1 : size < 300 ? 2 : 3];
}

/** Kind and height of the walls, and from where the height is: `t` the height is tagged, `l` the storeys are, `e` it is estimated */
export function heightOf(tags, size, part, walls = WALLS) {
  const { building } = tags;
  const levels = parseFloat(tags['building:levels']);
  const small = SMALL.has(building) || size < 45;
  const modern = !small && (MODERN.has(building) || levels > 8 || size > 1500);
  const kind = small && !(levels > 1) ? 's' : modern ? 'm' : 'o';
  const known = parseFloat(tags.height);
  const usual = small ? 1 : HOUSES.has(building) ? 2 : modern ? (size > 1500 ? 3 : 4) : size < 160 ? 2 : 4;
  let height = known || (levels || usual) * (modern ? 3.4 : small ? 2.7 : 3.2) + (small ? 0.2 : 0.6);
  if (!known && !levels && !small) {
    const group = groupOf(tags, size, part);
    height = (group && walls[group[0]][group[1]][group[2]]) ?? height;
  }
  return { kind, height: +Math.min(300, height).toFixed(1), from: known ? 't' : levels ? 'l' : 'e' };
}

// ---------- buildings that stand in the way of the simplified roads
/** Metres that an added building keeps from the kerb: the whole pavement, with a cycle track on it */
const PAVEMENT = 3.8;
/** Metres from the middle of a railway or tram track, and from the edge of a platform */
const TRACK = 2;
const PLATFORM = 0.4;
/** Below this ground area in square metres, nobody misses a building. */
const LEAST = 45;
/** What is left of a building has to have this share of its area, and so many square metres. */
const SHARE = 0.25;
const REST = 40;
/** Area divided by half the edge: a narrower rest looks like a screen and not like a house. */
const NARROW = 3.2;

/** All lines from which an added building keeps away, each with its distance */
export function wayFinder(network, details) {
  const CELL = 40;
  const cells = new Map();
  const add = (a, b, need) => {
    for (let i = Math.floor((Math.min(a.x, b.x) - need) / CELL); i <= Math.floor((Math.max(a.x, b.x) + need) / CELL); i++)
      for (let j = Math.floor((Math.min(a.z, b.z) - need) / CELL); j <= Math.floor((Math.max(a.z, b.z) + need) / CELL); j++) {
        const key = `${i} ${j}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push([a, b, need]);
      }
  };
  const line = (points, need) => points.slice(1).forEach((b, k) => add(points[k], b, need));
  for (const { path, half } of network.roads) line(path.points, half + PAVEMENT);
  for (const { round, x, z } of network.nodes) if (round) add({ x, z }, { x, z }, round.outer + PAVEMENT);
  const points = (list) => Array.from({ length: list.length / 2 }, (_, k) => ({ x: list[2 * k] / 10, z: list[2 * k + 1] / 10 }));
  for (const kind of ['rail', 'tram', 'light_rail']) for (const [, ...list] of details?.[kind] ?? []) line(points(list), TRACK);
  for (const [, , , , ...list] of details?.platforms ?? []) line(points(list), PLATFORM);
  /** The line that needs most room here, and how many metres are missing; null where there is enough */
  return (p) => {
    let worst = null;
    for (const [a, b, need] of cells.get(`${Math.floor(p.x / CELL)} ${Math.floor(p.z / CELL)}`) ?? []) {
      const q = toPiece(p, a, b);
      const missing = need - q.far;
      if (missing > 0.02 && missing > (worst?.missing ?? 0)) worst = { missing, need, q, a, b };
    }
    return worst;
  };
}

const pointsOn = (shape, step) => shape.flatMap((p, k) => {
  const q = shape[(k + 1) % shape.length];
  const count = Math.ceil(dist(p, q) / step) || 1;
  return Array.from({ length: count }, (_, m) => mix(p, q, m / count));
});

/** The parts of an outline on that side of a line to which `n` looks. An L can fall into several. */
export function cut(shape, q, n) {
  const side = (p) => (p.x - q.x) * n.x + (p.z - q.z) * n.z;
  const sides = shape.map(side);
  if (sides.every((s) => s >= 0)) return [shape];
  if (sides.every((s) => s < 0)) return [];
  /** Pieces of the outline on the right side, each from one crossing of the line to the next */
  const chains = [];
  const first = sides.findIndex((s, k) => s < 0 && sides[(k + 1) % shape.length] >= 0);
  const crossing = (k) => mix(shape[k], shape[(k + 1) % shape.length], sides[k] / (sides[k] - sides[(k + 1) % shape.length]));
  for (let m = 0; m < shape.length; m++) {
    const k = (first + m) % shape.length;
    const next = (k + 1) % shape.length;
    if (sides[k] < 0 && sides[next] >= 0) chains.push([crossing(k)]);
    if (sides[next] >= 0) chains.at(-1).push(shape[next]);
    if (sides[k] >= 0 && sides[next] < 0) chains.at(-1).push(crossing(k));
  }
  // Along the line, the inside of the building lies between the first and the second crossing, the third and the fourth, and so on.
  const along = (p) => (p.x - q.x) * n.z - (p.z - q.z) * n.x;
  const ends = chains.flatMap((c, k) => [{ k, isStart: true, t: along(c[0]) }, { k, isStart: false, t: along(c.at(-1)) }]).sort((a, b) => a.t - b.t);
  const partner = (k, isStart) => ends[ends.findIndex((e) => e.k === k && e.isStart === isStart) ^ 1];
  const done = new Set();
  const parts = [];
  for (let k = 0; k < chains.length; k++) {
    if (done.has(k)) continue;
    const part = [];
    for (let c = k; !done.has(c); ) {
      done.add(c);
      part.push(...chains[c]);
      const next = partner(c, false);
      if (!next?.isStart) return [];
      c = next.k;
    }
    parts.push(part);
  }
  return parts.filter((p) => p.length > 2);
}
const largest = (parts) => parts.reduce((best, p) => (!best || Math.abs(area(p)) > Math.abs(area(best)) ? p : best), null);

/** Do two buildings share more than a wall? Rounded corners make neighbours overlap by a hand's breadth. */
function overlaps(a, b) {
  const [p, q] = [boxOf(a), boxOf(b)];
  const box = [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])];
  if (box[0] >= box[2] || box[1] >= box[3]) return false;
  const isDeep = (c, s) => inside(c, s) && s.every((from, k) => toPiece(c, from, s[(k + 1) % s.length]).far > 0.15);
  for (let x = box[0] + 0.15; x < box[2]; x += 0.3) for (let z = box[1] + 0.15; z < box[3]; z += 0.3) if (isDeep({ x, z }, a) && isDeep({ x, z }, b)) return true;
  return false;
}

/**
 * Finds a place for a building that the simplified roads of the game would run through. What stands on the road, its pavement or a track
 * is cut off along the kerb, and what stands in one of the `neighbours` along its wall. Null when too little is left.
 */
export function fit({ shape: original, size }, wayAt, neighbours) {
  if (size < LEAST) return null;
  let shape = area(original) < 0 ? [...original].reverse() : original;
  const isTooSmall = (s) => !s || area(s) < Math.max(REST, size * SHARE) || (2 * area(s)) / s.reduce((sum, p, k) => sum + dist(p, s[(k + 1) % s.length]), 0) < NARROW / 2;
  const worstOf = (s) => pointsOn(s, 0.5).reduce((worst, p) => {
    const way = wayAt(p);
    return way && way.missing > (worst?.missing ?? 0) ? { ...way, p } : worst;
  }, null);
  for (let round = 0; ; round++) {
    const way = worstOf(shape);
    if (!way) break;
    if (round > 20) return null;
    const { p, q, a, b, need } = way;
    const long = dist(a, b);
    // Along the road; at its end and around a roundabout, across the way to it
    const isBeside = long > 0 && dist(q, a) > 0.01 && dist(q, b) > 0.01;
    const n = isBeside || q.far < 0.05 ? (long ? { x: (b.z - a.z) / long, z: (a.x - b.x) / long } : { x: 1, z: 0 }) : { x: (p.x - q.x) / q.far, z: (p.z - q.z) / q.far };
    const at = (sign) => cut(shape, { x: q.x + n.x * sign * (need + 0.05), z: q.z + n.z * sign * (need + 0.05) }, { x: n.x * sign, z: n.z * sign });
    shape = largest([...at(1), ...at(-1)]);
    if (isTooSmall(shape)) return null;
  }
  for (const other of neighbours(boxOf(shape))) {
    if (!overlaps(shape, other)) continue;
    const parts = other.flatMap((a, k) => {
      const b = other[(k + 1) % other.length];
      const long = dist(a, b);
      return long ? cut(shape, a, { x: (b.z - a.z) / long, z: (a.x - b.x) / long }) : [];
    });
    shape = largest(parts.filter((s) => !overlaps(s, other)));
    if (isTooSmall(shape)) return null;
  }
  shape = simplifyRing(shape, 0.12).map((p) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }));
  shape = shape.filter((p, k) => dist(p, shape[(k + 1) % shape.length]) > 0.25);
  // Rounding and simplifying move a wall by some centimetres.
  if (shape.length < 3 || isTooSmall(shape) || (worstOf(shape)?.missing ?? 0) > 0.3) return null;
  return shape;
}

/** The numbers of a building in the file of its square */
export const rowOf = ({ kind, height }, id, shape) => [kind, height, id % 1000, ...shape.flatMap((p) => [Math.round(p.x * 10), Math.round(p.z * 10)])];

/** Finds the buildings that are already on the map, near a box. The first corner decides about the square, so a long one reaches into others. */
export function blockIndex() {
  const CELL = 60;
  const cells = new Map();
  const keys = ([x0, z0, x1, z1]) => {
    const list = [];
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) list.push(`${i} ${j}`);
    return list;
  };
  return {
    add: (shape) => { for (const key of keys(boxOf(shape))) cells.set(key, [...(cells.get(key) ?? []), shape]); },
    near: (box) => [...new Set(keys(box).flatMap((key) => cells.get(key) ?? []))],
  };
}

/**
 * Finds the outline of the source for a building of the map. The map keeps the last three digits of its number, and all corners that no road has moved.
 * Where every corner is moved, the nearest outline with these digits counts.
 */
export function matcher(outlines) {
  const byCorner = new Map(), byNumber = new Map();
  const put = (map, key, o) => (map.has(key) ? map.get(key).push(o) : map.set(key, [o]));
  for (const o of outlines) {
    o.box = boxOf(o.shape);
    const style = o.element.id % 1000;
    put(byNumber, style, o);
    for (const p of o.shape) put(byCorner, `${style} ${Math.round(p.x * 10)} ${Math.round(p.z * 10)}`, o);
  }
  return ([, , style, ...list]) => {
    const votes = new Map();
    const shape = [];
    for (let k = 0; k < list.length; k += 2) {
      shape.push({ x: list[k] / 10, z: list[k + 1] / 10 });
      const here = new Set();
      for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) for (const o of byCorner.get(`${style} ${list[k] + dx} ${list[k + 1] + dz}`) ?? []) here.add(o);
      for (const o of here) votes.set(o, (votes.get(o) ?? 0) + 1);
    }
    const size = Math.abs(area(shape));
    if (votes.size) return [...votes].sort(([a, m], [b, n]) => n - m || Math.abs(a.size - size) - Math.abs(b.size - size))[0][0];
    const box = boxOf(shape);
    let best = null;
    for (const o of byNumber.get(style) ?? []) {
      const far = Math.max(...box.map((v, k) => Math.abs(v - o.box[k])));
      if (far < (best?.far ?? 20)) best = { o, far };
    }
    return best?.o;
  };
}
