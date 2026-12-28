// Real house numbers of Frankfurt, from the same files as the map:
//   node tools/addresses.mjs data/city
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { place } from './coordinates.mjs';

/** A house without a street belongs to the nearest one, but only when no other street is about as near. */
const NEAR = 40;
const CLEARER = 1.5;
/** A longer row, for example "1-99", is a mistake and not one house. */
const MOST = 30;
const CELL = 60;

const letters = (a, b) => Array.from({ length: b.charCodeAt(0) - a.charCodeAt(0) + 1 }, (_, k) => String.fromCharCode(a.charCodeAt(0) + k));

/** Every number that somebody can look for: "12-14" is 12 and 14, "9a-c" is 9a, 9b and 9c, "3a;3b" is 3a and 3b. */
export function numbersOf(written) {
  const list = written.replace(/[–—]/g, '-').split(/[;,/+]|(?<=\d)\.(?=\d)/).flatMap((part) => {
    const text = part.trim().replace(/\s*-\s*/g, '-').replace(/(\d+)\s*([a-zA-Z])(?=$|-)/g, (_, n, l) => n + l.toLowerCase());
    const row = text.match(/^(\d+)([a-z]?)-(\d*)([a-z]?)$/);
    if (!row || !(row[3] || row[4])) return text.split(/-(?=\d)/);
    const [first, last] = [Number(row[1]), Number(row[3] || row[1])];
    if (first === last) return [...(row[2] ? [] : [`${first}`]), ...(row[4] ? letters(row[2] || 'a', row[4]).map((l) => first + l) : [])];
    // Even and odd numbers are on different sides of a street.
    const step = (last - first) % 2 ? 1 : 2;
    if (last < first || (last - first) / step > MOST) return [first + row[2], last + row[4]];
    return Array.from({ length: (last - first) / step + 1 }, (_, k) => `${first + k * step}${k ? '' : row[2]}${first + k * step === last ? row[4] : ''}`);
  });
  return [...new Set(list.filter((n) => /\d/.test(n)))];
}

const inside = (p, ring) => {
  let is = false;
  for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) {
    const [a, b] = [ring[k], ring[m]];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) is = !is;
  }
  return is;
};
const areaOf = (ring) => ring.reduce((sum, p, k) => sum + p.x * ring[(k + 1) % ring.length].z - ring[(k + 1) % ring.length].x * p.z, 0) / 2;

/** A place that is really in the building. The middle of an L is not. */
export function insideOf(ring) {
  const [o] = ring;
  let [sum, x, z] = [0, 0, 0];
  ring.forEach((p, k) => {
    const q = ring[(k + 1) % ring.length];
    const cross = (p.x - o.x) * (q.z - o.z) - (q.x - o.x) * (p.z - o.z);
    sum += cross;
    x += cross * (p.x + q.x - 2 * o.x);
    z += cross * (p.z + q.z - 2 * o.z);
  });
  const middle = sum ? { x: o.x + x / (3 * sum), z: o.z + z / (3 * sum) } : o;
  if (inside(middle, ring)) return middle;
  // The widest piece of the building on the line through its middle
  const cuts = ring.flatMap((a, k) => {
    const b = ring[(k + 1) % ring.length];
    return a.z > middle.z !== b.z > middle.z ? [((b.x - a.x) * (middle.z - a.z)) / (b.z - a.z) + a.x] : [];
  }).sort((a, b) => a - b);
  let best = [o.x, o.x];
  for (let k = 0; k + 1 < cuts.length; k += 2) if (cuts[k + 1] - cuts[k] > best[1] - best[0]) best = [cuts[k], cuts[k + 1]];
  return { x: (best[0] + best[1]) / 2, z: middle.z };
}

const toLine = (p, a, b) => {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
};

/** Answers which street is clearly the nearest one. */
function streetFinder(elements) {
  const cells = new Map();
  for (const { type, tags, geometry } of elements) {
    if (type !== 'way' || !tags?.highway || !tags.name || !geometry) continue;
    const line = geometry.map(place);
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      for (let i = Math.floor(Math.min(a.x, b.x) / CELL) - 1; i <= Math.max(a.x, b.x) / CELL + 1; i++)
        for (let j = Math.floor(Math.min(a.z, b.z) / CELL) - 1; j <= Math.max(a.z, b.z) / CELL + 1; j++) {
          const key = `${i}_${j}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push([tags.name, a, b]);
        }
    }
  }
  return (p) => {
    const far = new Map();
    for (const [name, a, b] of cells.get(`${Math.floor(p.x / CELL)}_${Math.floor(p.z / CELL)}`) ?? []) far.set(name, Math.min(far.get(name) ?? Infinity, toLine(p, a, b)));
    const [first, second] = [...far].sort((a, b) => a[1] - b[1]);
    return first && first[1] < NEAR && !(second && second[1] < first[1] * CLEARER) ? first[0] : null;
  };
}

export function addresses(elements) {
  const nearest = streetFinder(elements);
  const count = { buildings: 0, street: 0, estimated: 0, skipped: 0, elsewhere: 0, addresses: 0 };
  const lists = { streets: new Map(), estimated: new Map() };
  for (const e of elements) {
    const t = e.tags ?? {};
    if (!t['addr:housenumber'] || !t.building) continue;
    count.buildings++;
    const city = t['addr:city'];
    // The map reaches a little into the towns around Frankfurt; their streets have the same names.
    if (city && !/frankfurt|harheim/i.test(city)) { count.elsewhere++; continue; }
    const rings = e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.role === 'outer').map((m) => m.geometry);
    const shapes = rings.filter((r) => r?.length > 3 && r.every(Boolean)).map((r) => r.map(place).slice(0, -1)).sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)));
    const p = shapes.length ? insideOf(shapes[0]) : null;
    const written = (t['addr:street'] ?? (/^frankfurt/i.test(t['addr:place']) ? undefined : t['addr:place']))?.replace(/\s+/g, ' ').trim();
    const street = written || (p && nearest(p));
    const numbers = numbersOf(t['addr:housenumber']);
    if (!p || !street || !numbers.length) { count.skipped++; continue; }
    const list = written ? lists.streets : lists.estimated;
    count[written ? 'street' : 'estimated']++;
    count.addresses += numbers.length;
    if (!list.has(street)) list.set(street, []);
    for (const n of numbers) list.get(street).push([/^[1-9]\d*$/.test(n) ? Number(n) : n, Math.round(p.x * 10), Math.round(p.z * 10)]);
  }
  // One row for each street: its name, a first place, and then each number with its distance to that place. This is a third of the size.
  const pack = (map) => [...map].sort(([a], [b]) => a.localeCompare(b, 'de')).map(([name, list]) => {
    list.sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10) || String(a[0]).localeCompare(String(b[0]), 'de'));
    const [, x, z] = list[0];
    return [name, x, z, ...list.flatMap(([n, a, b]) => [n, a - x, b - z])];
  });
  return { count, streets: pack(lists.streets), estimated: pack(lists.estimated) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const from = process.argv[2];
  let date = '';
  const elements = new Map();
  // The last file has the shapes of the relations, so it replaces what was read before.
  for (const file of readdirSync(from).filter((f) => f.endsWith('.json')).sort()) {
    const data = JSON.parse(readFileSync(`${from}/${file}`, 'utf8'));
    if (data.osm3s.timestamp_osm_base > date) date = data.osm3s.timestamp_osm_base;
    for (const e of data.elements) elements.set(e.type + e.id, { ...elements.get(e.type + e.id), ...e });
  }
  const { count, streets, estimated } = addresses([...elements.values()]);
  if (!streets.length) throw Error('No addresses');
  console.log(count, 'streets:', streets.length);
  writeFileSync('public/maps/frankfurt/addresses.json', `${JSON.stringify({ date, streets, estimated })}\n`);
}
