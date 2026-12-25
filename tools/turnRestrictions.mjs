// A simplified junction may represent several OSM nodes. Only keep unambiguous,
// unconditional motor-car restrictions with a single via node and matching arms.
function matchingArm(node, via, way, place) {
  const points = way.geometry?.map(place);
  if (!points || points.length < 2) return;
  const distance = (p) => Math.hypot(p.x - via.x, p.z - via.z);
  if (distance(points[0]) > 0.1) points.reverse();
  if (distance(points[0]) > 0.1 || distance(points.at(-1)) < 0.1) return;
  const p = points.find((q) => distance(q) > 5) ?? points.at(-1);
  const heading = Math.atan2(p.x - via.x, via.z - p.z);
  const matches = node.arms.filter((a) => Math.cos(a.heading - heading) > Math.cos(Math.PI / 8));
  return matches.length === 1 ? matches[0] : undefined;
}

export function forbiddenTurns(relations, network, place, turnInto) {
  const blocked = new Map();
  for (const { tags, members } of relations) {
    const rule = tags['restriction:motorcar'] ?? tags['restriction:motor_vehicle'] ?? tags.restriction;
    if (!/^(no|only)_(left_turn|right_turn|straight_on)$/.test(rule) || members.length !== 3) continue;
    if (Object.keys(tags).some((k) => k.includes('conditional')) || /\b(motorcar|motor_vehicle|vehicle)\b/.test(tags.except)) continue;
    const via = members.find((m) => m.role === 'via' && m.type === 'node');
    const from = members.find((m) => m.role === 'from' && m.type === 'way');
    const to = members.find((m) => m.role === 'to' && m.type === 'way');
    if (!via || !from || !to) continue;
    const p = place(via);
    const node = network.nearestNode(p);
    if (Math.hypot(node.x - p.x, node.z - p.z) > 15) continue;
    const incoming = matchingArm(node, p, from, place)?.in;
    const outgoing = matchingArm(node, p, to, place)?.out;
    if (!incoming || !outgoing || incoming.closed || outgoing.closed || incoming.road === outgoing.road) continue;
    if (turnInto(incoming, outgoing) !== rule.split('_')[1]) continue;
    const exits = node.arms.map((a) => a.out).filter((l) => !l.closed && l.road !== incoming.road);
    const denied = blocked.get(incoming) ?? new Set();
    for (const exit of exits) if (rule.startsWith('only') ? exit !== outgoing : exit === outgoing) denied.add(exit);
    // If the real legal exit disappeared in simplification, discard the conflicting group.
    blocked.set(incoming, denied);
  }
  const pairs = [];
  for (const [link, denied] of blocked) {
    if (!link.to.arms.some(({ out }) => out.road !== link.road && !out.closed && !denied.has(out))) continue;
    for (const exit of denied) pairs.push([link.id, exit.id]);
  }
  return pairs;
}
