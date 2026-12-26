// In reality, one street passes over the other one on a bridge. The game is flat, so the streets meet there. At least
// nobody may turn: one can only go straight on, as on the real bridge.

/** Metres around the bridge in which its junction in the game lies, and in which no real junction may be */
const NEAR = 35;
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where two lines cross; null when they do not */
function meet(a, b, c, d) {
  const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
  if (!cross) return null;
  const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / cross;
  const u = ((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / cross;
  return t > 0 && t < 1 && u > 0 && u < 1 ? { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t } : null;
}

/** Places where two streets with different names cross on different levels: `x`, `z` and both `names` */
export function bridgesOver(ways, place) {
  const uses = new Map();
  const cells = new Map();
  const spots = new Map();
  for (const w of ways) {
    const points = w.geometry.map(place);
    w.nodes.forEach((n, k) => {
      uses.set(n, (uses.get(n) ?? 0) + (k && k < w.nodes.length - 1 ? 2 : 1));
      spots.set(n, points[k]);
    });
    if (!w.tags.name) continue;
    for (let k = 1; k < points.length; k++) {
      const piece = { a: points[k - 1], b: points[k], ends: [w.nodes[k - 1], w.nodes[k]], tags: w.tags };
      const [xs, zs] = ['x', 'z'].map((axis) => [piece.a[axis], piece.b[axis]].map((v) => Math.floor(v / 50)).sort((p, q) => p - q));
      for (let i = xs[0]; i <= xs[1]; i++) for (let j = zs[0]; j <= zs[1]; j++) cells.set(`${i},${j}`, [...(cells.get(`${i},${j}`) ?? []), piece]);
    }
  }
  const junctions = [...uses].filter(([, count]) => count > 2).map(([n]) => spots.get(n));
  const found = [];
  const isApart = ({ bridge, tunnel, layer }) => [bridge, tunnel, layer].some((v) => v && v !== 'no' && v !== '0');
  for (const pieces of cells.values())
    pieces.forEach((e, k) => {
      for (const f of pieces.slice(k + 1)) {
        if (e.tags.name === f.tags.name || e.ends.some((n) => f.ends.includes(n)) || !(isApart(e.tags) || isApart(f.tags))) continue;
        const p = meet(e.a, e.b, f.a, f.b);
        // With a real junction beside the bridge, the one in the game stands for both. Some turns there are right.
        if (p && !junctions.some((q) => far(p, q) < NEAR)) found.push({ ...p, names: [e.tags.name, f.tags.name] });
      }
    });
  return found;
}

/**
 * The way straight on at each bridge that is a clean crossing of two streets in the game. `nodes` are pairs of a key and
 * its place, `armsOf` gives the streets of a junction with `name`, `heading` and `edge`.
 */
export function straightOnly(bridges, nodes, armsOf) {
  const result = new Map();
  for (const bridge of bridges) {
    const near = nodes.map(([key, p]) => ({ key, d: far(p, bridge) })).filter(({ d }) => d < NEAR).sort((a, b) => a.d - b.d);
    // Another junction so close could be the right one.
    if (near.length !== 1) continue;
    const arms = armsOf(near[0].key);
    const pairs = bridge.names.map((name) => arms.filter((a) => a.name === name));
    const isClean = arms.length === 4 && pairs.every((p) => p.length === 2 && p[0].edge !== p[1].edge && Math.cos(p[0].heading - p[1].heading) < -0.8);
    if (isClean) result.set(near[0].key, new Map(pairs.flatMap(([a, b]) => [[a.edge, b.edge], [b.edge, a.edge]])));
  }
  return result;
}
