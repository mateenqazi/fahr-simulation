import { busPlacesOn, tramLinks, tramStop } from '../hazards/tram';
import { sizeOfModel } from '../car/models';
import type { Link, Town } from '../town';
import { SERVICES, type Service, type Window } from './calendar';

/** The file that tools/transit/import.mjs writes. Frequencies come from a timetable, the streets of a line from our own matching. */
export interface TimetableFile {
  source: { publisher: string; url: string; licence: string; attribution: string; retrieved: string; sha256: string; from: number; to: number };
  /** Number of roads in streets.json. For another map, the numbers of the links would be wrong. */
  roads: number;
  /** How many days of each kind the means come from; without any, the hours of this kind are unknown. */
  days: Record<Service, number>;
  lines: {
    kind: 'bus' | 'tram';
    name: string;
    to: string;
    /** Identifiers of the source */
    routes: string[];
    /** Links one after the other */
    links: number[];
    /** Identifier of the stop, its name, which of the links, and metres along it */
    stops: [string, string, number, number][];
    /** Mean departures in an hour for each kind of day: the first hour, then the numbers up to the last one that is not zero */
    hours: Partial<Record<Service, number[]>>;
  }[];
}

/** One line in one direction, on the roads of the simulator */
export interface Line {
  kind: 'bus' | 'tram';
  name: string;
  to: string;
  links: readonly Link[];
  /** Where each link of the line is in `links`; the first time, if it comes twice */
  order: ReadonlyMap<Link, number>;
  stops: readonly { id: string; name: string; link: Link; along: number }[];
  perHour(window: Window): number;
}

/** So far in metres, a stop of the timetable belongs to a place where vehicles of the simulator stop. */
const SAME = 32;
const BUS = sizeOfModel('bus').length;

/** Scheduled lines and how often they run. What drives in the simulator is made from these numbers and never shows a real departure. */
export class Timetable {
  readonly lines: readonly Line[];
  private readonly onLink = new Map<Link, Line[]>();
  readonly source: TimetableFile['source'];

  constructor(file: TimetableFile, private readonly town: Town) {
    this.source = file.source;
    const { links } = town.network;
    const byId = new Map(links.map((l) => [l.id, l]));
    const rails = tramLinks(town);
    this.lines = (file.roads === town.network.roads.length ? file.lines : []).flatMap(({ kind, name, to, links: ids, stops, hours }) => {
      const own = ids.map((id) => byId.get(id)!);
      if (own.some((l) => !l || l.closed || (kind === 'tram' && !rails.has(l)))) return [];
      const order = new Map<Link, number>();
      own.forEach((l, k) => order.has(l) || order.set(l, k));
      const perHour = ({ parts }: Window) => parts.reduce((sum, { service, hour }) => {
        const list = hours[service];
        return sum + (list?.[1 + hour - list[0]] && hour >= list[0] ? list[1 + hour - list[0]] : 0);
      }, 0);
      return [{ kind, name, to, links: own, order, stops: stops.map(([id, title, at, along]) => ({ id, name: title, link: own[at], along })), perHour }];
    });
    for (const line of this.lines) for (const link of line.order.keys()) this.onLink.set(link, [...(this.onLink.get(link) ?? []), line]);
    this.isKnown = (window) => window.parts.some(({ service }) => file.days[service] > 0);
  }

  /** Does the timetable say anything about this kind of day? */
  readonly isKnown: (window: Window) => boolean;

  /** The lines that use this road in this direction, at any time */
  linesOn(link: Link, kind?: 'bus' | 'tram'): readonly Line[] {
    const all = this.onLink.get(link) ?? [];
    return kind ? all.filter((l) => l.kind === kind) : all;
  }

  /** Is the timetable older or newer than this day? Then it only shows what is usual. */
  isOutside(day: number) {
    return day < this.source.from || day > this.source.to;
  }

  /** Where the middle of a vehicle of this line stands on this road, as metres behind the junction before. Stops without room are left out. */
  placesOf(line: Line, link: Link): readonly number[] {
    const own = line.stops.filter((s) => s.link === link);
    if (!own.length) return [];
    if (line.kind === 'tram') {
      const stop = tramStop(link);
      return stop && own.some((s) => s.name === stop.name || Math.abs(s.along - stop.along) < SAME) ? [stop.along - link.from.reach] : [];
    }
    return (busPlacesOn(this.town, link, BUS) ?? []).filter((s) => own.some((o) => Math.abs(o.along - (s + link.from.reach)) < SAME));
  }
}

/** Packs the hours of one kind of day: the first hour with a departure, and the numbers from there */
export function packHours(hours: readonly number[]): number[] | undefined {
  const first = hours.findIndex((n) => n > 0);
  if (first < 0) return undefined;
  let last = hours.length - 1;
  while (!(hours[last] > 0)) last--;
  return [first, ...hours.slice(first, last + 1)];
}
export const NO_DAYS = Object.fromEntries(SERVICES.map((s) => [s, 0])) as Record<Service, number>;
