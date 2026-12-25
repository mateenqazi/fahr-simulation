// Some Frankfurt Stadtteile coincide with a larger administrative unit (Ortsbezirk).
const SAME_BOUNDARY = new Set(['Bergen-Enkheim', 'Kalbach-Riedberg', 'Nieder-Erlenbach', 'Nieder-Eschbach', 'Harheim']);

// Test all boundary segments together. Their order and direction do not matter, including for holes.
function contains(edges, p) {
  let inside = false;
  for (const [a, b] of edges) {
    if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + (b.x - a.x) * (p.z - a.z) / (b.z - a.z)) inside = !inside;
  }
  return inside;
}

export function districtStarts(areas, suburbs, place, network, crossings, lanePoint) {
  const anchors = new Map(suburbs.map((e) => [e.tags.name, place(e)]));
  anchors.set('Kalbach-Riedberg', anchors.get('Riedberg'));
  anchors.set('Sachsenhausen Nord', anchors.get('Sachsenhausen'));
  anchors.set('Sachsenhausen Süd', place({ lat: 50.0872, lon: 8.682 }));
  anchors.set('Flughafen', place({ lat: 50.055, lon: 8.596 }));
  anchors.set('Nieder-Erlenbach', place({ lat: 50.2085, lon: 8.7085 }));

  const zebras = crossings.map((c) => network.roads[c.road].path.pose(c.along));
  const options = network.links.filter((l) => !l.closed && l.arrival.control !== 'bend' && l.from.arms.length > 2
    && l.path.length - l.from.reach - l.to.reach > 55 && l.path.length < 220);
  const districts = [];
  for (const { tags, members } of areas) {
    const name = tags.name;
    if (tags.admin_level !== (SAME_BOUNDARY.has(name) ? '9' : '10')) continue;
    const target = anchors.get(name);
    if (!target) throw new Error('Missing starting location for ' + name);
    const edges = [];
    for (const m of members) {
      if (m.role !== 'outer' && m.role !== 'inner') continue;
      const line = m.geometry.map(place);
      for (let i = 1; i < line.length; i++) edges.push([line[i - 1], line[i]]);
    }
    const distance = (l) => Math.hypot((l.from.x + l.to.x) / 2 - target.x, (l.from.z + l.to.z) / 2 - target.z);
    const rank = (l) => distance(l) + (l.path.points.length === 2 ? 0 : 350);
    const link = [...options].sort((a, b) => rank(a) - rank(b)).find((l) => {
      const start = lanePoint(l, l.from.reach + 8);
      return contains(edges, start) && !zebras.some((z) => Math.hypot(z.x - start.x, z.z - start.z) < 10);
    });
    if (!link) throw new Error('No safe start inside ' + name);
    districts.push({ name: name.replace(/^(Westend|Nordend|Sachsenhausen) /, '$1-'),
      from: link.from.id, to: link.to.id, along: link.from.reach + 8 });
  }
  if (districts.length !== 46 || new Set(districts.map((d) => d.name)).size !== 46) throw new Error('Expected all 46 Frankfurt districts');
  return districts.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
