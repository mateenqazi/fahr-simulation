import { tramExits, tramLinks } from '../hazards/tram';
import { exitsOf, type Link, type Point, type Town } from '../town';

/**
 * Finds the streets on which a line runs, from the places of its stops one after the other. The timetable has no streets, and the simplified
 * network lies some metres beside the real one, so each stop has several candidates. The way that fits all of them best wins.
 */
export interface LineStop extends Point { id: string; name: string }
export interface Placed { stop: number; link: Link; along: number; right: number; far: number;
  /** 0 in the direction of the line, 1 against it */
  against: number }
export interface MatchedPiece {
  /** One road after the other, as the line drives */
  links: Link[];
  /** The stops on them: `at` is the number of the road */
  stops: (Placed & { at: number })[];
}
export type Problem = 'noStreet' | 'disconnected' | 'ambiguous' | 'detour';
export interface Match {
  pieces: MatchedPiece[];
  problems: { stop: number; kind: Problem }[];
}

/** Metres from a stop to the road on which its vehicles run, at most. Avenues of the simplified map lie farther off. */
const NEAR = { bus: 28, tram: 26 };
/** More candidates than this do not change the result. */
const MOST = 6;
const COST = {
  /** For each metre beside the road, for a stop on the wrong side of it, a little or clearly so, against the direction of the line, and for each metre of a way that is longer than the straight line, up to a limit */
  far: 1, wrongSide: 14, clearly: 70, against: 16, longer: 0.12, longest: 60,
  /** For a stop without a street, and a way that does not exist: rather a gap than the wrong side of the road */
  skip: 60, gap: 64,
};
/** A way between two stops is a detour from so many times the straight line on, plus some metres. It is believed up to the second pair. */
const DETOUR = { times: 1.6, plus: 250, most: 3, mostPlus: 700 };
/** Two results whose costs are closer than this cannot be told apart. */
const SURE = 5;

/** Metres of driving from the end of one road to all others up to `most`, and the road before each of them */
function reach(from: Link, most: number, exits: (link: Link) => readonly Link[]) {
  const before = new Map<Link, { from: Link; metres: number }>();
  let edge: { link: Link; metres: number }[] = [{ link: from, metres: 0 }];
  while (edge.length) {
    const next: typeof edge = [];
    for (const { link, metres } of edge) for (const exit of exits(link)) {
      const known = before.get(exit);
      if (metres > most || (known && known.metres <= metres)) continue;
      before.set(exit, { from: link, metres });
      next.push({ link: exit, metres: metres + exit.path.length });
    }
    edge = next;
  }
  return before;
}

function candidatesOf(town: Town, kind: 'bus' | 'tram', stops: readonly LineStop[], n: number): Placed[] {
  const p = stops[n];
  const rails = kind === 'tram' ? tramLinks(town) : null;
  const [a, b] = [stops[Math.max(0, n - 1)], stops[Math.min(stops.length - 1, n + 1)]];
  const wide = Math.hypot(b.x - a.x, b.z - a.z);
  const list: Placed[] = [];
  for (const road of town.network.roadsNear(p, NEAR[kind])) for (const link of road.links) {
    if (link.closed || (rails && !rails.has(link))) continue;
    const { along, right, far } = link.path.project(p);
    if (far > NEAR[kind] || along < -8 || along > link.path.length + 8) continue;
    const at = Math.min(link.path.length, Math.max(0, along));
    const { heading } = link.path.pose(at);
    // A line may double back between two stops, so its direction is only a hint. The side of the road says more.
    const ahead = wide > 60 ? (Math.sin(heading) * (b.x - a.x) - Math.cos(heading) * (b.z - a.z)) / wide : 0;
    list.push({ stop: n, link, along: at, right, far, against: Math.max(0, -ahead) });
  }
  return list.sort((x, y) => ownCost(kind, x) - ownCost(kind, y)).slice(0, MOST);
}

const ownCost = (kind: 'bus' | 'tram', { right, far, against }: Placed) => far * COST.far + against * COST.against + (right < -3 ? COST.clearly : right < (kind === 'tram' ? -1 : 0.5) ? COST.wrongSide : 0);

interface State { placed: Placed; cost: number; before: State | null; way: Link[] | null }

/** The streets of one line in one direction */
export function matchLine(town: Town, kind: 'bus' | 'tram', stops: readonly LineStop[]): Match {
  const problems: Match['problems'] = [];
  const exits = kind === 'tram' ? tramExits : exitsOf;
  let states: State[] = [];
  let second = Infinity;
  stops.forEach((stop, n) => {
    const places = candidatesOf(town, kind, stops, n);
    if (!places.length) {
      problems.push({ stop: n, kind: 'noStreet' });
      for (const s of states) s.cost += COST.skip;
      return;
    }
    if (!states.length) {
      states = places.map((placed) => ({ placed, cost: ownCost(kind, placed), before: null, way: null }));
      return;
    }
    const best = new Map<Placed, State>();
    for (const state of states) {
      const last = state.placed;
      const from = stops[last.stop];
      const straight = Math.hypot(stop.x - from.x, stop.z - from.z);
      const most = straight * DETOUR.most + DETOUR.mostPlus;
      const known = reach(last.link, most, exits);
      for (const placed of places) {
        let way: Link[] | null = null;
        let metres = Infinity;
        if (placed.link === last.link && placed.along > last.along - 1) [way, metres] = [[], placed.along - last.along];
        else if (known.has(placed.link)) {
          metres = known.get(placed.link)!.metres + (last.link.path.length - last.along) + placed.along;
          if (metres <= most) for (let l = placed.link; l !== last.link || !way; ) {
            (way ??= []).unshift(l);
            l = known.get(l)!.from;
            if (way.length > 400) break;
          }
        }
        const cost = state.cost + ownCost(kind, placed) + (way ? Math.min(COST.longest, Math.max(0, metres - straight) * COST.longer) : COST.gap);
        const other = best.get(placed);
        if (!other || cost < other.cost) best.set(placed, { placed, cost, before: state, way });
      }
    }
    states = [...best.values()];
  });
  if (!states.length) return { pieces: [], problems };
  states.sort((a, b) => a.cost - b.cost);
  second = states[1]?.cost ?? Infinity;
  if (second - states[0].cost < SURE) problems.push({ stop: states[0].placed.stop, kind: 'ambiguous' });

  const chain: State[] = [];
  for (let s: State | null = states[0]; s; s = s.before) chain.unshift(s);
  const pieces: MatchedPiece[] = [];
  for (const { placed, before, way } of chain) {
    let piece = pieces.at(-1);
    if (!piece || !way) {
      if (before) problems.push({ stop: placed.stop, kind: 'disconnected' });
      pieces.push((piece = { links: [placed.link], stops: [] }));
    } else {
      piece.links.push(...way);
      const straight = Math.hypot(stops[placed.stop].x - stops[before!.placed.stop].x, stops[placed.stop].z - stops[before!.placed.stop].z);
      if (way.reduce((sum, l) => sum + l.path.length, 0) - placed.link.path.length + placed.along > straight * DETOUR.times + DETOUR.plus) problems.push({ stop: placed.stop, kind: 'detour' });
    }
    piece.stops.push({ ...placed, at: piece.links.length - 1 });
  }
  return { pieces: pieces.filter((p) => p.stops.length > 1), problems: problems.sort((a, b) => a.stop - b.stop) };
}
