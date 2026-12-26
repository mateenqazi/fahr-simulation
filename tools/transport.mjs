// Run after importCity. Inputs are Overpass JSON with tram way geometry and stop/market centres.
import { readFileSync, writeFileSync } from 'node:fs';
import { place } from './coordinates.mjs';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const [rails, locations, streets = 'public/maps/frankfurt/streets.json'] = process.argv.slice(2);
const { junctions, roads } = read(streets);
const { elements } = read(locations);
const stops = elements.filter(e => e.tags.railway === 'tram_stop' && e.tags.name).map(e => ({ ...place(e), name: e.tags.name }));
const markets = elements.filter(e => e.tags.amenity === 'marketplace' && e.tags.name && !/Sulzbach|Kelsterbach|Offenbach|Wertpapierbörse|Großmarkt|Markthalle/.test(e.tags.name))
  .map(e => ({ name: e.tags.name, ...place(e.center ?? e) })).map(({name,x,z}) => ({ name, x: Math.round(x), z: Math.round(z) }));
function samples(line, spacing) {
  const result = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i-1], b = line[i], dx = b.x-a.x, dz = b.z-a.z, n = Math.ceil(Math.hypot(dx,dz)/spacing);
    for (let j = 0; j < n; j++) result.push({ x: a.x+dx*(j+0.5)/n, z: a.z+dz*(j+0.5)/n, angle: Math.atan2(dx,dz) });
  }
  return result;
}
const grid = new Map(), key = (x,z) => Math.floor(x/24)+','+Math.floor(z/24);
for (const way of read(rails).elements) {
  if (!way.geometry || way.tags.service || way.tags.tunnel === 'yes') continue;
  for (const p of samples(way.geometry.map(place), 4)) {
    const k = key(p.x,p.z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
}
function near(p) {
  for (const x of [-24,0,24]) for (const z of [-24,0,24])
    if (grid.get(key(p.x+x,p.z+z))?.some(q => Math.abs(Math.cos(p.angle-q.angle)) > 0.94 && Math.hypot(p.x-q.x,p.z-q.z) < 10)) return true;
  return false;
}
const tracks = [];
for (const [id,r] of roads.entries()) {
  if (r.oneway || r.closed || !r.name || junctions[r.from].round || junctions[r.to].round) continue;
  const points = samples([junctions[r.from], ...r.via ?? [], junctions[r.to]], 6);
  if (!points.length || points.filter(near).length < points.length * 0.78) continue;
  const stop = stops.find(s => points.some(p => Math.hypot(s.x-p.x,s.z-p.z)<12));
  tracks.push({ id, name:r.name, ...(stop && {stop:{name:stop.name,x:Math.round(stop.x),z:Math.round(stop.z)}}) });
}
if (!tracks.length || !markets.length) throw Error('Empty transport import');
writeFileSync('src/core/town/transport.json', JSON.stringify({ tracks, markets }, null, 2)+'\n');
console.log(tracks.length, 'linked roads,', tracks.filter(t=>t.stop).length, 'with stops,', markets.length, 'markets');
