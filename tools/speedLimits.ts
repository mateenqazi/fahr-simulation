import { angleBetween, Grid, type LimitSection, type Network, type Point, type RoadDefinition } from '../src/core/town';

type Tags = Record<string, string | undefined>;
type Location = { lat: number; lon: number };
type Way = { geometry: Location[]; tags: Tags };
type Limit = { limit: number; zone: boolean };
/** One straight piece of a source way in one allowed direction of travel */
type Piece = Limit & { a: Point; b: Point; heading: number; name: string; minor: boolean };

/** Metres between the places where a road asks for its real limit */
const STEP = 5;
/** Shorter stretches would only be noise, or signs that nobody can follow. */
const SHORTEST = 80;
/** A game street in the middle of an avenue is this far from its real sides. */
const BESIDE = 45;
/** Without a name, only a street that lies exactly here is the same one. */
const UNNAMED = 15;
/** Roads without crossings are not in the game, so nothing needs more. */
const FASTEST = 100;

function numberOf(value: string | undefined) {
  const v = Number(value);
  if (v) return Math.min(FASTEST, Math.max(10, v));
  if (/walk|living/.test(value ?? '')) return 10;
  if (/30/.test(value ?? '')) return 30;
}

/** The limit in one direction of a way. Limits with a condition, such as 30 at night, are left out: the usual one counts. */
export function limitOf(tags: Tags, direction?: 'forward' | 'backward'): Limit {
  const own = direction && numberOf(tags['maxspeed:' + direction]);
  const typeOf = (key: string) => (direction && tags[`${key}:${direction}`]) ?? tags[key];
  const types = [typeOf('source:maxspeed'), typeOf('maxspeed:type'), tags['maxspeed:source'], tags['zone:maxspeed'] ?? tags['maxspeed:zone']];
  // "DE:30" is a zone only in the keys for zones.
  const zone = Number(types.map((t, k) => t?.match(k === 3 ? /^DE:(?:zone:?)?([23]0)$/ : /^DE:zone:?([23]0)$/)?.[1]).find(Boolean));
  // A street that is in the town by its own tag has 50, also when it is a residential one.
  const isRural = tags['zone:traffic'] === 'DE:rural' || types.includes('DE:rural');
  const implied = zone || (isRural && 100) || (types.slice(0, 3).some((t) => t === 'DE:urban') ? 50 : tags.highway === 'residential' ? 30 : 50);
  const limit = own ?? numberOf(tags.maxspeed) ?? implied;
  return { limit, zone: zone === limit };
}

function piecesOf(ways: Way[], place: (p: Location) => Point) {
  const grid = new Grid<Piece>();
  for (const { tags, geometry } of ways) {
    const points = geometry.map(place);
    const minor = /^(unclassified|residential)/.test(tags.highway ?? '');
    for (const direction of ['forward', 'backward'] as const) {
      if (tags.oneway === (direction === 'forward' ? '-1' : 'yes')) continue;
      if (direction === 'backward' && ['roundabout', 'circular'].includes(tags.junction ?? '')) continue;
      const limit = limitOf(tags, direction);
      const line = direction === 'forward' ? points : [...points].reverse();
      for (let k = 1; k < line.length; k++) {
        const [a, b] = [line[k - 1], line[k]];
        if (a.x === b.x && a.z === b.z) continue;
        grid.add({ ...limit, a, b, heading: Math.atan2(b.x - a.x, a.z - b.z), name: tags.name ?? '', minor }, [a, b]);
      }
    }
  }
  return grid;
}

function distance({ a, b }: Piece, p: Point) {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

const sectionOf = (from: number, limit: number, zone: boolean): LimitSection => (zone ? [from, limit, 1] : [from, limit]);

/** Joins stretches that are too short to the longer one of their neighbours, the shortest first. */
export function withoutShort(sections: LimitSection[], end: number, least = SHORTEST) {
  const list = sections.map((s) => [...s] as LimitSection);
  const long = (k: number) => (list[k + 1]?.[0] ?? end) - list[k][0];
  const same = (a: LimitSection, b: LimitSection) => a[1] === b[1] && !a[2] === !b[2];
  for (;;) {
    for (let k = list.length - 1; k > 0; k--) if (same(list[k], list[k - 1])) list.splice(k, 1);
    let k = 0;
    list.forEach((_, m) => { if (long(m) < long(k)) k = m; });
    if (list.length < 2 || long(k) >= least) return list;
    const into = k === 0 ? 1 : k === list.length - 1 || long(k - 1) >= long(k + 1) ? k - 1 : k + 1;
    if (into > k) list[into][0] = list[k][0];
    list.splice(k, 1);
  }
}

/**
 * Asks the source ways along each finished road for their limits. The roads were joined from many pieces before,
 * so the limit of one piece says little about the others.
 */
export function applySpeedLimits(ways: Way[], place: (p: Location) => Point, network: Network, roads: RoadDefinition[]) {
  const grid = piecesOf(ways, place);
  const count = { changes: 0, zones: 0, directions: 0, unknown: 0 };
  for (const road of network.roads) {
    const def = roads[road.id];
    const find = (p: Point, heading: number) => {
      const reach = road.name ? BESIDE : UNNAMED;
      const near = [...grid.near(p, reach)].filter((q) => q.name === road.name).map((q) => ({ q, far: distance(q, p) })).filter(({ far }) => far < reach);
      // A slip road or a side road may have the same name as the avenue beside it.
      const alike = near.filter(({ q }) => q.minor === road.plain);
      const list = alike.length ? alike : near;
      const best = (side: 1 | -1) =>
        list.filter(({ q }) => side * Math.cos(angleBetween(q.heading, heading)) > 0.7).reduce<{ q: Piece; far: number } | null>((b, e) => (!b || e.far < b.far ? e : b), null)?.q;
      return best(1) ?? best(-1);
    };
    const limits = road.links.map((link) => {
      const { path } = link;
      const sections: LimitSection[] = [];
      for (let s = STEP / 2; s < path.length; s += STEP) {
        const { x, z, heading } = path.pose(s);
        const here = find({ x, z }, heading);
        const last = sections[sections.length - 1];
        if (!here || (last && last[1] === here.limit && !!last[2] === here.zone)) continue;
        sections.push(sectionOf(sections.length ? Math.round(s - STEP / 2) : 0, here.limit, here.zone));
      }
      return withoutShort(sections, path.length);
    }) as [LimitSection[], LimitSection[]];
    if (!limits[0].length || !limits[1].length) { count.unknown++; continue; }
    const metres = new Map<string, number>();
    limits.forEach((list, n) => {
      if (n && road.oneway) return;
      list.forEach(([from, limit, zone], k) => {
        const key = `${limit} ${zone ?? 0}`;
        metres.set(key, (metres.get(key) ?? 0) + (list[k + 1]?.[0] ?? road.path.length) - from);
      });
    });
    const [limit, zone] = [...metres].sort((a, b) => b[1] - a[1])[0][0].split(' ').map(Number);
    def.limit = limit;
    if (zone) { def.zone = true; count.zones++; }
    if (metres.size < 2) continue;
    // Nobody drives in the other direction of a one-way street.
    def.limits = road.oneway ? [limits[0], [sectionOf(0, limit, !!zone)]] : limits;
    if (limits[0].length > 1 || (!road.oneway && limits[1].length > 1)) count.changes++;
    else count.directions++;
  }
  return count;
}
