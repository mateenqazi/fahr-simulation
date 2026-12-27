// node tools/streetDetails.mjs details.json points.json
// Overpass area query and feature selection are in tools/streetDetails.overpassql.
import { readFileSync, writeFileSync } from 'node:fs';
import { place } from './coordinates.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const [details, points] = process.argv.slice(2).map(read);
const result = { dates: [details, points].map(d => d.osm3s.timestamp_osm_base),
  rail: [], tram: [], light_rail: [], cycle: [], stops: [], destinations: [], trees: [], signals: [] };
const xy = p => Object.values(place(p)).map(n => Math.round(n * 10));
for (const e of details.elements) {
  const t = e.tags;
  if (t.amenity === 'university' || t.shop === 'mall') {
    if (!t.name || t.name === 'Main-Taunus Zentrum') continue;
    const b = e.bounds;
    const centre = b ? { lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 } : e;
    result.destinations.push([t.shop === 'mall' ? 'mall' : 'university', t.name, ...xy(centre)]);
  } else if (t.railway === 'tram_stop') {
    if (t.name) result.stops.push([t.name, ...xy(e)]);
  } else if (e.geometry?.length >= 2 && (!t.tunnel || t.tunnel === 'no') && t.location !== 'underground') {
    const kind = t.highway === 'cycleway' ? 'cycle' : t.railway;
    result[kind].push([Number(!!t.bridge && t.bridge !== 'no' || Number(t.layer) !== 0 && !!t.layer), ...e.geometry.flatMap(xy)]);
  }
}
for (const e of points.elements) {
  if (e.tags.natural === 'tree') result.trees.push(xy(e));
  if (e.tags.highway === 'traffic_signals') result.signals.push(xy(e));
}
for (const [k,v] of Object.entries(result)) {
  if (!v.length) throw Error('Empty layer ' + k);
  console.log(k, v.length);
}
writeFileSync('public/maps/frankfurt/details.json', JSON.stringify(result)+'\n');
