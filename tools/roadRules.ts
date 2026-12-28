import { angleBetween, curve, exitsOf, isAllowed, mappedExits, turnInto, type Arm, type Link, type Network, type Node, type NodeDefinition, type Point, type Turn } from '../src/core/town';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
type Way = { nodes: number[]; geometry: Location[]; tags: Tags };
type Place = (p: Location) => Point;
type Rule = 'stop' | 'yield' | 'priority';
/** Junctions that are closer than this were joined by the importer. */
const BETWEEN = 26;
/** The largest distance in metres and turn in radians between a real approach and the one in the game */
const MOVED = 30;
const BENT = (75 * Math.PI) / 180;
/** A sign stands at most this many metres before its junction; farther away only when the data says for which direction it is. */
const NEAR = [35, 60];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

const facingOf = (tags: Tags) => tags.direction ?? tags[tags.highway + ':direction'];

function sign(tags: Tags) {
  // "all" speaks for every approach. Only the one to which this sign is tied by its direction is certain.
  if ((tags.stop === 'all' && !facingOf(tags)) || tags['traffic_sign:conditional']) return;
  const stop = tags.highway === 'stop' || tags.traffic_sign === 'DE:206';
  const giveWay = tags.highway === 'give_way' || tags.traffic_sign === 'DE:205';
  if (stop !== giveWay) return stop ? 'stop' : 'yield';
}

/** Reasons why a sign or an arrow of the source is not used, with their number */
export type Reasons = Record<string, number>;
/** All values for lanes from left to right */
const ORDER = ['sharp_left', 'left', 'slight_left', 'through', 'slight_right', 'right', 'sharp_right'];
const EXACT: Record<string, Turn> = { through: 'straight', left: 'left', right: 'right' };

/** The arrows of the lanes that are open for cars, from left to right as seen in the direction of travel, even on a
 * backward way. A text is the reason why they cannot be used. */
export function sourceLanes(tags: Tags, direction: string): string[][] | string | undefined {
  const isOneway = ['yes', '-1'].includes(tags.oneway ?? '');
  const valueOf = (key: string) => tags[`${key}:lanes:${direction}`] ?? (isOneway ? tags[key + ':lanes'] : undefined);
  const raw = valueOf('turn');
  if (!raw) return;
  if (Object.keys(tags).some(k => /^turn:lanes.*(conditional|both_ways)/.test(k))) return 'conditional or for both directions';
  const lanes = raw.split('|').map(group => group.split(';'));
  const closed = lanes.map(() => false);
  for (const key of ['access', 'vehicle', 'motor_vehicle', 'motorcar', 'bus', 'psv', 'taxi']) {
    const known = Object.keys(tags).filter(k => k.startsWith(key + ':lanes'));
    if (!known.length) continue;
    const values = valueOf(key)?.split('|');
    if (known.some(k => /conditional|both_ways/.test(k)) || (values && values.length !== lanes.length) || (!values && known.includes(key + ':lanes'))) return 'unclear reserved lanes';
    values?.forEach((value, k) => {
      if (['access', 'vehicle', 'motor_vehicle', 'motorcar'].includes(key)) {
        if (value === 'no') closed[k] = true;
        else if (value && value !== 'yes') closed[k] ||= value !== 'designated';
      } else if (value === 'designated' && !closed[k]) closed[k] = true;
    });
  }
  return lanes.filter((_, k) => !closed[k]);
}

/** The arrows for the lanes of the game, beginning with the right one; a text says why that is not possible without guessing. */
export function gameLanes(link: Link, source: string[][]): Turn[][] | string {
  if (source.flat().some(value => value !== 'none' && value && !ORDER.includes(value))) return 'merging lanes or U-turns';
  if (source.every(lane => lane.every(value => !value || value === 'none'))) return 'no arrows';
  // A lane without an arrow beside others with arrows leads straight on.
  const lanes = source.map(lane => lane.map(value => (!value || value === 'none' ? 'through' : value)));
  const exits = exitsOf(link).map(exit => turnInto(link, exit));
  if (new Set(exits).size !== exits.length) return 'two streets on the same side';
  const real = ORDER.filter(value => lanes.some(lane => lane.includes(value)));
  const here = (['left', 'straight', 'right'] as const).filter(turn => exits.includes(turn));
  // "Slightly left" may be straight on or left in the game. With as many directions as streets, their order decides.
  const isExact = real.every(value => EXACT[value]);
  if (!isExact && real.length !== here.length) return 'other directions than in the game';
  const turnOf = (value: string) => (isExact ? EXACT[value] : here[real.indexOf(value)]);
  if (real.some(value => (/left/.test(value) && turnOf(value) === 'right') || (/right/.test(value) && turnOf(value) === 'left') ||
    (EXACT[value] && turnOf(value) !== EXACT[value]))) return 'other directions than in the game';
  let turns = lanes.map(lane => (['left', 'straight', 'right'] as const).filter(turn => lane.some(value => turnOf(value) === turn)));
  if (new Set(turns.flat()).size !== here.length || turns.flat().some(turn => !here.includes(turn))) return 'other directions than in the game';
  if (turns.length > link.lanes.length) {
    if (link.lanes.length < 2) return 'one lane in the game for all directions';
    // The two outer lanes stay as they are, if nothing is lost without the ones between them.
    turns = [turns[0], turns[turns.length - 1]];
    if (new Set(turns.flat()).size !== here.length) return 'too few lanes in the game';
  }
  if (turns.length < link.lanes.length) return 'more lanes in the game';
  return turns.reverse();
}

type Source = { via: Point; before: Point; name: string; crossing: Set<string>; last?: { place: Point; crossing: Set<string> } };
/** Resolve an original junction and incoming segment after simplifying the street geometry. */
function incoming(city: Network, { via, before, name, crossing, last }: Source): Link | string {
  if (distance(via, before) < 0.1) return 'no direction';
  // Between the two sides of an avenue, a street has its own signs. They are not those of the way into the junction.
  const isInside = (n: Node) => !!last && [...last.crossing].some(other => crossing.has(other)) && city.nearestNode(last.place) === n;
  const heading = Math.atan2(before.x - via.x, via.z - before.z);
  const turned = (arm: Arm) => Math.abs(angleBetween(arm.heading, heading));
  const node = city.nearestNode(via);
  const here = node.arms.filter(a => a.in.road.name === name);
  if (isInside(node)) return 'inside a larger junction';
  if (name && node.arms.length > 2 && distance(node, via) <= 15) {
    const straight = here.filter(a => turned(a) < Math.PI / 6);
    if (straight.length === 1) return isAllowed(straight[0].in) ? straight[0].in : 'closed in the game';
    if (straight.length > 1) return 'two arms with this name';
  }
  // The junction was moved, or the end of the street was bent. Then the names of both streets must fit, and nothing else near.
  const fits = [...city.nodesNear(via, MOVED)].filter(n => n.arms.length > 2 && distance(n, via) <= MOVED &&
    n.arms.some(a => a.in.road.name === name) && n.arms.some(a => a.in.road.name !== name && crossing.has(a.in.road.name)));
  if (!fits.length) return 'junction not in the game';
  if (fits.length > 1) return 'several junctions of these streets';
  const [found] = fits;
  if (isInside(found)) return 'inside a larger junction';
  const arms = found.arms.filter(a => a.in.road.name === name && turned(a) < (name ? BENT : Math.PI / 6));
  if (!arms.length) return 'street does not come from this side';
  // The end of another street in between would make it uncertain.
  if (arms.length > 1 || found.arms.some(a => turned(a) < turned(arms[0]))) return 'two arms with this name';
  return isAllowed(arms[0].in) ? arms[0].in : 'closed in the game';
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
  const waysAt = new Map<number, Way[]>();
  for (const w of ways) w.nodes.forEach((id, i) => {
    degree.set(id, (degree.get(id) ?? 0) + (i && i < w.nodes.length - 1 ? 2 : 1));
    waysAt.set(id, [...(waysAt.get(id) ?? []), w]);
  });
  const signs = new Map<number, { rule: Rule; facing?: string }>();
  for (const { id, tags } of nodes) {
    if (!tags) continue;
    const rule = sign(tags);
    if (rule) signs.set(id, { rule, facing: facingOf(tags) });
  }
  const isUsable = ({ tags }: Way) => tags.junction !== 'roundabout' && tags.junction !== 'circular' && !tags['oneway:conditional'] &&
    (!tags.oneway || ['yes', '-1', 'no'].includes(tags.oneway));
  const isOpen = ({ tags }: Way, step: number) => tags.oneway !== (step === 1 ? '-1' : 'yes');

  /** The next point along the street, also where its way ends and another one goes on without a junction */
  const next = (way: Way, k: number, step: number): { way: Way; k: number; step: number } | null => {
    if (way.geometry[k + step]) return { way, k: k + step, step };
    const id = way.nodes[k];
    const other = degree.get(id) === 2 ? waysAt.get(id)!.find(w => w !== way) : undefined;
    if (!other || other.tags.name !== way.tags.name || !isUsable(other)) return null;
    const on = other.nodes[0] === id ? 1 : -1;
    return { way: other, k: on === 1 ? 1 : other.nodes.length - 2, step: on };
  };
  /** Metres to the next junction, at most `most`, and where it is; null when the street ends before */
  const toJunction = (way: Way, k: number, step: number, most: number) => {
    let here = { way, k, step }, metres = 0;
    while (metres < most) {
      const there = next(here.way, here.k, here.step);
      if (!there) return null;
      metres += distance(place(there.way.geometry[there.k - there.step]), place(there.way.geometry[there.k]));
      here = there;
      if (degree.get(here.way.nodes[here.k])! > 2) break;
    }
    return { ...here, metres };
  };
  /** The approach of the game for somebody who comes along this way to the junction at point `k` */
  const resolve = (way: Way, k: number, step: number) => {
    const via = place(way.geometry[k]);
    // Use a short baseline instead of the last centimetres of a curved slip road.
    let before = k - step;
    while (way.geometry[before - step] && degree.get(way.nodes[before]) === 2 && distance(via, place(way.geometry[before])) < 6)
      before -= step;
    const name = way.tags.name ?? '';
    const crossingAt = (id: number) => new Set(waysAt.get(id)!.map(w => w.tags.name ?? '').filter(other => other !== name));
    const back = toJunction(way, k, -step, BETWEEN);
    const last = back && back.metres < BETWEEN ? { place: place(back.way.geometry[back.k]), crossing: crossingAt(back.way.nodes[back.k]) } : undefined;
    return incoming(city, { via, before: place(way.geometry[before]), name, crossing: crossingAt(way.nodes[k]), last });
  };

  const missed: Record<'stop' | 'yield' | 'turnLanes', Reasons> = { stop: {}, yield: {}, turnLanes: {} };
  const miss = (kind: keyof typeof missed, reason: string) => (missed[kind][reason] = (missed[kind][reason] ?? 0) + 1);
  const rules = new Map<Link, Rule | null>();
  const arrows = new Map<Link, Turn[][] | null>();
  const add = (link: Link, rule: Rule) => rules.set(link, rules.has(link) && rules.get(link) !== rule ? null : rule);

  for (const way of ways) {
    if (!isUsable(way)) continue;
    const { nodes: ids, tags } = way;
    for (const step of [1, -1]) {
      if (!isOpen(way, step)) continue;
      const direction = step === 1 ? 'forward' : 'backward';
      const marked = sourceLanes(tags, direction);
      const isMain = (tags['priority_road:' + direction] ?? tags.priority_road) === 'designated' &&
        !tags['priority_road:conditional'] && !tags['priority_road:' + direction + ':conditional'];
      if (!marked && !isMain) continue;
      for (let i = 0; i < ids.length; i++) {
        if (degree.get(ids[i])! < 3 || !way.geometry[i - step]) continue;
        const link = resolve(way, i, step);
        if (isMain && typeof link !== 'string') add(link, 'priority');
        if (!marked) continue;
        const lanes = typeof link === 'string' ? link : typeof marked === 'string' ? marked : gameLanes(link, marked);
        if (typeof lanes === 'string' || typeof link === 'string') { miss('turnLanes', String(lanes)); continue; }
        const prior = arrows.get(link);
        arrows.set(link, prior === undefined || JSON.stringify(prior) === JSON.stringify(lanes) ? lanes : null);
      }
    }
  }

  for (const [id, { rule, facing: tagged }] of signs) {
    if (rule === 'priority' || !waysAt.has(id)) continue;
    if (degree.get(id)! > 2) { miss(rule, 'on the junction itself'); continue; }
    // "both" are two signs, one for each direction. Neither may belong to a junction far behind the other one.
    for (const facing of tagged === 'both' ? ['forward', 'backward'] : [tagged]) {
      // Count unmatched source junctions too. An undirected sign between two close
      // junctions cannot safely be assigned even if only one junction survived.
      const found: (Link | string)[] = [];
      for (const way of waysAt.get(id)!) {
        const k = way.nodes.indexOf(id);
        if (!isUsable(way) || (facing && (k === 0 || k === way.nodes.length - 1))) continue;
        for (const step of [1, -1]) {
          if (!isOpen(way, step) || !way.geometry[k + step] || (facing && facing !== (step === 1 ? 'forward' : 'backward'))) continue;
          const most = NEAR[facing && tagged !== 'both' ? 1 : 0];
          const there = toJunction(way, k, step, most);
          if (there && there.metres <= most && degree.get(there.way.nodes[there.k])! > 2) found.push(resolve(there.way, there.k, there.step));
        }
      }
      if (found.length !== 1) miss(rule, found.length ? 'two junctions possible' : 'no junction in its direction');
      else if (typeof found[0] === 'string') miss(rule, found[0]);
      else if (found[0].arrival.control === 'light') miss(rule, 'traffic light in the game');
      else add(found[0], rule);
    }
  }
  const byJunction = new Map<number, Map<Link, Rule>>();
  for (const [link, rule] of rules) {
    if (!rule || link.arrival.control === 'light') continue;
    const here = byJunction.get(link.to.id) ?? new Map<Link, Rule>();
    here.set(link, rule);
    byJunction.set(link.to.id, here);
  }
  const counts = { stop: 0, yield: 0, priority: 0, turnLanes: 0 };
  for (const [id, here] of byJunction) {
    const isSet = setPriority(definitions[id], here);
    for (const rule of here.values()) {
      if (isSet) counts[rule]++;
      else if (rule !== 'priority') miss(rule, 'no street with priority left');
    }
  }
  for (const [link, lanes] of arrows) {
    const lists = lanes && !link.closed && mappedExits(link, lanes);
    if (!lists) { miss('turnLanes', lanes ? 'closed or a bend' : 'different arrows on the same approach'); continue; }
    // Use the same receiving lanes as the traffic. Reject any path over a kerb.
    const approach = { ...link, arrival: { ...link.arrival, turnLanes: lanes } };
    if (lists.some((exits, lane) => exits.some(exit => curve(approach, exit, lane).some(p => !city.onRoad(p))))) { miss('turnLanes', 'way over a kerb'); continue; }
    (definitions[link.to.id].turnLanes ??= {})[link.from.id] = lanes;
    counts.turnLanes++;
  }
  return { counts, missed };
}
