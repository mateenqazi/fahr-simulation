// Finds the real names of public buildings, skyscrapers and parks, by which people know a place:
//   node tools/places.mjs data/city public/maps/frankfurt
// Names of shops, hotels, restaurants, companies and doctors are left out on purpose.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { place } from './coordinates.mjs';

const TOWER = 65;
/** The first fitting line counts. */
const KINDS = [
  ['church', (t) => t.amenity === 'place_of_worship' || ['church', 'cathedral', 'chapel', 'mosque', 'synagogue'].includes(t.building)],
  ['school', (t) => ['school', 'university', 'college'].includes(t.amenity) || ['school', 'university', 'college'].includes(t.building)],
  ['hospital', (t) => t.amenity === 'hospital' || t.building === 'hospital'],
  ['culture', (t) => ['museum', 'attraction', 'gallery'].includes(t.tourism) || ['theatre', 'arts_centre', 'library', 'community_centre'].includes(t.amenity) || ['building', 'yes', 'castle', 'monument', 'memorial', 'tower', 'city_gate'].includes(t.historic)],
  ['public', (t) => ['townhall', 'police', 'fire_station', 'courthouse'].includes(t.amenity) || ['train_station', 'exhibition_hall', 'public', 'government', 'civic', 'stadium'].includes(t.building) || (t.railway === 'station' && t.building) || (t.building === 'transportation' && /Terminal/.test(t.name))],
  ['tower', (t) => t.building && (parseFloat(t.height) >= TOWER || parseFloat(t['building:levels']) >= 19)],
  ['park', (t) => t.leisure === 'park'],
];
/** Such names help nobody: "Haus 25A", "405", "Halle 4" */
const EMPTY = /^haus [\da-z]{1,4}(\/.*)?$|^((haus|gebäude|bau|bauteil|block|geb\.?)\s*)?[\d\s./-]*[a-z]?[\d\s./-]*$|trauerhalle|^(turnhalle|sporthalle|mensa|aula|pavillon|kapelle|kirche|schule|hangar)$|praxis|gmbh|container|^neubau$|^[a-z]-bau$|asservaten|hotel|american express|flugsteig|\bAG\b|sex|ehem/i;

const lineOf = (e) => (e.type === 'way' ? e.geometry : (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry).sort((a, b) => b.geometry.length - a.geometry.length)[0]?.geometry);

/** The centre of an area and its size */
function centre(points) {
  let [area, x, z] = [0, 0, 0];
  const [o] = points;
  points.forEach((p, k) => {
    const q = points[(k + 1) % points.length];
    const cross = (p.x - o.x) * (q.z - o.z) - (q.x - o.x) * (p.z - o.z);
    area += cross;
    x += (p.x + q.x - 2 * o.x) * cross;
    z += (p.z + q.z - 2 * o.z) * cross;
  });
  return Math.abs(area) < 1 ? null : { x: o.x + x / (3 * area), z: o.z + z / (3 * area), size: Math.abs(area) / 2 };
}

/** Is it marked as historic, or from before the First World War, and not newer? Then it does not look like an office. */
const isOld = (t, kind) => kind !== 'park' && kind !== 'tower' && !(parseInt(t.start_date, 10) > 1940) && (!!t.historic || !!t.heritage || !!t['ref:lfd'] || parseInt(t.start_date, 10) < 1915);

/** Lines with kind, name, x, z, and 1 for a historic building */
export function namedPlaces(elements) {
  const found = [];
  for (const e of elements) {
    const { tags } = e;
    if (e.type === 'node' || !tags?.name || tags.highway || EMPTY.test(tags.name.trim()) || tags.name.length > 60) continue;
    const kind = KINDS.find(([, fits]) => fits(tags))?.[0];
    const line = kind && lineOf(e)?.filter(Boolean);
    const at = line && line.length > 3 && centre(line.map(place));
    if (at) found.push({ kind, name: tags.name.trim(), old: isOld(tags, kind), ...at });
  }
  // The parts of one school or church have the same name: the largest one keeps it.
  const kept = [];
  for (const p of found.sort((a, b) => b.size - a.size))
    if (!kept.some((q) => q.name === p.name && Math.hypot(q.x - p.x, q.z - p.z) < 300)) kept.push(p);
  return kept.map(({ kind, name, x, z, old }) => [kind, name, Math.round(x), Math.round(z), ...(old ? [1] : [])]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , from, to] = process.argv;
  const elements = new Map();
  for (const file of readdirSync(from).filter((f) => f.endsWith('.json')))
    for (const e of JSON.parse(readFileSync(`${from}/${file}`, 'utf8')).elements) elements.set(e.type + e.id, e);
  const places = namedPlaces(elements.values());
  writeFileSync(`${to}/places.json`, JSON.stringify(places));
  const count = {};
  for (const [kind] of places) count[kind] = (count[kind] ?? 0) + 1;
  console.log(places.length, 'places:', JSON.stringify(count));
}
