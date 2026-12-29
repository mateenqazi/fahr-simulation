import { demandFactor } from '../town/counts';
import type { Conditions, Daytime, Week } from '../conditions';
import type { CarModel } from '../car';
import type { Link, Point, Town } from '../town';

/**
 * How much traffic a place has. The facts come from the map: speed limits, lanes, lights, shops, towers and stations.
 * What follows from them is an estimate. Nothing here is a measured count of cars.
 */
export interface Place {
  /** 0 only small streets, 1 a large road with lanes and lights */
  main: number;
  /** 0 to 1: the part of the roads with at most 30 km/h */
  homes: number;
  /** Shops around: 0 none, 1 a shopping street */
  shops: number;
  /** Towers around: 1 is the banking quarter */
  offices: number;
  /** 1 in the centre, 0 at the edge of the city */
  centre: number;
  /** 1 at a railway or metro station */
  station: number;
}

/** The middle of the city (Hauptwache) on the map, and the metres at which its pull ends */
const CENTRE = { x: 1140, z: 490, reach: 5500 };
/** Metres in which roads, shops, towers and stations count */
const AROUND = { roads: 240, shops: 160, towers: 480, station: 280 };
/** So many shops or towers are as busy as it gets. */
const FULL = { shops: 28, towers: 6 };

const share = (n: number) => Math.min(1, Math.max(0, n));
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const within = <T extends Point>(items: Iterable<T>, p: Point, radius: number) => [...items].filter((i) => far(i, p) < radius);
const strengthOf = (links: readonly Link[]) => {
  const open = links.filter((l) => !l.closed);
  if (!open.length) return 0;
  return (open[0].road.limit > 30 ? 0.55 : 0) + (open.some((l) => l.lanes.length > 1) ? 0.3 : 0) + (open.some((l) => l.arrival.control === 'light') ? 0.15 : 0);
};

/** What kind of place is this? Without a file of shops and stations, only the roads and towers count. */
export function placeAt(town: Town, p: Point): Place {
  let [all, main, homes] = [0, 0, 0];
  for (const road of town.network.roadsNear(p, AROUND.roads)) {
    const { path } = road;
    // The road at the driver counts much more than one a block away.
    const distance = Math.min(...[0.1, 0.3, 0.5, 0.7, 0.9].map((s) => far(path.pose(path.length * s), p)));
    if (road.closed || distance > AROUND.roads) continue;
    const weight = Math.min(150, path.length) / (30 + distance) ** 1.5;
    all += weight;
    main += weight * strengthOf(road.links);
    if (road.limit <= 30) homes += weight;
  }
  const { life } = town;
  const stops = life ? [
    ...within(life.metro.near(p, AROUND.station), p, AROUND.station),
    ...within(life.stops.near(p, AROUND.station), p, AROUND.station).filter((s) => /bahnhof/i.test(s.name)),
  ] : [];
  return {
    main: all ? main / all : 0,
    homes: all ? homes / all : 0,
    shops: life ? share(within(life.shops.near(p, AROUND.shops), p, AROUND.shops).length / FULL.shops) : 0,
    offices: share((town.squares?.skyline ?? []).filter((t) => far(t.outline[0], p) < AROUND.towers).length / FULL.towers),
    centre: town.squares ? share(1 - far(p, CENTRE) / CENTRE.reach) : 0,
    station: stops.length ? share(1.3 - Math.min(...stops.map((s) => far(s, p))) / AROUND.station) : 0,
  };
}

/** How many people drive on large roads, go shopping or work in offices at this time: our own estimates, 1 is the most. */
export interface Hour { roads: number; shopping: number; work: number; commute: -1 | 0 | 1 }
const HOURS: Record<Week, Record<Daytime, Hour>> = {
  workday: {
    // `commute`: 1 towards the centre, -1 out of it
    morning: { roads: 1, shopping: 0.2, work: 0.7, commute: 1 }, noon: { roads: 0.6, shopping: 0.9, work: 0.6, commute: 0 },
    day: { roads: 0.7, shopping: 0.7, work: 0.4, commute: 0 }, evening: { roads: 1, shopping: 0.5, work: 0.4, commute: -1 },
    night: { roads: 0.5, shopping: 0.15, work: 0, commute: 0 },
  },
  free: {
    morning: { roads: 0.4, shopping: 0.2, work: 0, commute: 0 }, noon: { roads: 0.6, shopping: 1, work: 0, commute: 0 },
    day: { roads: 0.6, shopping: 0.9, work: 0, commute: 0 }, evening: { roads: 0.6, shopping: 0.4, work: 0, commute: 0 },
    night: { roads: 0.55, shopping: 0.3, work: 0, commute: 0 },
  },
};
export const hourOf = ({ daytime, week = 'workday' }: Conditions) => HOURS[week][daytime];

/** How busy a place is compared with the usual density of this time: about 0.5 in a sleeping street, 1.7 on a main road in the rush hour */
export function busyness(place: Place, conditions: Conditions) {
  const { roads, shopping, work } = hourOf(conditions);
  return (0.45 + 0.9 * place.main * roads + 0.35 * place.shops * shopping + 0.25 * place.offices * work) * (0.85 + 0.3 * place.centre);
}

/** More cars than this would only stand, and cost the computer too much. */
const MOST = 64;
export const countAt = (place: Place, conditions: Conditions, usual: number) => Math.max(2, Math.min(Math.max(MOST, usual), Math.round(usual * busyness(place, conditions))));

/** A kind of vehicle that drives by itself, besides buses, trams and cyclists */
export interface Kind { model: CarModel; isTaxi: boolean }
/** Shares of the private cars, estimated from what one sees in German cities */
const PRIVATE: readonly (readonly [CarModel, number])[] = [['hatchback', 0.36], ['suv', 0.28], ['estate', 0.22], ['sedan', 0.14]];

/** The part of taxis and vans at a place. Taxis wait at stations and drive in the centre at night; goods come by day, where the shops are. */
export function sharesAt(place: Place, { daytime, week }: Conditions) {
  const night = daytime === 'night';
  const taxi = 0.015 + (0.1 * place.station + 0.05 * place.centre + 0.03 * place.offices) * (night ? 1.8 : daytime === 'evening' ? 1.3 : 1);
  const works = night ? 0.15 : week === 'free' ? 0.35 : daytime === 'evening' ? 0.5 : 1;
  return { taxi: Math.min(0.3, taxi), van: (0.07 + 0.08 * place.shops + 0.05 * place.centre) * works };
}

/** Which vehicle comes next, from two numbers between 0 and 1 */
export function kindAt(place: Place, conditions: Conditions, first: number, second: number): Kind {
  const { taxi, van } = sharesAt(place, conditions);
  if (first < taxi) return { model: second < 0.55 ? 'estate' : 'sedan', isTaxi: true };
  if (first < taxi + van) return { model: 'van', isTaxi: false };
  for (const [model, part] of PRIVATE) if ((second -= part) < 0) return { model, isTaxi: false };
  return { model: 'hatchback', isTaxi: false };
}

/** Metres after which the place is looked at again */
const STEP = 40;

/** Follows the driver through the city and says how much traffic belongs there, of which kind, and where it goes. */
export class Demand {
  private volume = 1;
  private place!: Place;
  private at: Point = { x: Infinity, z: Infinity };
  private readonly shopsAt = new Map<Link, number>();

  constructor(private readonly town: Town, private readonly conditions: Conditions, private readonly usual: number, start: Point) {
    this.look(start);
  }

  look(p: Point) {
    if (far(p, this.at) < STEP) return;
    this.at = { x: p.x, z: p.z };
    this.volume = demandFactor(this.town.network.locate(p).road);
    this.place = placeAt(this.town, p);
  }

  /** The number of cars that belong around here; the traffic comes closer to it one by one. */
  get count() {
    const usual = countAt(this.place, this.conditions, this.usual);
    return Math.max(2, Math.min(Math.max(MOST, this.usual), Math.round(usual * this.volume)));
  }

  kind(random: () => number) {
    return kindAt(this.place, this.conditions, random(), random());
  }

  /** In the morning, people drive into the centre, and in the evening out of it. Around noon and on free days, shopping streets draw them. */
  pull(link: Link) {
    const { commute, shopping } = hourOf(this.conditions);
    let pull = 1 + 0.8 * shopping * this.shopsOn(link);
    const [before, after] = [far(link.from, CENTRE), far(link.to, CENTRE)];
    // In the centre itself, there is no way in or out.
    if (commute && Math.min(before, after) > 700 && Math.abs(after - before) > 15) pull *= (after < before) === commute > 0 ? 1.6 : 0.7;
    return pull * demandFactor(link.road);
  }

  private shopsOn(link: Link) {
    const { life } = this.town;
    if (!life) return 0;
    let shops = this.shopsAt.get(link);
    if (shops === undefined) {
      const middle = link.path.pose(link.path.length / 2);
      this.shopsAt.set(link, (shops = share(within(life.shops.near(middle, 70), middle, 70).length / 12)));
    }
    return shops;
  }
}
