// Finds the real roundabouts (Kreisverkehre) in the files from OpenStreetMap.

/** Metres from the middle to the lane. Smaller ones have no real island; around larger ones one drives like on normal streets. */
const LEAST = 6.8;
const MOST = 21;
/** A ring is round when its points are not farther from the circle than this share of the radius. */
const ROUND = 0.1;

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const FULL = Math.PI * 2;
const direction = (from, to) => Math.atan2(to.x - from.x, from.z - to.z);
const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * All rings with the tag `junction=roundabout`; one ring may have several ways. `junction=circular` has other rules for the
 * right of way. The ones that cannot be roundabouts of the game have a reason.
 */
export function realRoundabouts(ways, place) {
  const rings = ways.filter((w) => w.tags.junction === 'roundabout');
  const streets = ways.filter((w) => !['roundabout', 'circular'].includes(w.tags.junction));
  const seen = new Set();
  const list = [];
  for (const first of rings) {
    if (seen.has(first)) continue;
    const parts = [first];
    seen.add(first);
    for (const part of parts)
      for (const w of rings) if (!seen.has(w) && w.nodes.some((n) => part.nodes.includes(n))) {
        seen.add(w);
        parts.push(w);
      }
    const points = new Map();
    const ends = new Map();
    let [x, z, long] = [0, 0, 0];
    for (const w of parts) {
      const line = w.geometry.map(place);
      w.nodes.forEach((n, k) => points.set(n, line[k]));
      ends.set(w.nodes[0], (ends.get(w.nodes[0]) ?? 0) + 1);
      ends.set(w.nodes.at(-1), (ends.get(w.nodes.at(-1)) ?? 0) - 1);
      for (let k = 1; k < line.length; k++) {
        const d = dist(line[k - 1], line[k]);
        x += ((line[k - 1].x + line[k].x) / 2) * d;
        z += ((line[k - 1].z + line[k].z) / 2) * d;
        long += d;
      }
    }
    const middle = { x: x / long, z: z / long };
    const far = [...points.values()].map((p) => dist(p, middle));
    const radius = far.reduce((a, b) => a + b) / far.length;
    // The streets around it, with the place where each one meets the ring
    const arms = streets.flatMap((w) => w.nodes.flatMap((n) => (points.has(n) ? [{ name: w.tags.name ?? '', heading: direction(middle, points.get(n)) }] : [])));
    const names = [...new Set(arms.map((a) => a.name).filter(Boolean))];
    const reason = [...ends.values()].some((n) => n) ? 'the ring is not closed'
      : Math.max(...far) - radius > radius * ROUND || radius - Math.min(...far) > radius * ROUND ? 'it is not round'
        : radius < LEAST ? 'too small' : radius > MOST ? 'too large' : undefined;
    list.push({ ...middle, radius, arms, names, reason });
  }
  return list;
}

/** Is this junction of the game like the real roundabout? Returns what is different, or nothing. `streets` begin at the junction. */
export function unlikeReal({ arms, radius }, streets, node) {
  for (const { name, points } of streets) {
    // Its direction where it leaves the ring
    let [rest, k] = [radius + 8, 1];
    while (k < points.length - 1 && dist(points[k - 1], points[k]) < rest) rest -= dist(points[k - 1], points[k++]);
    const heading = direction(points[k - 1], points[k]);
    const at = { x: points[k - 1].x + Math.sin(heading) * rest, z: points[k - 1].z - Math.cos(heading) * rest };
    const seen = direction(node, at);
    if (!arms.some((a) => apart(a.heading, seen) < (a.name === name ? FULL / 6 : FULL / 12))) return `${name || 'a street'} does not lead to the real one`;
  }
}
