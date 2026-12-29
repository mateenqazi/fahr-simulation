import { SPECIAL_MODELS } from '../car/models';
import { exitsByLane, exitsOf, isFord, turnInto, type Link, type Town } from '../town';
import { ZEBRA } from '../town/crossings';
import { sideAtTrack, type StopSide } from '../transit/boarding';
import turned from '../town/tramTurns.json';
import { tracks } from '../town/transport.json';

const lines = new WeakMap<Town, Set<Link>>();
const mapped = new Map(tracks.map(track => [track.id, track]));
const exits = new WeakMap<Link, readonly Link[]>();
/** Without a map of the platforms, nobody knows how people get on: then `side` is missing. */
export interface TramStop { name: string; along: number; side?: StopSide }
const stops = new WeakMap<Link, TramStop>();
/** Stops of the map that no tram of this direction serves, with the reason */
const skipped = new WeakMap<Link, { name: string; why: 'otherSide' | 'noRoom' }>();
export const tramStop = (link: Link) => stops.get(link);
export const skippedTramStop = (link: Link) => skipped.get(link);

/** The next road of a tram. It never leaves the rails: at the end of a corridor there is none. */
export const tramExit = (link: Link): Link | null => exits.get(link)?.[0] ?? null;
/** All ways of the rails behind this road, the usual one first. Where tracks part, the line decides. */
export const tramExits = (link: Link): readonly Link[] => exits.get(link) ?? [];

/** Straight on where the tracks go on, else a turn that mapped track joins (tools/tramTurns.mjs). Trams keep to the inside rail, also where the road becomes wider or narrower. */
function chooseExits(link: Link, rails: ReadonlySet<Link>, turns: ReadonlySet<string>) {
  const straight = exitsOf(link).filter(exit => rails.has(exit) && (link.arrival.control === 'bend' || turnInto(link, exit) === 'straight'));
  return [...new Set([...straight, ...exitsByLane(link)[link.lanes.length - 1].filter(exit => rails.has(exit) && turns.has(`${link.id}>${exit.id}`))])];
}

/** Metres that a tram can still drive from the start of this road; Infinity on a loop */
export function tramWay(link: Link) {
  let metres = 0;
  const seen = new Set<Link>();
  for (let at: Link | null = link; at; at = tramExit(at)) {
    if (seen.has(at)) return Infinity;
    seen.add(at);
    metres += at.path.length;
  }
  return metres;
}

/** Half a tram and some air: so far from a junction its middle stands at a stop. A stop of the map may be moved by this many metres. */
const AT_STOP = { room: SPECIAL_MODELS.tram.length / 2 + 1, shift: 12 };
/** The nearest place to a mapped stop where the whole tram stands on the road and on no crossing */
function stopPlace(town: Town, link: Link, wanted: number) {
  const [first, last] = [link.from.reach + AT_STOP.room, link.path.length - link.to.reach - AT_STOP.room];
  const crossings = [...town.walkwaysNear(link.path.pose(wanted), 45)].filter(c => c.road === link.road && !(isFord(c) && c.node))
    .map(c => (link === link.road.links[0] ? c.metres : link.path.length - c.metres));
  for (let far = 0; far <= AT_STOP.shift; far++) for (const along of [wanted - far, wanted + far])
    if (along >= first && along <= last && crossings.every(c => Math.abs(c - along) > AT_STOP.room + ZEBRA / 2)) return along;
  return null;
}

/** OSM track corridors snapped to the simplified road network, not scheduled services. */
export function tramLinks(town: Town) {
  const known = lines.get(town);
  if (known) return known;
  const result = new Set<Link>();
  lines.set(town, result);
  if (!town.squares) return result;
  for (const road of town.network.roads) {
    const track = mapped.get(road.id);
    if (!track || track.name !== road.name) continue;
    for (const link of road.links) {
      if (link.closed || link.from.round || link.to.round) continue;
      result.add(link);
      const at = track.stop;
      if (!at) continue;
      const wanted = link.path.project(at).along;
      const along = stopPlace(town, link, wanted);
      // Where the tram really stands: the sign of the map may be some metres away.
      const side = town.details && sideAtTrack(town, link, along ?? wanted, at.name);
      if (side === null || !along) skipped.set(link, { name: at.name, why: side === null ? 'otherSide' : 'noRoom' });
      else stops.set(link, { name: at.name, along, side });
    }
  }
  // The numbers of the directions belong to one map only.
  const turns = new Set(turned.roads === town.network.roads.length ? (turned.turns as number[][]).map(([from, to]) => `${from}>${to}`) : []);
  for (const link of result) {
    const found = chooseExits(link, result, turns);
    if (found.length) exits.set(link, found);
  }
  return result;
}

/** Metres between the kerb and the pole of a bus stop, at most; the real roads are wider than ours. */
const FROM_KERB = 9;
const busStops = new WeakMap<Town, Map<Link, readonly number[]>>();

/** The mapped bus stops on the right side of a road, as metres along the link; null in a town without a map of them. */
export function busStopsOn(town: Town, link: Link): readonly number[] | null {
  const { life, network } = town;
  if (!life) return null;
  let known = busStops.get(town);
  if (!known) busStops.set(town, (known = new Map()));
  let list = known.get(link);
  if (!list) {
    const { path, road } = link;
    list = [...life.stops.near(path.pose(path.length / 2), path.length / 2 + FROM_KERB + road.half)].flatMap((stop) => {
      const { along, right, far } = path.project(stop);
      // On a stop in the middle of a simplified avenue, the side says nothing.
      return right > 1 && far < road.half + FROM_KERB && along > 0 && along < path.length && network.locate(stop).road === road ? [along] : [];
    }).sort((a, b) => a - b);
    known.set(link, list);
  }
  return list;
}

/** Metres between the middle of a standing bus and the junctions behind and before it, and the shortest road with a stop */
export const FREE_AT_STOP = { start: 30, end: 28, road: 70 };
/** So far, a bus stops beside a pole that stands closer to a junction. */
const SHIFT = 9;
const busPlaces = new WeakMap<Town, Map<Link, readonly number[]>>();

/** Where the middle of a bus stands at the mapped stops, as metres behind the junction before; null without a map of them */
export function busPlacesOn(town: Town, link: Link, length: number): readonly number[] | null {
  const stops = busStopsOn(town, link);
  if (!stops) return null;
  let known = busPlaces.get(town);
  if (!known) busPlaces.set(town, (known = new Map()));
  let list = known.get(link);
  if (!list) {
    const { path, from, to, road } = link;
    const long = path.length - from.reach - to.reach;
    const zebras = [...town.walkwaysNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road).map((c) => (link === road.links[0] ? c.metres : path.length - c.metres) - from.reach);
    // The front door stands at the pole.
    list = long < FREE_AT_STOP.road ? [] : stops.map((along) => along - from.reach - length / 2 + 1).flatMap((wanted) => {
      const s = Math.min(long - FREE_AT_STOP.end, Math.max(FREE_AT_STOP.start, wanted));
      // Five metres before a zebra crossing, nobody may stop.
      const isClear = zebras.every((z) => z > s + length / 2 + ZEBRA / 2 + 5 || z < s - length / 2 - ZEBRA / 2 - 1);
      return Math.abs(s - wanted) <= SHIFT && isClear ? [s] : [];
    });
    known.set(link, list);
  }
  return list;
}
