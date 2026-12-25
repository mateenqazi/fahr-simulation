import { curve, isAllowed, mappedExits, type Link, type Network, type NodeDefinition, type Point, type Turn } from '../src/core/town';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
type Way = { nodes: number[]; geometry: Location[]; tags: Tags };
type Place = (p: Location) => Point;
type Rule = 'stop' | 'yield' | 'priority';
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

function sign(tags: Tags) {
  if (tags.stop === 'all' || tags['traffic_sign:conditional']) return;
  const stop = tags.highway === 'stop' || tags.traffic_sign === 'DE:206';
  const giveWay = tags.highway === 'give_way' || tags.traffic_sign === 'DE:205';
  if (stop !== giveWay) return stop ? 'stop' : 'yield';
}

/** OSM lists lanes from left to right as seen in the direction of travel, even on a backward way. */
function turnLanes(tags: Tags, direction: string) {
  const key = 'turn:lanes:' + direction;
  const raw = tags[key] ?? (['yes', '-1'].includes(tags.oneway ?? '') ? tags['turn:lanes'] : undefined);
  if (!raw || tags[key + ':conditional'] || tags['turn:lanes:conditional'] || tags['turn:lanes:both_ways']) return;
  // The simplified roads have no reserved bus, taxi or access-controlled lanes.
  if (Object.keys(tags).some(k => /^(access|vehicle|motor_vehicle|motorcar|bus|psv|taxi):lanes(:|$)/.test(k))) return;
  const lanes: Turn[][] = [];
  for (const group of raw.split('|')) {
    const turns: Turn[] = [];
    for (const value of group.split(';')) {
      if (value === 'through') turns.push('straight');
      else if (value === 'left' || value === 'right') turns.push(value);
      else return; // No assumptions about blank lanes, merges or U-turns.
    }
    lanes.unshift(turns);
  }
  return lanes;
}

/** Resolve an original junction and incoming segment after simplifying the street geometry. */
function incoming(city: Network, via: Point, before: Point, name: string | undefined) {
  if (!name || distance(via, before) < 0.1) return;
  const node = city.nearestNode(via);
  if (node.arms.length < 3 || distance(node, via) > 15) return;
  const heading = Math.atan2(before.x - via.x, via.z - before.z);
  const matches = node.arms.filter(a => a.in.road.name === name && Math.cos(a.heading - heading) > Math.cos(Math.PI / 6));
  if (matches.length === 1 && isAllowed(matches[0].in)) return matches[0].in;
}

/** Keep the existing through road when consistent. At an unsigned junction a mapped
 * minor road yields to cross traffic. Never extend a STOP to the opposite approach. */
function setPriority(def: NodeDefinition, rules: Map<Link, Rule>) {
  const links = [...rules.keys()];
  const { arms } = links[0].to;
  const designated = links.filter(link => rules.get(link) === 'priority');
  const minor = links.filter(link => rules.get(link) !== 'priority');
  const ranked = def.priority ?? [];
  const keepRank = !designated.length && ranked.length && !minor.some(link => ranked.includes(link.from.id));
  const priority = arms.filter(({ in: link }) => {
    if (minor.includes(link)) return false;
    if (keepRank) return ranked.includes(link.from.id);
    const opposite = (other: Link) => Math.cos(link.arrival.heading - other.arrival.heading) < -0.8;
    if (designated.length) return designated.some(main => link === main || (link.road.name === main.road.name && opposite(main)));
    return !minor.some(opposite);
  });
  if (!priority.length || priority.length === arms.length) return false;
  def.control = 'signs';
  def.minor = 'yield';
  if (priority.length !== ranked.length || priority.some(arm => !ranked.includes(arm.in.from.id)))
    def.priority = priority.map(arm => arm.in.from.id);
  const stops = minor.filter(link => rules.get(link) === 'stop');
  if (stops.length) def.stops = stops.map(link => link.from.id);
  return true;
}

/** Match on the source graph first. A sign on a nearby service road or cycle path
 * must never end up on the closest simulated street. */
export function applyRoadRules(
  ways: Way[], nodes: { id: number; tags?: Tags }[], place: Place, city: Network, definitions: NodeDefinition[],
) {
  const degree = new Map<number, number>();
  for (const w of ways) w.nodes.forEach((id, i) => degree.set(id, (degree.get(id) ?? 0) + (i && i < w.nodes.length - 1 ? 2 : 1)));
  const signs = new Map<number, { rule: Rule; facing?: string }>();
  for (const { id, tags } of nodes) {
    if (!tags) continue;
    const rule = sign(tags);
    if (rule) signs.set(id, { rule, facing: tags.direction ?? tags[tags.highway + ':direction'] });
  }
  const candidates = new Map<number, (Link | undefined)[]>();
  const rules = new Map<Link, Rule | null>();
  const arrows = new Map<Link, Turn[][] | null>();
  const add = (link: Link, rule: Rule) => rules.set(link, rules.has(link) && rules.get(link) !== rule ? null : rule);

  for (const { nodes: ids, geometry, tags } of ways) {
    if (tags.junction === 'roundabout' || tags.junction === 'circular' || tags['oneway:conditional']) continue;
    if (tags.oneway && !['yes', '-1', 'no'].includes(tags.oneway)) continue;
    for (const step of [1, -1]) {
      if (step === 1 ? tags.oneway === '-1' : tags.oneway === 'yes') continue;
      const direction = step === 1 ? 'forward' : 'backward';
      const marked = turnLanes(tags, direction);
      const priority = tags['priority_road:' + direction] ?? tags.priority_road;
      for (let i = 0; i < ids.length; i++) {
        if (degree.get(ids[i])! < 3 || !geometry[i - step]) continue;
        const via = place(geometry[i]);
        // Use a short baseline instead of the last centimetres of a curved slip road.
        let before = i - step;
        while (geometry[before - step] && degree.get(ids[before]) === 2 && distance(via, place(geometry[before])) < 6)
          before -= step;
        const link = incoming(city, via, place(geometry[before]), tags.name);
        if (link && priority === 'designated' && !tags['priority_road:conditional'] && !tags['priority_road:' + direction + ':conditional']) add(link, 'priority');
        if (link && marked) {
          const prior = arrows.get(link);
          arrows.set(link, prior === undefined || JSON.stringify(prior) === JSON.stringify(marked) ? marked : null);
        }
        // Walk against traffic only as far as the preceding intersection or the end of this way.
        let metres = 0;
        for (let k = i - step; geometry[k]; k -= step) {
          metres += distance(place(geometry[k]), place(geometry[k + step]));
          const id = ids[k];
          if (metres > 35 || degree.get(id)! > 2) break;
          const marker = signs.get(id);
          if (!marker) continue;
          const { facing } = marker;
          if (facing && (facing !== direction || k === 0 || k === ids.length - 1)) continue;
          // Count unmatched source junctions too. An undirected sign between two close
          // junctions cannot safely be assigned even if only one junction survived.
          candidates.set(id, [...(candidates.get(id) ?? []), link]);
        }
      }
    }
  }

  for (const [id, matches] of candidates)
    if (matches.length === 1 && matches[0]) add(matches[0], signs.get(id)!.rule);
  const byJunction = new Map<number, Map<Link, Rule>>();
  for (const [link, rule] of rules) {
    if (!rule || link.arrival.control === 'light') continue;
    const here = byJunction.get(link.to.id) ?? new Map<Link, Rule>();
    here.set(link, rule);
    byJunction.set(link.to.id, here);
  }
  const counts = { stop: 0, yield: 0, priority: 0, turnLanes: 0 };
  for (const [id, here] of byJunction) {
    if (setPriority(definitions[id], here)) for (const rule of here.values()) counts[rule]++;
  }
  for (const [link, lanes] of arrows) {
    if (!lanes || link.closed) continue;
    const lists = mappedExits(link, lanes);
    if (!lists) continue;
    // Use the same receiving lanes as the traffic. Reject any path over a kerb.
    const approach = { ...link, arrival: { ...link.arrival, turnLanes: lanes } };
    if (lists.some((exits, lane) => exits.some(exit => curve(approach, exit, lane).some(p => !city.onRoad(p))))) continue;
    (definitions[link.to.id].turnLanes ??= {})[link.from.id] = lanes;
    counts.turnLanes++;
  }
  return counts;
}
